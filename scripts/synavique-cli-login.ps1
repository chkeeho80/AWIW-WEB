param(
    [Parameter(Mandatory=$true)][ValidateSet('codex','claude','grok','gemini')][string]$Provider,
    [Parameter(Mandatory=$true)][string]$Executable,
    [string]$EntryPoint = '',
    [switch]$LaunchWindow
)
$ErrorActionPreference = 'Stop'
if ($LaunchWindow) {
    # Start a real console with keyboard input, rather than inheriting the
    # web server's null stdin. Only validated file paths and fixed flags occur.
    foreach ($value in @($PSCommandPath, $Executable, $EntryPoint)) {
        if ($value.Contains('"') -or $value.Contains("`r") -or $value.Contains("`n")) { throw 'Invalid executable path.' }
    }
    $launchArgs = @('-NoLogo', '-NoProfile', '-File', ('"' + $PSCommandPath + '"'), '-Provider', $Provider, '-Executable', ('"' + $Executable + '"'))
    if ($EntryPoint) { $launchArgs += @('-EntryPoint', ('"' + $EntryPoint + '"')) }
    $loginProcess = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $launchArgs -WindowStyle Normal -Wait -PassThru
    exit $loginProcess.ExitCode
}
$Host.UI.RawUI.WindowTitle = "AWIW - $Provider sign in"
$nativeArgs = @()
if ($EntryPoint) { $nativeArgs += $EntryPoint }
switch ($Provider) {
    'codex' { $nativeArgs += @('-c', 'forced_login_method="chatgpt"', 'login') }
    'claude' { $nativeArgs += @('auth', 'login', '--claudeai') }
    'grok' { $nativeArgs += @('login', '--oauth') }
    'gemini' { $nativeArgs += @('acp', '--login') }
}
Write-Host "Complete $Provider sign in using your personal account. Return to AWIW when finished."
& $Executable @nativeArgs
exit $LASTEXITCODE
