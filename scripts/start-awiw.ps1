param([switch]$CreateShortcutOnly, [switch]$NoBrowser, [switch]$PreparationWorker, [int]$AfterProcess, [string]$PreparationSession, [switch]$RetryPreparation, [ValidateSet('en','ko')][string]$PreparationLanguage, [ValidateSet('launching','first-run','recovery')][string]$PreparationMode = 'first-run')

$ErrorActionPreference = 'Stop'
$launcherScriptRoot = $PSScriptRoot
. (Join-Path $launcherScriptRoot 'managed-node-bootstrap.ps1')

function Send-AwiwLaunchProgress([string]$Stage, [string]$State = 'running', [string]$Detail = '') {
    $callback = Get-Variable -Name AwiwLaunchProgressCallback -Scope Script -ErrorAction SilentlyContinue
    if ($callback -and $callback.Value) { try { $null = & $callback.Value $Stage $State $Detail } catch { } }
}

function Show-LaunchError([string]$message) {
    # In the language of Windows, as the setup window; whatever goes wrong with that, the message itself is still shown.
    try {
        . (Join-Path $launcherScriptRoot 'first-run-preparation.ps1')
        $message = Get-AwiwFirstRunText $message (Get-AwiwFirstRunLanguage)
    } catch { }
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($message, 'AWIW', 'OK', 'Error') | Out-Null
}

function Quote-Argument([string]$value) {
    return '"' + $value.Replace('"', '\"') + '"'
}

function Assert-AwiwUpdateReady([string]$workspace) {
    $updatesRoot = Join-Path $workspace 'runtimes\app-updates'
    $pointerPath = Join-Path $updatesRoot 'active.json'
    if (-not (Test-Path -LiteralPath $pointerPath)) { return }
    $blockedMessage = 'An interrupted AWIW update needs recovery before the application can start. Existing files and recovery backups were preserved.'
    try {
        foreach ($folder in @((Join-Path $workspace 'runtimes'), $updatesRoot)) {
            $folderInfo = Get-Item -LiteralPath $folder -Force
            if (-not $folderInfo.PSIsContainer -or ($folderInfo.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'linked update folder' }
        }
        $pointerInfo = Get-Item -LiteralPath $pointerPath -Force
        if ($pointerInfo.PSIsContainer -or ($pointerInfo.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -or $pointerInfo.Length -gt 1048576) { throw 'invalid update pointer' }
        $pointer = [System.IO.File]::ReadAllText($pointerPath) | ConvertFrom-Json
        if ($pointer.operationId -notmatch '^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$') { throw 'invalid operation' }
        $operationRoot = Join-Path $updatesRoot $pointer.operationId
        $operationInfo = Get-Item -LiteralPath $operationRoot -Force
        if (-not $operationInfo.PSIsContainer -or ($operationInfo.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'invalid operation folder' }
        $resultPath = Join-Path $operationRoot 'result.json'
        if (Test-Path -LiteralPath $resultPath) {
            $resultInfo = Get-Item -LiteralPath $resultPath -Force
            if ($resultInfo.PSIsContainer -or ($resultInfo.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -or $resultInfo.Length -gt 1048576) { throw 'invalid update result' }
            $result = [System.IO.File]::ReadAllText($resultPath) | ConvertFrom-Json
            if ($result.operationId -eq $pointer.operationId -and $result.status -in @('succeeded', 'rolled-back') -and $result.phase -eq 'complete') { return }
        } elseif ($pointer.status -eq 'failed' -and $pointer.phase -eq 'not-replaced') { return }
    } catch { throw $blockedMessage }
    throw $blockedMessage
}

# An update that the PC or the updater left midway is finished here by the updater kept in its private folder: it puts the
# version before back, or keeps the new one if that was accepted already. One that is still at work is left alone.
function Repair-AwiwUpdate([string]$workspace) {
    try { Assert-AwiwUpdateReady $workspace; return } catch { }
    $updatesRoot = Join-Path $workspace 'runtimes\app-updates'
    $pointerPath = Join-Path $updatesRoot 'active.json'
    try {
        $pointer = [System.IO.File]::ReadAllText($pointerPath) | ConvertFrom-Json
        if ($pointer.operationId -notmatch '^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$') { return }
        $operationRoot = Join-Path $updatesRoot $pointer.operationId
        $transactionPath = Join-Path $operationRoot 'transaction.json'
        $transaction = [System.IO.File]::ReadAllText($transactionPath) | ConvertFrom-Json
        $runner = Join-Path $operationRoot 'runner.mjs'
        $node = [string]$transaction.nodeExecutable
        if (-not (Test-Path -LiteralPath $runner -PathType Leaf) -or -not $node -or -not (Test-Path -LiteralPath $node -PathType Leaf)) { return }
    } catch { return }
    $lockFile = Join-Path $operationRoot 'runner.lock'
    $busy = $false
    if (Test-Path -LiteralPath $lockFile) {
        # The updater keeps this file open for as long as it lives, so nobody else can have it alone meanwhile.
        try { [System.IO.File]::Open($lockFile, 'Open', 'Read', 'None').Dispose() } catch { $busy = $true }
    } else { $busy = (Get-Item -LiteralPath $pointerPath -Force).LastWriteTime -gt (Get-Date).AddSeconds(-90) }
    if ($busy) { throw 'AWIW is being updated right now. It opens by itself when that is done; if it does not, start it again in a few minutes.' }
    $quietOut = Join-Path $operationRoot 'recover.out.log'; $quietErr = Join-Path $operationRoot 'recover.err.log'
    $repair = Start-Process -FilePath $node -ArgumentList ((Quote-Argument $runner) + ' --transaction ' + (Quote-Argument $transactionPath) + ' --recover') -WorkingDirectory $operationRoot -WindowStyle Hidden -RedirectStandardOutput $quietOut -RedirectStandardError $quietErr -PassThru
    $repair.WaitForExit()
}

function Get-AwiwReleaseRepairMessage([string]$reason, [string]$logPath) {
    $message = "AWIW could not use the runtime included in this application package.`r`n`r`n" + $reason +
        "`r`n`r`nDownload the complete Windows application package again and extract it into a new folder. Keep your .awiw-data, runtimes and output folders; do not overwrite or delete them." +
        "`r`n`r`nAWIW did not switch to or change your system Node.js, and did not install packages." +
        "`r`nHelp: https://github.com/chkeeho80/AWIW-WEB#install-and-first-run"
    if ($logPath) { $message += "`r`nLogs: " + $logPath }
    return $message
}

# The app runs under a copy of its Node.js named AWIW.exe and described as "AWIW", so it shows by that name in Task Manager
# (it showed as "Node.js JavaScript Runtime" among every other node process, and could not be told apart to end it). The
# copy lives in the app's own runtime folder and is made again when that Node.js changes; if anything about it fails, the
# app runs under the Node.js it was found with, as before.
# rcedit (MIT, github.com/electron/rcedit) names the copied Node.js AWIW. Updates carry no programs, so it is fetched once
# from its official release into the app's own runtime folder and used only when its SHA-256 is exactly the one below;
# anything else is deleted. Without it the copy keeps Node.js's description and the app runs all the same. A failed
# fetch is not tried again for a day.
$AwiwRceditUrl = 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe'
$AwiwRceditSha256 = '3E7801DB1A5EDBEC91B49A24A094AAD776CB4515488EA5A4CA2289C400EADE2A'
function Get-AwiwRcedit([string]$runtimePath) {
    $folder = Join-Path $runtimePath 'tools'
    $tool = Join-Path $folder 'rcedit-x64.exe'
    $failed = Join-Path $folder 'rcedit.failed'
    try {
        if (Test-Path -LiteralPath $tool -PathType Leaf) {
            if ((Get-FileHash -LiteralPath $tool -Algorithm SHA256).Hash -eq $AwiwRceditSha256) { return $tool }
            Remove-Item -LiteralPath $tool -Force
        }
        if ((Test-Path -LiteralPath $failed -PathType Leaf) -and (Get-Item -LiteralPath $failed).LastWriteTimeUtc -gt (Get-Date).ToUniversalTime().AddDays(-1)) { return $null }
        New-Item -ItemType Directory -Force -Path $folder | Out-Null
        $part = $tool + '.part'
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $AwiwRceditUrl -OutFile $part -UseBasicParsing -TimeoutSec 20
        if ((Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash -ne $AwiwRceditSha256) { Remove-Item -LiteralPath $part -Force; throw 'rcedit did not match' }
        Move-Item -LiteralPath $part -Destination $tool -Force
        if (Test-Path -LiteralPath $failed) { Remove-Item -LiteralPath $failed -Force -ErrorAction SilentlyContinue }
        return $tool
    } catch {
        try { New-Item -ItemType Directory -Force -Path $folder | Out-Null; Set-Content -LiteralPath $failed -Value $_.Exception.Message -Encoding UTF8 } catch { }
        return $null
    }
}

function Get-AwiwBrandedNode([string]$node, [string]$runtimePath, [string]$workspace) {
    try {
        $source = Get-Item -LiteralPath $node
        $branded = Join-Path $runtimePath 'AWIW.exe'
        $stamp = Join-Path $runtimePath 'AWIW.exe.source'
        $want = '{0}|{1}|{2}' -f $source.FullName, $source.Length, $source.LastWriteTimeUtc.Ticks
        $have = if (Test-Path -LiteralPath $stamp -PathType Leaf) { (Get-Content -LiteralPath $stamp -Raw).Trim() } else { '' }
        # A copy made without its name (rcedit was not there then) is made again once rcedit can be had.
        $named = $have -eq $want -or $have -eq ($want + '|named')
        if (-not (Test-Path -LiteralPath $branded -PathType Leaf) -or -not ($named -or $have -eq ($want + '|plain')) -or ($have -eq ($want + '|plain') -and (Get-AwiwRcedit $runtimePath))) {
            $fresh = Join-Path $runtimePath ('AWIW-' + [guid]::NewGuid().ToString('N') + '.exe')
            Copy-Item -LiteralPath $source.FullName -Destination $fresh -Force
            $rcedit = Get-AwiwRcedit $runtimePath
            $how = '|plain'
            if ($rcedit) {
                $edit = Start-Process -FilePath $rcedit -ArgumentList ('"' + $fresh + '" --set-version-string FileDescription AWIW --set-version-string ProductName AWIW --set-version-string InternalName AWIW --set-version-string OriginalFilename AWIW.exe') -WindowStyle Hidden -Wait -PassThru
                if ($edit.ExitCode -ne 0) { throw 'rcedit failed' }
                $how = '|named'
            }
            Move-Item -LiteralPath $fresh -Destination $branded -Force
            Set-Content -LiteralPath $stamp -Value ($want + $how) -Encoding UTF8
        }
        $check = Start-Process -FilePath $branded -ArgumentList '--version' -WindowStyle Hidden -Wait -PassThru
        if ($check.ExitCode -ne 0) { throw 'AWIW.exe did not run' }
        return $branded
    } catch {
        if ($fresh -and (Test-Path -LiteralPath $fresh)) { Remove-Item -LiteralPath $fresh -Force -ErrorAction SilentlyContinue }
        return $node
    }
}

function Get-AwiwLaunchNode([string]$workspace, [string]$logPath) {
    Send-AwiwLaunchProgress 'node' 'running' 'Checking the app-owned runtime'
    $manifestPath = Join-Path $workspace 'release-manifest.json'
    $nodeFolder = Join-Path $workspace 'node'
    $bundledNode = Join-Path $nodeFolder 'node.exe'
    # A damaged package must not become a developer checkout just because one
    # marker was removed. A source checkout ships none of these product markers.
    $isRelease = (Test-Path -LiteralPath $manifestPath) -or (Test-Path -LiteralPath $nodeFolder) -or
        (Test-Path -LiteralPath (Join-Path $workspace 'third-party-notices.json'))
    if ($isRelease) {
        try {
            if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw 'missing manifest' }
            $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
            if ($manifest.schema -ne 1 -or $manifest.kind -ne 'awiw-release' -or $manifest.platform -ne 'win32' -or
                $manifest.architecture -notin @('x64', 'arm64') -or $manifest.nodeVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'invalid manifest' }
            $nodeMajor = [int]$manifest.nodeVersion.Split('.')[0]
            $nodeEntries = @($manifest.files | Where-Object { $_.path -eq 'node/node.exe' })
            if ($nodeEntries.Count -ne 1 -or $nodeEntries[0].sha256 -notmatch '^[a-fA-F0-9]{64}$' -or $nodeEntries[0].bytes -le 0) { throw 'invalid runtime record' }
        } catch {
            throw (Get-AwiwReleaseRepairMessage 'The application package is incomplete or its release manifest is damaged.' $logPath)
        }
        if ($nodeMajor -lt 24) {
            throw (Get-AwiwReleaseRepairMessage 'This package includes an unsupported Node.js version. AWIW requires Node.js 24 or newer.' $logPath)
        }
        if (-not (Test-Path -LiteralPath $bundledNode -PathType Leaf)) {
            throw (Get-AwiwReleaseRepairMessage 'The included Node.js executable is missing (node/node.exe).' $logPath)
        }
        $nodeStream = $null; $nodeHasher = $null
        try {
            # Use the OS .NET runtime directly: launch must not depend on a
            # separately discoverable PowerShell hashing module.
            $nodeStream = [System.IO.File]::OpenRead($bundledNode)
            $nodeHasher = [System.Security.Cryptography.SHA256]::Create()
            $nodeDigest = ([System.BitConverter]::ToString($nodeHasher.ComputeHash($nodeStream))).Replace('-', '')
            $nodeMatches = $nodeStream.Length -eq $nodeEntries[0].bytes -and $nodeDigest -eq $nodeEntries[0].sha256
        } catch {
            throw (Get-AwiwReleaseRepairMessage 'The included Node.js executable could not be read. Windows may have blocked it or the package may be incomplete.' $logPath)
        } finally {
            if ($nodeHasher) { $nodeHasher.Dispose() }
            if ($nodeStream) { $nodeStream.Dispose() }
        }
        if (-not $nodeMatches) {
            throw (Get-AwiwReleaseRepairMessage 'The included Node.js executable does not match this application package.' $logPath)
        }
        return [pscustomobject]@{ Node = $bundledNode; IsRelease = $true; Manifest = $manifest }
    }
    $osArchitecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $architecture = switch ($osArchitecture.ToUpperInvariant()) {
        'AMD64' { 'x64' }
        'ARM64' { 'arm64' }
        default { throw 'AWIW automatic startup requires Windows x64 or ARM64.' }
    }
    Enter-AwiwNodeTrial $workspace $architecture
    try {
        try { return Get-AwiwManagedNode -AppRoot $workspace -Architecture $architecture }
        catch {
            # A Node chosen in Settings whose files are gone or damaged: go on with the one before it.
            $chosen = Read-AwiwNodeChoice $workspace $architecture
            if (-not $chosen -or -not $chosen.current) { throw }
            Undo-AwiwNodeChoice $workspace $architecture $_.Exception.Message
            return Get-AwiwManagedNode -AppRoot $workspace -Architecture $architecture
        }
    }
    catch { throw ("AWIW could not prepare its app-owned Node runtime. Check your connection and available space, then run start.cmd again. Your system Node.js and settings were not changed.`r`n" + $_.Exception.Message + "`r`nLogs: " + $logPath) }
}

function Invoke-AwiwNodeEnvironment($context, [scriptblock]$start) {
    if (-not ($context.IsRelease -or $context.Managed)) { return & $start }
    # Windows PowerShell 5 has no child-only -Environment option. Change only
    # this launcher's process copy while creating the child, then restore it.
    # Never write User/Machine environment settings or modify the system PATH.
    $saved = @{}
    foreach ($name in @('NODE_OPTIONS', 'NODE_PATH', 'PATH')) {
        $saved[$name] = [System.Environment]::GetEnvironmentVariable($name, 'Process')
    }
    try {
        foreach ($name in @('NODE_OPTIONS', 'NODE_PATH')) { [System.Environment]::SetEnvironmentVariable($name, $null, 'Process') }
        if ($context.Node) {
            [System.Environment]::SetEnvironmentVariable('PATH', ((Split-Path -Parent $context.Node) + ';' + $saved['PATH']), 'Process')
        }
        return & $start
    } finally {
        foreach ($name in $saved.Keys) { [System.Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
    }
}

function Invoke-AwiwNodeProbe($context, [string]$workspace, [string]$probeOut, [string]$probeErr) {
    $probeCode = 'if(Number(process.versions.node.split(''.'')[0])<24)process.exit(24);'
    if ($context.IsRelease -or $context.Managed) {
        $expectedVersion = ConvertTo-Json $(if ($context.IsRelease) { $context.Manifest.nodeVersion } else { $context.Version }) -Compress
        $expectedArchitecture = ConvertTo-Json $(if ($context.IsRelease) { $context.Manifest.architecture } else { $context.Architecture }) -Compress
        $probeCode += 'if(process.versions.node!==' + $expectedVersion + ')process.exit(25);if(process.platform!=="win32"||process.arch!==' + $expectedArchitecture + ')process.exit(26);'
    }
    # sharp quietly falls back to its slow single-thread WebAssembly build when
    # its native Windows files are incomplete (an interrupted reinstall left one
    # missing on 2026-12-07); exit 28 sends that case to the reinstall below.
    # Imports can otherwise succeed through an ancestor checkout's node_modules,
    # hiding missing dependencies in a fresh copy nested under that checkout.
    $probeCode += 'const fs=await import(''node:fs'');const path=await import(''node:path'');const pkg=JSON.parse(fs.readFileSync(''package.json'',''utf8''));if(!Object.keys(pkg.dependencies||{}).every(name=>fs.existsSync(path.join(''node_modules'',...name.split(''/''),''package.json''))))process.exit(27);'
    # A git pull may bring another version of a package than the one installed.
    $probeCode += 'if(fs.existsSync(''package-lock.json''))for(const [key,entry] of Object.entries(JSON.parse(fs.readFileSync(''package-lock.json'',''utf8'')).packages||{})){const file=path.join(key,''package.json'');if(key&&!entry.dev&&entry.version&&fs.existsSync(file)&&JSON.parse(fs.readFileSync(file,''utf8'')).version!==entry.version)process.exit(27);}'
    $probeCode += 'await import(''hash-wasm'');const sharp=(await import(''sharp'')).default;if(!sharp.versions.vips)process.exit(1);if(sharp.versions.emscripten)process.exit(28);await import(''./server.mjs'');'
    $probe = Invoke-AwiwNodeEnvironment $context {
        $child = Start-Process -FilePath $context.Node -ArgumentList ('--input-type=module -e ' + (Quote-Argument $probeCode)) -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $probeOut -RedirectStandardError $probeErr -PassThru
        # Keep the handle before waiting so Windows PowerShell can retain the
        # exit code even after the short-lived probe process has terminated.
        $null = $child.Handle
        return $child
    }
    $probe.WaitForExit()
    $probe.Refresh()
    return $probe
}

function Install-AwiwSourceDependencies($context, [string]$workspace, [string]$probeOut, [string]$probeErr) {
    if ($context.IsRelease) { throw 'Prepared application packages cannot reinstall source dependencies.' }
    $npmCli = if ($context.NpmCli) { $context.NpmCli } else { Join-Path (Split-Path -Parent $context.Node) 'node_modules\npm\bin\npm-cli.js' }
    if (-not (Test-Path -LiteralPath $npmCli -PathType Leaf)) {
        throw 'The app-owned Node package is incomplete: its npm entry point is missing. Run start.cmd again after checking the runtime folder.'
    }
    $dependencyFolder = Join-Path $workspace 'node_modules'
    if (Test-Path -LiteralPath $dependencyFolder) {
        $dependencyInfo = Get-Item -LiteralPath $dependencyFolder -Force
        if ($dependencyInfo.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
            throw 'This source folder links to shared dependencies. AWIW will not reinstall into that shared location. Use an independent application folder for first-run preparation.'
        }
    }
    # Two clicks may finish Node preparation together. Serialize the destructive
    # npm ci step and recheck after waiting rather than running it twice.
    $runtimeFolder = Join-Path $workspace 'runtimes\node'
    [System.IO.Directory]::CreateDirectory($runtimeFolder) | Out-Null
    $dependencyLock = $null
    $lockWait = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $dependencyLock) {
        try { $dependencyLock = [System.IO.File]::Open((Join-Path $runtimeFolder 'dependencies.lock'), [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None) }
        catch [System.IO.IOException] {
            if (($_.Exception.HResult -band 0xffff) -notin @(32, 33)) { throw }
            if ($lockWait.Elapsed.TotalMinutes -ge 15) { throw 'Another AWIW launch is still preparing dependencies. Wait for it to finish, then run start.cmd again.' }
            Start-Sleep -Milliseconds 250
        }
    }
    try {
        $ready = Invoke-AwiwNodeProbe $context $workspace $probeOut $probeErr
        if ($ready.ExitCode -eq 0) { return [pscustomobject]@{ ExitCode = 0 } }
        $installer = Invoke-AwiwNodeEnvironment $context {
            # Normal users need runtime packages only. Local development opts in
            # separately; do not alter NODE_ENV or a user's npm configuration.
            $child = Start-Process -FilePath $context.Node -ArgumentList ((Quote-Argument $npmCli) + ' ci --include=prod --include=optional --omit=dev --no-audit --no-fund') -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $probeOut -RedirectStandardError $probeErr -PassThru
            $null = $child.Handle
            return $child
        }
        $installer.WaitForExit()
        $installer.Refresh()
        return $installer
    } finally { $dependencyLock.Dispose() }
}

function Confirm-AwiwLaunchNode($context, [string]$workspace, [string]$probeOut, [string]$probeErr, [switch]$DeferRepair) {
    try { $probe = Invoke-AwiwNodeProbe $context $workspace $probeOut $probeErr }
    catch {
        if ($context.IsRelease) { throw (Get-AwiwReleaseRepairMessage 'The included Node.js executable could not start. Windows may have blocked it or the package may be damaged.' (Split-Path -Parent $probeErr)) }
        throw "The app-owned Node runtime could not start. Check the runtime files and run start.cmd again.`r`nLogs: $probeErr"
    }
    if ($context.IsRelease) {
        if ($probe.ExitCode -ne 0) {
            $reason = switch ($probe.ExitCode) {
                24 { 'The included Node.js version is older than 24.' }
                25 { 'The included Node.js version differs from the release manifest.' }
                26 { 'This package runtime does not match this Windows platform or architecture.' }
                28 { 'The image library''s Windows files are incomplete, so it would run in its slow fallback mode.' }
                default { 'The included application files or dependencies could not load.' }
            }
            throw (Get-AwiwReleaseRepairMessage $reason (Split-Path -Parent $probeErr))
        }
        Send-AwiwLaunchProgress 'node' 'complete'
        Send-AwiwLaunchProgress 'dependencies' 'running' 'Checking application dependencies'
        return $context.Node
    }
    if ($probe.ExitCode -in @(24, 25, 26)) { throw 'The app-owned Node runtime does not match this application version or Windows architecture. Check the runtime files and run start.cmd again.' }
    Send-AwiwLaunchProgress 'node' 'complete'
    Send-AwiwLaunchProgress 'dependencies' 'running' 'Checking application dependencies'
    if ($probe.ExitCode -ne 0) {
        if ($DeferRepair) { throw 'Application components need recovery. Existing files are preserved.' }
        $install = Install-AwiwSourceDependencies $context $workspace $probeOut $probeErr
        if ($install.ExitCode -ne 0) { throw ("AWIW dependency preparation failed. Check your connection, then run start.cmd again. See: " + $probeErr) }
        $probe = Invoke-AwiwNodeProbe $context $workspace $probeOut $probeErr
        if ($probe.ExitCode -eq 28) { throw ("The image library's Windows files are still incomplete after npm ci. Close other programs using this folder, then run start.cmd again. See: " + $probeErr) }
        if ($probe.ExitCode -ne 0) { throw ("AWIW runtime dependencies are still unavailable after npm ci. See: " + $probeErr) }
    }
    return $context.Node
}

# End the AWIW this launcher started and has given up on: its server first closes its files, then the port is free.
function Stop-AwiwLaunch($launcher) {
    if (-not $launcher -or $launcher.HasExited) { return }
    $children = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId=' + $launcher.Id) | ForEach-Object { $_.ProcessId })
    $launcher.Kill()
    foreach ($id in $children) {
        $child = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($child -and -not $child.WaitForExit(30000)) { $child.Kill() }
    }
}

function Start-AwiwApplication([switch]$CreateShortcutOnly, [switch]$NoBrowser, [switch]$DeferRepair) {
    $workspace = Split-Path -Parent $launcherScriptRoot
    $trial = $false; $launcher = $null
    # Check before Node import/probing or automatic dependency preparation can
    # execute a partially replaced application after an interrupted update.
    Repair-AwiwUpdate $workspace
    Assert-AwiwUpdateReady $workspace
    Set-Location -LiteralPath $workspace
    try {
        # A shortcut starts PowerShell hidden directly; no command prompt is needed.
        # It is machine-local because Windows shortcuts contain absolute paths.
        $shortcutPath = Join-Path $workspace 'AWIW.lnk'
        if (-not (Test-Path -LiteralPath $shortcutPath)) {
            $shell = New-Object -ComObject WScript.Shell
            $shortcut = $shell.CreateShortcut($shortcutPath)
            $shortcut.TargetPath = Join-Path $PSHOME 'powershell.exe'
            $shortcut.Arguments = '-NoLogo -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + (Quote-Argument $PSCommandPath)
            $shortcut.WorkingDirectory = $workspace
            $shortcut.WindowStyle = 7
            $shortcut.Description = 'Start AWIW without a console window'
            $shortcut.Save()
        }
        if ($CreateShortcutOnly) { return }

        $dataPath = if ($env:AWIW_DATA_DIR) { [System.IO.Path]::GetFullPath($env:AWIW_DATA_DIR) } else { Join-Path $workspace '.awiw-data' }
        $logPath = Join-Path $dataPath 'runtime'
        [System.IO.Directory]::CreateDirectory($logPath) | Out-Null
        $probeOut = Join-Path $logPath ('launch-check-' + $PID + '.out.log')
        $probeErr = Join-Path $logPath ('launch-check-' + $PID + '.err.log')
        $context = Get-AwiwLaunchNode $workspace $logPath
        # The first start with a Node chosen in Settings: whatever stops it puts the one before back (the catch below).
        $trial = $context.Managed -and (Test-AwiwNodeTrial $workspace $context.Architecture)
        $node = Confirm-AwiwLaunchNode $context $workspace $probeOut $probeErr -DeferRepair:($DeferRepair -or $trial)
        Send-AwiwLaunchProgress 'dependencies' 'complete'
        Send-AwiwLaunchProgress 'app' 'running'

        # The app runs as AWIW.exe, a copy with no npm beside it: an update needs the Node it was copied from.
        $env:AWIW_NODE = $node
        $node = Get-AwiwBrandedNode $node $logPath $workspace
        $arguments = Quote-Argument (Join-Path $launcherScriptRoot 'run-awiw.mjs')
        if ($NoBrowser) { $arguments += ' --no-browser' }
        $launchOut = Join-Path $logPath ('launch-' + $PID + '.out.log')
        $launchErr = Join-Path $logPath ('launch-' + $PID + '.err.log')
        try {
            $launcher = Invoke-AwiwNodeEnvironment $context {
                $child = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $launchOut -RedirectStandardError $launchErr -PassThru
                $null = $child.Handle
                return $child
            }
        } catch {
            if ($context.IsRelease) { throw (Get-AwiwReleaseRepairMessage 'The included runtime could not start the application.' $logPath) }
            throw
        }
        $lockPath = Join-Path $logPath 'app-server.lock'
        for ($attempt = 0; $attempt -lt $(if ($trial) { 240 } else { 60 }); $attempt++) {
            $launcher.Refresh()
            if ($launcher.HasExited) {
                if ($launcher.ExitCode -ne 0) { throw ('AWIW could not start. See ' + $launchErr) }
                return
            }
            try {
                # Read as UTF-8: Windows PowerShell's own reading garbles a folder name with Korean letters.
                $owner = [System.IO.File]::ReadAllText($lockPath) | ConvertFrom-Json
                if ($owner.projectRoot -eq $workspace -and $owner.supervisorId) {
                    $status = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $owner.port + '/api/app/runtime') -TimeoutSec 1
                    if ($status.managed -and $status.supervisorId -eq $owner.supervisorId) {
                        if ($trial) { Complete-AwiwNodeTrial $workspace $context.Architecture }
                        return
                    }
                }
            } catch { }
            Start-Sleep -Milliseconds 500
        }
        throw ('AWIW is taking longer than expected to start. See the server logs in ' + $logPath)
    } catch {
        if ($trial) {
            Stop-AwiwLaunch $launcher
            Undo-AwiwNodeChoice $workspace $context.Architecture $_.Exception.Message
            return Start-AwiwApplication @PSBoundParameters
        }
        if ($DeferRepair) { throw }
        if ($PreparationWorker -and $script:AwiwPreparationState) {
            $script:AwiwPreparationState.status = 'failed'
            $launchMessage = Get-AwiwFirstRunText $_.Exception.Message $script:AwiwFirstRunLanguage
            $script:AwiwPreparationState.message = $launchMessage.Substring(0, [Math]::Min(700, $launchMessage.Length))
            $script:AwiwPreparationState.retryAllowed = $true
            Write-AwiwPreparationState
            exit 1
        }
        Show-LaunchError $_.Exception.Message
        exit 1
    }
}

function Start-AwiwInteractiveApplication([string]$Workspace, [string]$LauncherPath) {
    # Installed-runtime checks can block after a reboot. Display first and run
    # all checks in the existing worker after the first frame has been rendered.
    if (-not (Get-Command Show-AwiwFirstRunWindow -CommandType Function -ErrorAction SilentlyContinue)) {
        . (Join-Path $launcherScriptRoot 'first-run-window.ps1')
    }
    Show-AwiwFirstRunWindow $Workspace $LauncherPath -Mode 'launching'
}

function Invoke-AwiwInteractivePreparation([string]$Workspace, [ValidateSet('launching','first-run','recovery')][string]$Mode, [switch]$RetryPreparation) {
    if ($Mode -eq 'launching') {
        $route = Get-AwiwPreparationRoute $Workspace
        if (-not $route.showWindow) {
            $script:AwiwPreparationState.mode = 'launching'
            Write-AwiwPreparationState
            try {
                Start-AwiwApplication -NoBrowser -DeferRepair
                # Keep the existing runtime, registration and file checks.
                # A stopped Comfy is acceptable for an installed application.
                $live = Read-AwiwPreparationLive $Workspace -SkipComfyHealth
                if (-not $live.recoveryReady -or (Get-AwiwPreparationRoute $Workspace).showWindow) { throw 'The current managed registration needs recovery.' }
                $script:AwiwPreparationState.mode = 'ready'
                $script:AwiwPreparationState.status = 'ready'
                $script:AwiwPreparationState.message = ''
                $script:AwiwPreparationState.retryAllowed = $false
                Write-AwiwPreparationState
                return
            } catch { $Mode = 'recovery' }
        } else { $Mode = $route.mode }
    }
    $script:AwiwPreparationState.mode = $Mode
    Write-AwiwPreparationState
    # Repair remains in the original worker path. The UI never installs, and a
    # normal launch never probes the generation engine or starts another one.
    Start-AwiwApplication -NoBrowser
    Send-AwiwLaunchProgress 'app' 'complete'
    Wait-AwiwFirstRunReady $Workspace -RetryPreparation:$RetryPreparation -Mode $Mode
}

# Loading the functions for isolated fixtures must never launch the application.
if ($MyInvocation.InvocationName -ne '.') {
    if ($PreparationWorker) {
        . (Join-Path $launcherScriptRoot 'first-run-preparation.ps1')
        $workspace = Split-Path -Parent $launcherScriptRoot
        if (-not $PreparationLanguage) { $PreparationLanguage = Get-AwiwFirstRunLanguage }
        Initialize-AwiwPreparationState $workspace $PreparationSession $PreparationLanguage
        $script:AwiwPreparationState.mode = $PreparationMode
        Write-AwiwPreparationState
        $script:AwiwLaunchProgressCallback = {
            param($stage, $state, $detail)
            $title = switch ($stage) { 'node' { 'Node.js runtime' } 'dependencies' { 'AWIW app components' } 'app' { 'Starting AWIW' } }
            $title = Get-AwiwFirstRunText $title $script:AwiwFirstRunLanguage
            Set-AwiwPreparationRow ('app-' + $stage) $title $state 'indeterminate' 0 -1 ''
        }
        $script:AwiwNodeProgressCallback = {
            param($phase, $received, $total)
            $detail = switch ($phase) { 'downloading' { 'Downloading official Node.js' } 'verifying' { 'Verifying the download' } 'extracting' { 'Extracting the runtime' } 'checking' { 'Checking the runtime' } default { 'Preparing the runtime' } }
            $detail = Get-AwiwFirstRunText $detail $script:AwiwFirstRunLanguage
            $title = Get-AwiwFirstRunText 'Node.js runtime' $script:AwiwFirstRunLanguage
            Set-AwiwPreparationRow 'app-node' $title 'running' $(if ($phase -eq 'downloading' -and $total -gt 0) { 'determinate' } else { 'indeterminate' }) $received $total $detail
        }
        try {
            Invoke-AwiwInteractivePreparation $workspace -RetryPreparation:$RetryPreparation -Mode $PreparationMode
        } catch {
            $script:AwiwPreparationState.status = 'failed'
            $launchMessage = Get-AwiwFirstRunText $_.Exception.Message $script:AwiwFirstRunLanguage
            $script:AwiwPreparationState.message = $launchMessage.Substring(0, [Math]::Min(700, $launchMessage.Length))
            $script:AwiwPreparationState.retryAllowed = $false
            Write-AwiwPreparationState
            exit 1
        }
    } elseif ($CreateShortcutOnly -or $NoBrowser) {
        # AWIW asked to be started again with another Node: wait until it has closed.
        if ($AfterProcess) {
            $closing = Get-Process -Id $AfterProcess -ErrorAction SilentlyContinue
            if ($closing) { $null = $closing.WaitForExit(120000) }
        }
        Start-AwiwApplication -CreateShortcutOnly:$CreateShortcutOnly -NoBrowser:$NoBrowser
    } else {
        . (Join-Path $launcherScriptRoot 'first-run-preparation.ps1')
        $workspace = Split-Path -Parent $launcherScriptRoot
        Start-AwiwInteractiveApplication $workspace $PSCommandPath
    }
}
