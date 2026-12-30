# Source checkouts prepare this private runtime without using or changing system
# Node.js. Dot-sourcing only defines functions; release validation stays separate.

function Send-AwiwNodeProgress([string]$Phase, [long]$ReceivedBytes = 0, [long]$TotalBytes = -1) {
    $callback = Get-Variable -Name AwiwNodeProgressCallback -Scope Script -ErrorAction SilentlyContinue
    if ($callback -and $callback.Value) { try { $null = & $callback.Value $Phase $ReceivedBytes $TotalBytes } catch { } }
}

# Settings can put a newer Node of the same major in place of the one named here (backend/node-updates.mjs writes the
# choice). `trying` is the first start with it: it is kept once AWIW answers, and undone when it does not.
function Get-AwiwNodeChoicePath([string]$AppRoot) { return Join-Path ([System.IO.Path]::GetFullPath($AppRoot)) 'runtimes\node\chosen.json' }

function Read-AwiwNodeChoice([string]$AppRoot, [string]$Architecture) {
    if (-not $AppRoot) { return $null }
    $path = Get-AwiwNodeChoicePath $AppRoot
    if (-not [System.IO.File]::Exists($path)) { return $null }
    try {
        $null = Assert-AwiwManagedNodePath $AppRoot $path
        if (([System.IO.FileInfo]$path).Length -gt 8192) { return $null }
        $choice = [System.IO.File]::ReadAllText($path) | ConvertFrom-Json
    } catch { return $null }
    if ($choice.schema -ne 1 -or $choice.architecture -cne $Architecture -or $choice.state -notin @('trying', 'good', 'undone')) { return $null }
    foreach ($entry in @($choice.current, $choice.previous)) {
        if ($entry -and ($entry.version -notmatch '^\d{1,4}\.\d{1,4}\.\d{1,4}$' -or $entry.sha256 -cnotmatch '^[a-f0-9]{64}$')) { return $null }
    }
    return $choice
}

function Write-AwiwNodeChoice([string]$AppRoot, $Choice) {
    $path = Get-AwiwNodeChoicePath $AppRoot
    $null = Assert-AwiwManagedNodePath $AppRoot $path -AllowMissing
    $fresh = $path + '.' + [System.Guid]::NewGuid().ToString('N')
    [System.IO.File]::WriteAllText($fresh, ($Choice | ConvertTo-Json -Compress -Depth 4), [System.Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $fresh -Destination $path -Force
}

function Test-AwiwNodeTrial([string]$AppRoot, [string]$Architecture) {
    $choice = Read-AwiwNodeChoice $AppRoot $Architecture
    return [bool]($choice -and $choice.state -eq 'trying' -and $choice.launcher -eq $PID)
}

# Before a start: this launcher takes the trial. A trial whose launcher is gone never finished starting, so it is undone.
function Enter-AwiwNodeTrial([string]$AppRoot, [string]$Architecture) {
    $choice = Read-AwiwNodeChoice $AppRoot $Architecture
    if (-not $choice -or $choice.state -ne 'trying' -or $choice.launcher -eq $PID) { return }
    if ($choice.launcher) {
        $owner = Get-Process -Id $choice.launcher -ErrorAction SilentlyContinue
        if ($owner -and $owner.ProcessName -in @('powershell', 'pwsh')) { return }
        Undo-AwiwNodeChoice $AppRoot $Architecture 'AWIW did not finish starting with it.'
        return
    }
    $choice.launcher = $PID
    Write-AwiwNodeChoice $AppRoot $choice
}

function Undo-AwiwNodeChoice([string]$AppRoot, [string]$Architecture, [string]$Reason) {
    $choice = Read-AwiwNodeChoice $AppRoot $Architecture
    if (-not $choice -or -not $choice.current) { return }
    $choice.failed = [pscustomobject]@{ version = $choice.current.version; reason = $Reason.Substring(0, [Math]::Min(600, $Reason.Length)); at = [System.DateTime]::UtcNow.ToString('o') }
    $choice.current = $choice.previous; $choice.previous = $null; $choice.launcher = $null
    $choice.state = $(if ($choice.current) { 'good' } else { 'undone' })
    Write-AwiwNodeChoice $AppRoot $choice
}

# AWIW answered under the new Node: keep it. The runtimes of the same major that nothing points at any more go; the one
# named in this file stays, to go back to.
function Complete-AwiwNodeTrial([string]$AppRoot, [string]$Architecture) {
    $choice = Read-AwiwNodeChoice $AppRoot $Architecture
    if (-not $choice -or $choice.state -ne 'trying') { return }
    $choice.state = 'good'; $choice.previous = $null; $choice.launcher = $null; $choice.failed = $null
    Write-AwiwNodeChoice $AppRoot $choice
    $own = (Get-AwiwManagedNodeSpec -Architecture $Architecture).Version
    $base = Join-Path ([System.IO.Path]::GetFullPath($AppRoot)) 'runtimes\node'
    foreach ($folder in [System.IO.Directory]::GetDirectories($base)) {
        $name = [System.IO.Path]::GetFileName($folder)
        if ($name -notmatch '^\d+\.\d+\.\d+$' -or $name.Split('.')[0] -ne $own.Split('.')[0] -or $name -in @($own, $choice.current.version)) { continue }
        try { Remove-AwiwManagedNodeFolder $AppRoot $folder } catch { }
    }
}

function Get-AwiwManagedNodeSpec([string]$Architecture, [string]$AppRoot) {
    $version = '26.15.1'
    $hashes = @{
        x64 = 'd2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e'
        arm64 = '41319cc1ed09ff2ec785fcc23343867d03e9479c5ebed3546a7fa50fb220729a'
    }
    if (-not $hashes.ContainsKey($Architecture)) { throw 'AWIW supports dedicated Node.js on Windows x64 and arm64 only.' }
    $sha256 = $hashes[$Architecture]
    $choice = Read-AwiwNodeChoice $AppRoot $Architecture
    # An app update may name a newer Node than the one chosen: the newer of the two runs.
    if ($choice -and $choice.current -and ([version]$choice.current.version).Major -eq ([version]$version).Major -and [version]$choice.current.version -gt [version]$version) {
        $version = $choice.current.version; $sha256 = $choice.current.sha256
    }
    return New-AwiwManagedNodeSpec $version $Architecture $sha256
}

function New-AwiwManagedNodeSpec([string]$Version, [string]$Architecture, [string]$Sha256) {
    $directory = 'node-v' + $Version + '-win-' + $Architecture
    return [pscustomobject]@{
        Version = $Version; Architecture = $Architecture; DirectoryName = $directory
        FileName = $directory + '.zip'; Uri = 'https://nodejs.org/dist/v' + $Version + '/' + $directory + '.zip'
        Sha256 = $Sha256
    }
}

function Assert-AwiwManagedNodePath([string]$Root, [string]$Target, [switch]$AllowMissing) {
    $base = [System.IO.Path]::GetFullPath($Root).TrimEnd([char[]]@('\', '/'))
    $path = [System.IO.Path]::GetFullPath($Target)
    if (-not $path.StartsWith($base + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'The dedicated Node.js path is outside the AWIW application folder.'
    }
    $current = $path
    while ($current) {
        # GetAttributes also detects a dangling reparse point. Exists alone can
        # report false for it and would let a later mkdir follow its target.
        $found = $true
        try { $attributes = [System.IO.File]::GetAttributes($current) }
        catch [System.IO.FileNotFoundException] { $found = $false }
        catch [System.IO.DirectoryNotFoundException] { $found = $false }
        if ($found) {
            if (($attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'A dedicated Node.js path was redirected. Existing files were preserved.' }
        } elseif (-not $AllowMissing) { throw 'A required dedicated Node.js path is missing.' }
        $parent = [System.IO.Path]::GetDirectoryName($current)
        if (-not $parent -or $parent -eq $current) { break }
        $current = $parent
    }
    return $path
}

function New-AwiwManagedNodeDirectory([string]$AppRoot, [string]$Path) {
    $null = Assert-AwiwManagedNodePath $AppRoot $Path -AllowMissing
    [System.IO.Directory]::CreateDirectory($Path) | Out-Null
    $null = Assert-AwiwManagedNodePath $AppRoot $Path
}

function Get-AwiwManagedNodeStreamHash($Stream) {
    $hasher = [System.Security.Cryptography.SHA256]::Create()
    try { return ([System.BitConverter]::ToString($hasher.ComputeHash($Stream))).Replace('-', '').ToLowerInvariant() }
    finally { $hasher.Dispose() }
}

function Invoke-AwiwManagedNodeDownload([string]$Uri, [string]$DestinationPath, [int]$TimeoutSec = 120) {
    $address = [System.Uri]$Uri
    if ($address.Scheme -ne 'https' -or $address.Host -ne 'nodejs.org' -or -not $address.IsDefaultPort -or $address.UserInfo -or $address.Query -or $address.Fragment) {
        throw 'Dedicated Node.js downloads must use the fixed official HTTPS address.'
    }
    if ($TimeoutSec -lt 1 -or $TimeoutSec -gt 120) { throw 'The Node.js download timeout is invalid.' }
    $request = $null; $response = $null; $inputStream = $null; $outputStream = $null
    $previousTls = [System.Net.ServicePointManager]::SecurityProtocol
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        [System.Net.ServicePointManager]::SecurityProtocol = $previousTls -bor [System.Net.SecurityProtocolType]::Tls12
        $request = [System.Net.HttpWebRequest][System.Net.WebRequest]::Create($address)
        $request.Method = 'GET'; $request.AllowAutoRedirect = $false
        $request.Timeout = $TimeoutSec * 1000; $request.ReadWriteTimeout = $TimeoutSec * 1000
        $request.UserAgent = 'AWIW-Managed-Node/1'
        $response = [System.Net.HttpWebResponse]$request.GetResponse()
        if ([int]$response.StatusCode -ne 200 -or $response.ResponseUri.AbsoluteUri -ne $address.AbsoluteUri) { throw 'The official Node.js server returned a redirect or unexpected response.' }
        if ($response.ContentLength -gt 134217728) { throw 'The Node.js archive exceeds the permitted download size.' }
        $inputStream = $response.GetResponseStream()
        $outputStream = [System.IO.File]::Open($DestinationPath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
        $buffer = New-Object byte[] 65536; $received = [long]0; $lastProgress = [long]-250
        Send-AwiwNodeProgress 'downloading' 0 $response.ContentLength
        while ($true) {
            $remaining = $TimeoutSec * 1000 - [int]$clock.ElapsedMilliseconds
            if ($remaining -le 0) { throw 'The dedicated Node.js download exceeded its elapsed time limit.' }
            if ($inputStream.CanTimeout) { $inputStream.ReadTimeout = [Math]::Max(1, $remaining) }
            $read = $inputStream.Read($buffer, 0, $buffer.Length)
            if ($read -eq 0) { break }
            $received += $read
            if ($received -gt 134217728) { throw 'The Node.js archive exceeds the permitted download size.' }
            $outputStream.Write($buffer, 0, $read)
            if ($clock.ElapsedMilliseconds - $lastProgress -ge 250) { Send-AwiwNodeProgress 'downloading' $received $response.ContentLength; $lastProgress = $clock.ElapsedMilliseconds }
        }
        if ($received -eq 0 -or ($response.ContentLength -ge 0 -and $received -ne $response.ContentLength)) { throw 'The Node.js archive download was incomplete.' }
        Send-AwiwNodeProgress 'verifying'
        if ($clock.Elapsed.TotalSeconds -gt $TimeoutSec) { throw 'The dedicated Node.js download exceeded its elapsed time limit.' }
    } catch {
        throw 'The official Node.js download failed or timed out. Check access to https://nodejs.org and launch AWIW again. Existing runtimes and system settings were preserved.'
    } finally {
        if ($outputStream) { $outputStream.Dispose() }
        if ($inputStream) { $inputStream.Dispose() }
        if ($response) { $response.Dispose() }
        if ($request) { $request.Abort() }
        [System.Net.ServicePointManager]::SecurityProtocol = $previousTls
    }
}

function Open-AwiwManagedNodeArchive([string]$ArchivePath, $Spec) {
    Add-Type -AssemblyName System.IO.Compression | Out-Null
    $stream = $null; $zip = $null
    try {
        $stream = [System.IO.File]::Open($ArchivePath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read)
        if ($stream.Length -le 0 -or $stream.Length -gt 134217728) { throw 'The dedicated Node.js archive has an invalid size.' }
        if ((Get-AwiwManagedNodeStreamHash $stream) -ne $Spec.Sha256) { throw 'The dedicated Node.js archive does not match its fixed official SHA-256.' }
        $stream.Position = 0
        $zip = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Read, $false)
        if ($zip.Entries.Count -lt 1 -or $zip.Entries.Count -gt 10000) { throw 'The Node.js archive has an invalid entry count.' }
        $prefix = $Spec.DirectoryName + '/'; $expanded = [long]0
        $names = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        $entries = [System.Collections.Generic.List[object]]::new()
        foreach ($entry in $zip.Entries) {
            $name = $entry.FullName
            if (-not $name.StartsWith($prefix, [System.StringComparison]::Ordinal) -or $name.Contains('\')) { throw 'The Node.js archive contains an unexpected path.' }
            $relative = $name.Substring($prefix.Length)
            if (-not $relative) { continue }
            $directory = $relative.EndsWith('/'); $relative = $relative.TrimEnd('/')
            foreach ($part in $relative.Split('/')) {
                if (-not $part -or $part -eq '.' -or $part -eq '..' -or $part -match '[<>:"|?*\x00-\x1f]' -or $part.EndsWith('.') -or $part.EndsWith(' ') -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') {
                    throw 'The Node.js archive contains an unsafe path.'
                }
            }
            if (-not $names.Add($relative)) { throw 'The Node.js archive contains duplicate Windows paths.' }
            $kind = ($entry.ExternalAttributes -shr 16) -band 61440
            if ($kind -notin @(0, 16384, 32768) -or ($entry.ExternalAttributes -band 1024) -ne 0) { throw 'The Node.js archive contains a linked or special entry.' }
            $expanded += $entry.Length
            if ($entry.Length -gt 268435456 -or $expanded -gt 536870912 -or ($directory -and $entry.Length -ne 0)) { throw 'The expanded Node.js archive exceeds its permitted size.' }
            $entries.Add([pscustomobject]@{ Entry = $entry; RelativePath = $relative; IsDirectory = $directory })
        }
        foreach ($required in @('node.exe', 'node_modules/npm/bin/npm-cli.js', 'LICENSE')) {
            $found = @($entries | Where-Object { -not $_.IsDirectory -and $_.RelativePath -ceq $required })
            if ($found.Count -ne 1) { throw ('The official Node.js archive is missing a required file: ' + $required) }
        }
        return [pscustomobject]@{ Zip = $zip; Stream = $stream; Entries = $entries }
    } catch {
        if ($zip) { $zip.Dispose() } elseif ($stream) { $stream.Dispose() }
        throw
    }
}

function Test-AwiwManagedNodeArchive([string]$AppRoot, [string]$ArchivePath, $Spec) {
    try {
        $null = Assert-AwiwManagedNodePath $AppRoot $ArchivePath
        (Open-AwiwManagedNodeArchive $ArchivePath $Spec).Zip.Dispose()
        return $true
    } catch { return $false }
}

function Expand-AwiwManagedNodeArchive([string]$AppRoot, [string]$DestinationPath, $Archive) {
    New-AwiwManagedNodeDirectory $AppRoot $DestinationPath
    foreach ($item in $Archive.Entries) {
        $target = Join-Path $DestinationPath $item.RelativePath.Replace('/', [System.IO.Path]::DirectorySeparatorChar)
        $null = Assert-AwiwManagedNodePath $AppRoot $target -AllowMissing
        if ($item.IsDirectory) { New-AwiwManagedNodeDirectory $AppRoot $target; continue }
        New-AwiwManagedNodeDirectory $AppRoot ([System.IO.Path]::GetDirectoryName($target))
        $inputStream = $null; $outputStream = $null
        try {
            $inputStream = $item.Entry.Open()
            $outputStream = [System.IO.File]::Open($target, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
            $inputStream.CopyTo($outputStream)
        } finally {
            if ($outputStream) { $outputStream.Dispose() }
            if ($inputStream) { $inputStream.Dispose() }
        }
    }
}

function Invoke-AwiwManagedNodeProbe([string]$NodePath, [string]$ExpectedVersion, [string]$ExpectedArchitecture) {
    $process = [System.Diagnostics.Process]::new()
    try {
        $process.StartInfo.FileName = $NodePath
        $process.StartInfo.Arguments = '-e "process.stdout.write(JSON.stringify({version:process.versions.node,architecture:process.arch,platform:process.platform}))"'
        $process.StartInfo.WorkingDirectory = [System.IO.Path]::GetDirectoryName($NodePath)
        $process.StartInfo.UseShellExecute = $false; $process.StartInfo.CreateNoWindow = $true
        $process.StartInfo.RedirectStandardOutput = $true; $process.StartInfo.RedirectStandardError = $true
        $process.StartInfo.EnvironmentVariables.Remove('NODE_OPTIONS')
        $process.StartInfo.EnvironmentVariables.Remove('NODE_PATH')
        if (-not $process.Start()) { throw 'The dedicated Node.js runtime could not start.' }
        $stdout = $process.StandardOutput.ReadToEndAsync(); $stderr = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(15000)) { $process.Kill(); throw 'The dedicated Node.js runtime check exceeded 15 seconds.' }
        if (-not $stdout.Wait(1000) -or -not $stderr.Wait(1000) -or $process.ExitCode -ne 0) { throw 'The dedicated Node.js runtime check failed.' }
        $output = $stdout.Result
        if ($output.Length -gt 4096) { throw 'The dedicated Node.js runtime returned an invalid response.' }
        $probe = $output | ConvertFrom-Json
        if ($probe.version -cne $ExpectedVersion -or $probe.architecture -cne $ExpectedArchitecture -or $probe.platform -cne 'win32') { throw 'The dedicated Node.js runtime does not match the required version, platform or architecture.' }
        return [pscustomobject]@{ Version = $probe.version; Architecture = $probe.architecture; Platform = $probe.platform }
    } finally { $process.Dispose() }
}

function Assert-AwiwManagedNodeRuntime([string]$AppRoot, [string]$RuntimeRoot, $Spec) {
    $null = Assert-AwiwManagedNodePath $AppRoot $RuntimeRoot
    $archivePath = Join-Path $RuntimeRoot '.awiw-node-distribution.zip'
    $receiptPath = Join-Path $RuntimeRoot '.awiw-node-runtime.json'
    $null = Assert-AwiwManagedNodePath $AppRoot $archivePath
    $null = Assert-AwiwManagedNodePath $AppRoot $receiptPath
    if (([System.IO.FileInfo]$receiptPath).Length -gt 8192) { throw 'The dedicated Node.js runtime receipt is too large. Existing files were preserved.' }
    $receipt = [System.IO.File]::ReadAllText($receiptPath) | ConvertFrom-Json
    if ($receipt.schema -ne 1 -or $receipt.version -cne $Spec.Version -or $receipt.architecture -cne $Spec.Architecture -or $receipt.archiveSha256 -cne $Spec.Sha256) {
        throw 'The dedicated Node.js runtime receipt is invalid. Existing files were preserved.'
    }
    $archive = $null
    try {
        $archive = Open-AwiwManagedNodeArchive $archivePath $Spec
        $allowed = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        $null = $allowed.Add('.awiw-node-distribution.zip'); $null = $allowed.Add('.awiw-node-runtime.json')
        foreach ($item in $archive.Entries) {
            $null = $allowed.Add($item.RelativePath)
            $target = Join-Path $RuntimeRoot $item.RelativePath.Replace('/', [System.IO.Path]::DirectorySeparatorChar)
            $null = Assert-AwiwManagedNodePath $AppRoot $target
            if ($item.IsDirectory) {
                if (-not [System.IO.Directory]::Exists($target)) { throw 'A dedicated Node.js runtime directory is missing.' }
                continue
            }
            if (-not [System.IO.File]::Exists($target)) { throw 'A dedicated Node.js runtime file is missing.' }
            $expected = $null; $actual = $null
            try {
                $expected = $item.Entry.Open(); $actual = [System.IO.File]::OpenRead($target)
                if ($actual.Length -ne $item.Entry.Length -or (Get-AwiwManagedNodeStreamHash $actual) -ne (Get-AwiwManagedNodeStreamHash $expected)) { throw 'A dedicated Node.js runtime file differs from its official archive. Existing files were preserved.' }
            } finally { if ($actual) { $actual.Dispose() }; if ($expected) { $expected.Dispose() } }
        }
        $pending = [System.Collections.Generic.Queue[string]]::new(); $pending.Enqueue($RuntimeRoot)
        while ($pending.Count) {
            $directory = $pending.Dequeue()
            foreach ($entry in [System.IO.Directory]::EnumerateFileSystemEntries($directory)) {
                $null = Assert-AwiwManagedNodePath $AppRoot $entry
                if ([System.IO.Directory]::Exists($entry)) { $pending.Enqueue($entry); continue }
                $relative = $entry.Substring($RuntimeRoot.Length + 1).Replace('\', '/')
                if (-not $allowed.Contains($relative)) { throw 'Unexpected files are present in the dedicated Node.js runtime. Existing files were preserved.' }
            }
        }
    } finally { if ($archive) { $archive.Zip.Dispose() } }
    $node = Join-Path $RuntimeRoot 'node.exe'
    $probe = Invoke-AwiwManagedNodeProbe -NodePath $node -ExpectedVersion $Spec.Version -ExpectedArchitecture $Spec.Architecture
    if ($probe.Version -cne $Spec.Version -or $probe.Architecture -cne $Spec.Architecture -or $probe.Platform -cne 'win32') { throw 'The dedicated Node.js runtime did not pass its exact version and architecture check.' }
}

function Remove-AwiwManagedNodeStage([string]$AppRoot, [string]$StagePath) {
    # Only this invocation's new, randomly named staging directory is removable.
    if ([System.IO.Path]::GetFileName($StagePath) -notmatch '^\.stage-node-[0-9a-f]{32}$') { throw 'The Node.js staging directory name is invalid.' }
    Remove-AwiwManagedNodeFolder $AppRoot $StagePath
}

function Remove-AwiwManagedNodeFolder([string]$AppRoot, [string]$Path) {
    $null = Assert-AwiwManagedNodePath $AppRoot $Path
    $pending = [System.Collections.Generic.Queue[string]]::new(); $pending.Enqueue($Path)
    while ($pending.Count) {
        foreach ($entry in [System.IO.Directory]::EnumerateFileSystemEntries($pending.Dequeue())) {
            $null = Assert-AwiwManagedNodePath $AppRoot $entry
            if ([System.IO.Directory]::Exists($entry)) { $pending.Enqueue($entry) }
        }
    }
    [System.IO.Directory]::Delete($Path, $true)
}

function Get-AwiwManagedNode([string]$AppRoot, [string]$Architecture, $Spec) {
    $app = [System.IO.Path]::GetFullPath($AppRoot).TrimEnd([char[]]@('\', '/'))
    if (-not [System.IO.Directory]::Exists($app)) { throw 'The AWIW application folder is missing.' }
    if (-not $Spec) { $Spec = Get-AwiwManagedNodeSpec -Architecture $Architecture -AppRoot $app }
    $expectedName = 'node-v' + $spec.Version + '-win-' + $Architecture
    if ($Architecture -notin @('x64', 'arm64') -or $spec.Architecture -cne $Architecture -or $spec.Version -notmatch '^26\.\d+\.\d+$' -or $spec.FileName -cne $expectedName + '.zip' -or $spec.DirectoryName -cne $expectedName -or $spec.Sha256 -notmatch '^[a-f0-9]{64}$' -or $spec.Uri -cne 'https://nodejs.org/dist/v' + $spec.Version + '/' + $spec.FileName) {
        throw 'The dedicated Node.js distribution specification is invalid.'
    }
    $base = Join-Path $app 'runtimes\node'; New-AwiwManagedNodeDirectory $app $base
    $versionRoot = Join-Path $base $spec.Version; New-AwiwManagedNodeDirectory $app $versionRoot
    $runtime = Join-Path $versionRoot $Architecture
    $lockPath = Join-Path $base ('.bootstrap-' + $spec.Version + '-' + $Architecture + '.lock')
    $null = Assert-AwiwManagedNodePath $app $lockPath -AllowMissing
    $lock = $null; $stage = $null; $archive = $null
    $wait = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        while (-not $lock) {
            try { $lock = [System.IO.File]::Open($lockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None) }
            catch [System.IO.IOException] {
                if ($wait.Elapsed.TotalSeconds -ge 180) { throw 'Another AWIW launch is preparing dedicated Node.js. Wait for it to finish, then launch again.' }
                Start-Sleep -Milliseconds 200
            }
        }
        $changed = $false
        if ([System.IO.Directory]::Exists($runtime) -or [System.IO.File]::Exists($runtime)) {
            Send-AwiwNodeProgress 'checking'
            $null = Assert-AwiwManagedNodePath $app $runtime
            try { Assert-AwiwManagedNodeRuntime $app $runtime $spec } catch { $changed = $true }
        }
        # A folder that differs from the official one is replaced by a new one, and kept under another name.
        if ($changed -or -not [System.IO.Directory]::Exists($runtime)) {
            $stage = Join-Path $base ('.stage-node-' + [System.Guid]::NewGuid().ToString('N'))
            New-AwiwManagedNodeDirectory $app $stage
            $download = Join-Path $stage 'distribution.zip'
            # The archive this folder came from lies in it: while that one is whole, nothing has to be fetched.
            $kept = Join-Path $runtime '.awiw-node-distribution.zip'
            if ($changed -and (Test-AwiwManagedNodeArchive $app $kept $spec)) { [System.IO.File]::Copy($kept, $download) }
            else { Invoke-AwiwManagedNodeDownload -Uri $spec.Uri -DestinationPath $download -TimeoutSec 120 }
            $null = Assert-AwiwManagedNodePath $app $download
            try {
                Send-AwiwNodeProgress 'verifying'
                $archive = Open-AwiwManagedNodeArchive $download $spec
                Send-AwiwNodeProgress 'extracting'
                $prepared = Join-Path $stage 'runtime'; Expand-AwiwManagedNodeArchive $app $prepared $archive
            } finally { if ($archive) { $archive.Zip.Dispose(); $archive = $null } }
            [System.IO.File]::Move($download, (Join-Path $prepared '.awiw-node-distribution.zip'))
            $receipt = [ordered]@{ schema = 1; version = $spec.Version; architecture = $Architecture; archiveSha256 = $spec.Sha256; installedAt = [System.DateTime]::UtcNow.ToString('o') }
            [System.IO.File]::WriteAllText((Join-Path $prepared '.awiw-node-runtime.json'), ($receipt | ConvertTo-Json -Compress), [System.Text.UTF8Encoding]::new($false))
            Assert-AwiwManagedNodeRuntime $app $prepared $spec
            $null = Assert-AwiwManagedNodePath $app $runtime -AllowMissing
            if ($changed) { [System.IO.Directory]::Move($runtime, (Join-Path $base ('changed-' + $spec.Version + '-' + $Architecture + '-' + [System.DateTime]::Now.ToString('yyyyMMdd-HHmmss')))) }
            # Same-volume rename publishes only a complete, verified runtime.
            # Directory.Move refuses to overwrite any existing destination.
            [System.IO.Directory]::Move($prepared, $runtime)
        }
        return [pscustomobject]@{
            Node = Join-Path $runtime 'node.exe'; NodePath = Join-Path $runtime 'node.exe'
            NpmCli = Join-Path $runtime 'node_modules\npm\bin\npm-cli.js'; RuntimeRoot = $runtime
            Version = $spec.Version; Architecture = $Architecture; Managed = $true; IsRelease = $false; Manifest = $null
        }
    } finally {
        if ($archive) { $archive.Zip.Dispose() }
        if ($stage -and [System.IO.Directory]::Exists($stage)) { try { Remove-AwiwManagedNodeStage $app $stage } catch { } }
        if ($lock) { $lock.Dispose() }
    }
}
