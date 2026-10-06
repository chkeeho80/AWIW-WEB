param([switch]$CreateShortcutOnly, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $workspace

function Show-LaunchError([string]$message) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($message, 'AWIW', 'OK', 'Error') | Out-Null
}

function Quote-Argument([string]$value) {
    return '"' + $value.Replace('"', '\"') + '"'
}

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
    if ($CreateShortcutOnly) { exit 0 }

    $bundledNode = Join-Path $workspace 'node\node.exe'
    $node = if (Test-Path -LiteralPath $bundledNode) { $bundledNode } else { (Get-Command node.exe -ErrorAction Stop).Source }
    $dataPath = if ($env:AWIW_DATA_DIR) { [System.IO.Path]::GetFullPath($env:AWIW_DATA_DIR) } else { Join-Path $workspace '.awiw-data' }
    $logPath = Join-Path $dataPath 'runtime'
    [System.IO.Directory]::CreateDirectory($logPath) | Out-Null
    $probeOut = Join-Path $logPath ('launch-check-' + $PID + '.out.log')
    $probeErr = Join-Path $logPath ('launch-check-' + $PID + '.err.log')
    $probeCode = 'if(Number(process.versions.node.split(''.'')[0])<24)process.exit(24);await import(''@noble/hashes/blake3.js'');const sharp=(await import(''sharp'')).default;if(!sharp.versions.vips)process.exit(1)'
    $probe = Start-Process -FilePath $node -ArgumentList ('--input-type=module -e ' + (Quote-Argument $probeCode)) -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $probeOut -RedirectStandardError $probeErr -PassThru -Wait
    if ($probe.ExitCode -eq 24) { throw 'Node.js 24 or newer is required. Install it, then run AWIW again.' }
    if ($probe.ExitCode -ne 0) {
        $npmCli = Join-Path (Split-Path -Parent $node) 'node_modules\npm\bin\npm-cli.js'
        if (-not (Test-Path -LiteralPath $npmCli)) { throw 'AWIW dependencies are missing. Run npm ci in the AWIW folder, then try again.' }
        $install = Start-Process -FilePath $node -ArgumentList ((Quote-Argument $npmCli) + ' ci --no-audit --no-fund') -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $probeOut -RedirectStandardError $probeErr -PassThru -Wait
        if ($install.ExitCode -ne 0) { throw ('Dependency installation failed. See ' + $probeErr) }
    }

    $arguments = Quote-Argument (Join-Path $PSScriptRoot 'run-awiw.mjs')
    if ($NoBrowser) { $arguments += ' --no-browser' }
    $launchOut = Join-Path $logPath ('launch-' + $PID + '.out.log')
    $launchErr = Join-Path $logPath ('launch-' + $PID + '.err.log')
    $launcher = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput $launchOut -RedirectStandardError $launchErr -PassThru
    $lockPath = Join-Path $logPath 'app-server.lock'
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $launcher.Refresh()
        if ($launcher.HasExited) {
            if ($launcher.ExitCode -ne 0) { throw ('AWIW could not start. See ' + $launchErr) }
            exit 0
        }
        try {
            $owner = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
            if ($owner.projectRoot -eq $workspace -and $owner.supervisorId) {
                $status = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $owner.port + '/api/app/runtime') -TimeoutSec 1
                if ($status.managed -and $status.supervisorId -eq $owner.supervisorId) { exit 0 }
            }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    throw ('AWIW is taking longer than expected to start. See the server logs in ' + $logPath)
} catch {
    Show-LaunchError $_.Exception.Message
    exit 1
}
