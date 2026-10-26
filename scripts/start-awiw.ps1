param([switch]$CreateShortcutOnly, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$launcherScriptRoot = $PSScriptRoot

function Show-LaunchError([string]$message) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($message, 'AWIW', 'OK', 'Error') | Out-Null
}

function Quote-Argument([string]$value) {
    return '"' + $value.Replace('"', '\"') + '"'
}

function Get-AwiwReleaseRepairMessage([string]$reason, [string]$logPath) {
    $message = "AWIW could not use the runtime included in this application package.`r`n`r`n" + $reason +
        "`r`n`r`nDownload the complete Windows application package again and extract it into a new folder. Keep your .awiw-data, runtimes and output folders; do not overwrite or delete them." +
        "`r`n`r`nAWIW did not switch to or change your system Node.js, and did not install packages." +
        "`r`nHelp: https://github.com/chkeeho80/AWIW-WEB#get-started"
    if ($logPath) { $message += "`r`nLogs: " + $logPath }
    return $message
}

function Get-AwiwLaunchNode([string]$workspace, [string]$logPath) {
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
    try { $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source }
    catch {
        throw "This is an AWIW developer source checkout, not the ready-to-run application package.`r`n`r`nInstall Node.js 24 or newer from https://nodejs.org/en/download, reopen your terminal, then run npm ci and npm start in the AWIW folder.`r`nNo system settings were changed."
    }
    return [pscustomobject]@{ Node = $node; IsRelease = $false; Manifest = $null }
}

function Invoke-AwiwNodeEnvironment($context, [scriptblock]$start) {
    if (-not $context.IsRelease) { return & $start }
    # Windows PowerShell 5 has no child-only -Environment option. Change only
    # this launcher's process copy while creating the child, then restore it.
    # Never write User/Machine environment settings or modify the system PATH.
    $saved = @{}
    foreach ($name in @('NODE_OPTIONS', 'NODE_PATH')) {
        $saved[$name] = [System.Environment]::GetEnvironmentVariable($name, 'Process')
    }
    try {
        foreach ($name in $saved.Keys) { [System.Environment]::SetEnvironmentVariable($name, $null, 'Process') }
        return & $start
    } finally {
        foreach ($name in $saved.Keys) { [System.Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
    }
}

function Invoke-AwiwNodeProbe($context, [string]$workspace, [string]$probeOut, [string]$probeErr) {
    $probeCode = 'if(Number(process.versions.node.split(''.'')[0])<24)process.exit(24);'
    if ($context.IsRelease) {
        $expectedVersion = ConvertTo-Json $context.Manifest.nodeVersion -Compress
        $expectedArchitecture = ConvertTo-Json $context.Manifest.architecture -Compress
        $probeCode += 'if(process.versions.node!==' + $expectedVersion + ')process.exit(25);if(process.platform!=="win32"||process.arch!==' + $expectedArchitecture + ')process.exit(26);'
    }
    $probeCode += 'await import(''@noble/hashes/blake3.js'');const sharp=(await import(''sharp'')).default;if(!sharp.versions.vips)process.exit(1);await import(''./server.mjs'');'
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
    if ($context.IsRelease) { throw 'Application packages cannot run developer dependency installation.' }
    $npmCli = Join-Path (Split-Path -Parent $context.Node) 'node_modules\npm\bin\npm-cli.js'
    if (-not (Test-Path -LiteralPath $npmCli -PathType Leaf)) {
        throw "This AWIW developer source checkout needs npm dependencies. Run npm ci in the AWIW folder, then try again.`r`nNode.js and npm: https://nodejs.org/en/download"
    }
    return Start-Process -FilePath $context.Node -ArgumentList ((Quote-Argument $npmCli) + ' ci --no-audit --no-fund') -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $probeOut -RedirectStandardError $probeErr -PassThru -Wait
}

function Confirm-AwiwLaunchNode($context, [string]$workspace, [string]$probeOut, [string]$probeErr) {
    try { $probe = Invoke-AwiwNodeProbe $context $workspace $probeOut $probeErr }
    catch {
        if ($context.IsRelease) { throw (Get-AwiwReleaseRepairMessage 'The included Node.js executable could not start. Windows may have blocked it or the package may be damaged.' (Split-Path -Parent $probeErr)) }
        throw "The Node.js command for this AWIW developer source checkout could not start.`r`nInstall Node.js 24 or newer from https://nodejs.org/en/download, then reopen your terminal.`r`nLogs: $probeErr"
    }
    if ($context.IsRelease) {
        if ($probe.ExitCode -ne 0) {
            $reason = switch ($probe.ExitCode) {
                24 { 'The included Node.js version is older than 24.' }
                25 { 'The included Node.js version differs from the release manifest.' }
                26 { 'This package runtime does not match this Windows platform or architecture.' }
                default { 'The included application files or dependencies could not load.' }
            }
            throw (Get-AwiwReleaseRepairMessage $reason (Split-Path -Parent $probeErr))
        }
        return $context.Node
    }
    if ($probe.ExitCode -eq 24) { throw 'This AWIW developer source checkout requires Node.js 24 or newer. Install it from https://nodejs.org/en/download, then try again.' }
    if ($probe.ExitCode -ne 0) {
        $install = Install-AwiwSourceDependencies $context $workspace $probeOut $probeErr
        if ($install.ExitCode -ne 0) { throw ("Developer dependency installation failed. Run npm ci in the AWIW folder and inspect: " + $probeErr) }
        $probe = Invoke-AwiwNodeProbe $context $workspace $probeOut $probeErr
        if ($probe.ExitCode -ne 0) { throw ("AWIW developer dependencies are still unavailable after npm ci. See: " + $probeErr) }
    }
    return $context.Node
}

function Start-AwiwApplication([switch]$CreateShortcutOnly, [switch]$NoBrowser) {
    $workspace = Split-Path -Parent $launcherScriptRoot
    Set-Location -LiteralPath $workspace
    try {
        # A shortcut starts PowerShell hidden directly; no command prompt is needed.
        # It is machine-local because Windows shortcuts contain absolute paths.
        $shortcutPath = Join-Path $workspace 'AWIW.lnk'
        if (-not (Test-Path -LiteralPath $shortcutPath)) {
            $shell = New-Object -ComObject WScript.Shell
            $shortcut = $shell.CreateShortcut($shortcutPath)
            $shortcut.TargetPath = Join-Path $PSHOME 'powershell.exe'
            $shortcut.Arguments = '-NoLogo -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + (Quote-Argument $PSCommandPath)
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
        $node = Confirm-AwiwLaunchNode $context $workspace $probeOut $probeErr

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
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            $launcher.Refresh()
            if ($launcher.HasExited) {
                if ($launcher.ExitCode -ne 0) { throw ('AWIW could not start. See ' + $launchErr) }
                return
            }
            try {
                $owner = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
                if ($owner.projectRoot -eq $workspace -and $owner.supervisorId) {
                    $status = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $owner.port + '/api/app/runtime') -TimeoutSec 1
                    if ($status.managed -and $status.supervisorId -eq $owner.supervisorId) { return }
                }
            } catch { }
            Start-Sleep -Milliseconds 500
        }
        throw ('AWIW is taking longer than expected to start. See the server logs in ' + $logPath)
    } catch {
        Show-LaunchError $_.Exception.Message
        exit 1
    }
}

# Loading the functions for isolated fixtures must never launch the application.
if ($MyInvocation.InvocationName -ne '.') {
    Start-AwiwApplication -CreateShortcutOnly:$CreateShortcutOnly -NoBrowser:$NoBrowser
}
