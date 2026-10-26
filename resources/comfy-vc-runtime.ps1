param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Probe', 'VerifyInstaller', 'Install', 'InspectState')]
    [string]$Mode,
    [string]$InstallerPath,
    [string]$ExpectedSha256,
    [string]$InstallerLog,
    [string]$StatePath
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if (-not [Environment]::Is64BitProcess -or $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { throw 'The Microsoft runtime helper requires a Windows x64 process.' }

function Write-VcResult($result) {
    $result.schema = 1; $result.mode = $Mode; $result.architecture = 'x64'
    Write-Output ('AWIW_VC_RUNTIME_RESULT=' + ($result | ConvertTo-Json -Depth 8 -Compress))
}
function Read-VcVersion {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
    $key = $null
    try {
        $key = $base.OpenSubKey('SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64')
        if ($key -and $key.GetValue('Installed', 0) -eq 1) {
            $value = ([string]$key.GetValue('Version', '')).TrimStart('v')
            if ($value -match '^\d+\.\d+\.\d+\.\d+$') { return $value }
        }
        return $null
    } finally { if ($key) { $key.Dispose() }; $base.Dispose() }
}
function Read-VcHash([System.IO.Stream]$stream) {
    $hasher = [System.Security.Cryptography.SHA256]::Create()
    try { $stream.Position = 0; return ([BitConverter]::ToString($hasher.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
    finally { $hasher.Dispose(); $stream.Position = 0 }
}
function Test-VcInstaller([string]$file, [System.IO.Stream]$stream) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    $publisher = $signature.SignerCertificate
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($file)
    $valid = $signature.Status -eq 'Valid' -and $publisher -and
        $publisher.Subject -match '(?:^|,\s*)CN=Microsoft Corporation(?:,|$)' -and
        $publisher.Subject -match '(?:^|,\s*)O=Microsoft Corporation(?:,|$)' -and
        $info.OriginalFilename -ieq 'VC_redist.x64.exe' -and
        $info.ProductName -match '^Microsoft Visual C\+\+.*Redistributable.*\(x64\)' -and
        $info.FileVersion -match '^\d+\.\d+\.\d+\.\d+$'
    return [ordered]@{ valid = [bool]$valid; signatureStatus = [string]$signature.Status;
        publisher = $(if ($valid) { 'Microsoft Corporation' } else { $null });
        version = $info.FileVersion; sha256 = (Read-VcHash $stream); bytes = $stream.Length }
}
function Read-VcState {
    if (-not $StatePath -or -not [IO.Path]::IsPathRooted($StatePath) -or [IO.Path]::GetFileName($StatePath) -ne '.awiw-vc-runtime-state.json') { throw 'Provide the exact retained runtime installation state.' }
    $item = Get-Item -LiteralPath $StatePath
    if ($item.PSIsContainer -or $item.Length -gt 16000 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'The retained runtime installation state is invalid.' }
    $value = Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json
    if ($value.schema -ne 1 -or $value.installerSha256 -notmatch '^[a-f0-9]{64}$') { throw 'The retained runtime installation state is invalid.' }
    return $value
}
function Write-VcState($changes) {
    foreach ($name in $changes.Keys) { $script:vcState | Add-Member -NotePropertyName $name -NotePropertyValue $changes[$name] -Force }
    $temporary = $StatePath + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    [IO.File]::WriteAllText($temporary, ($script:vcState | ConvertTo-Json -Depth 6 -Compress), [Text.UTF8Encoding]::new($false))
    # Windows PowerShell 5 converts $null to an empty string for this .NET
    # string parameter. NullString passes an actual null backup-file path.
    try { [IO.File]::Replace($temporary, $StatePath, [NullString]::Value) }
    finally { if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) } }
}
function Write-InstallResult($value) {
    Write-VcState $value
    Write-VcResult $value
}
function Test-VcProcess($processId, $startTicks, [string]$expectedPath) {
    if (-not $processId -or -not $startTicks -or [string]$startTicks -notmatch '^\d+$') { return 'not-recorded' }
    try { $process = Get-Process -Id $processId -ErrorAction Stop }
    catch { if ($_.CategoryInfo.Category -eq 'ObjectNotFound') { return 'gone' }; return 'unknown' }
    try {
        if (-not $process.Path) { return 'unknown' }
        if ($process.StartTime.ToUniversalTime().Ticks.ToString() -ne [string]$startTicks -or $process.Path -ine $expectedPath) { return 'gone' }
        return 'active'
    } catch { return 'unknown' }
    finally { $process.Dispose() }
}

if ($Mode -eq 'InspectState') {
    $vcState = Read-VcState
    $helper = Test-VcProcess $vcState.helperPid $vcState.helperStartTimeTicks (Join-Path $PSHOME 'powershell.exe')
    $installer = Test-VcProcess $vcState.installerPid $vcState.installerStartTimeTicks (Join-Path (Split-Path -Parent $StatePath) 'downloads\vc_redist.x64.exe')
    $active = $null
    if ($helper -eq 'active' -or $installer -eq 'active') { $active = $true }
    elseif ($helper -in @('gone', 'not-recorded') -and $installer -eq 'gone') { $active = $false }
    Write-VcResult ([ordered]@{ active = $active; knownInstaller = ($installer -ne 'not-recorded'); helperState = $helper; installerState = $installer })
    exit 0
}

if ($Mode -eq 'Probe') {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AwiwVcDllProbe {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
    [DllImport("kernel32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool FreeLibrary(IntPtr module);
}
'@
    $items = @()
    foreach ($name in @('vcruntime140.dll', 'msvcp140.dll', 'vcruntime140_1.dll')) {
        # Only the OS system directory and its dependencies are eligible. A
        # similarly named file in an app/download folder is not system readiness.
        $handle = [AwiwVcDllProbe]::LoadLibraryEx((Join-Path ([Environment]::SystemDirectory) $name), [IntPtr]::Zero, 0x00000800)
        $code = if ($handle -eq [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::GetLastWin32Error() } else { 0 }
        if ($handle -ne [IntPtr]::Zero) { [void][AwiwVcDllProbe]::FreeLibrary($handle) }
        $items += [ordered]@{ name = $name; loadable = ($handle -ne [IntPtr]::Zero); errorCode = $code }
    }
    $bootId = $null
    try { $bootId = (Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString('o') } catch { }
    Write-VcResult ([ordered]@{ ready = (@($items | Where-Object { -not $_.loadable }).Count -eq 0); dlls = $items; installedVersion = (Read-VcVersion); bootId = $bootId })
    exit 0
}

if (-not $InstallerPath -or -not [IO.Path]::IsPathRooted($InstallerPath)) { throw 'Provide the exact local Microsoft installer.' }
$item = Get-Item -LiteralPath $InstallerPath
if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'The Microsoft runtime installer must be an ordinary file.' }
# Disallow writes/deletion while authenticating and creating the installer child.
$stream = [IO.File]::Open($item.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
try {
    $verified = Test-VcInstaller $item.FullName $stream
    if ($Mode -eq 'VerifyInstaller') { Write-VcResult $verified; exit 0 }
    if (-not $verified.valid -or $ExpectedSha256 -notmatch '^[a-f0-9]{64}$' -or $ExpectedSha256 -ne $verified.sha256) { throw 'The Microsoft runtime installer identity or contents changed. It was not executed.' }
    if (-not $InstallerLog -or -not [IO.Path]::IsPathRooted($InstallerLog)) { throw 'Provide the exact local installer log.' }
    $expectedTarget = Split-Path -Parent (Split-Path -Parent $item.FullName)
    if ($StatePath -ine (Join-Path $expectedTarget '.awiw-vc-runtime-state.json') -or $InstallerLog -ine (Join-Path $expectedTarget 'vc-runtime-install.log')) { throw 'Use the owned installer state and log locations.' }
    $script:vcState = Read-VcState
    if ($vcState.installerSha256 -ne $ExpectedSha256) { throw 'The retained runtime installer identity changed.' }
    $registered = Read-VcVersion
    if ($registered -and [version]$registered -gt [version]$verified.version) {
        Write-InstallResult ([ordered]@{ status = 'newer-preserved'; exitCode = 1638; uacRequested = $false; installerPid = $null })
        exit 0
    }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    try { $principal = [Security.Principal.WindowsPrincipal]::new($identity); $administrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
    finally { $identity.Dispose() }
    $arguments = '/install /passive /norestart /log "' + $InstallerLog + '"'
    $self = [Diagnostics.Process]::GetCurrentProcess()
    try { Write-VcState ([ordered]@{ status = 'waiting-for-permission'; helperPid = $PID; helperStartTimeTicks = $self.StartTime.ToUniversalTime().Ticks.ToString(); uacRequested = (-not $administrator) }) }
    finally { $self.Dispose() }
    try {
        if ($administrator) { $child = Start-Process -FilePath $item.FullName -ArgumentList $arguments -PassThru -WindowStyle Hidden }
        else { $child = Start-Process -FilePath $item.FullName -ArgumentList $arguments -Verb RunAs -PassThru -WindowStyle Hidden }
        $null = $child.Handle
        $childStart = $null
        try { $childStart = $child.StartTime.ToUniversalTime().Ticks.ToString() } catch { }
        Write-VcState ([ordered]@{ status = 'still-running'; installerPid = $child.Id; installerStartTimeTicks = $childStart })
    } catch {
        $exception = $_.Exception
        while ($exception.InnerException) { $exception = $exception.InnerException }
        if ($exception -is [ComponentModel.Win32Exception] -and $exception.NativeErrorCode -eq 1223) {
            Write-InstallResult ([ordered]@{ status = 'canceled'; exitCode = 1223; uacRequested = (-not $administrator); installerPid = $null })
            exit 0
        }
        throw
    }
    # A UAC-elevated Windows installer is not guaranteed to remain in the
    # unelevated caller's Job Object. Never claim cancellation reversed it.
    if (-not $child.WaitForExit(600000)) {
        Write-InstallResult ([ordered]@{ status = 'still-running'; exitCode = $null; uacRequested = (-not $administrator); installerPid = $child.Id })
        exit 0
    }
    $child.Refresh()
    $exitCode = [int]$child.ExitCode
    Write-InstallResult ([ordered]@{ status = $(if ($exitCode -in @(0, 1638, 3010)) { 'finished' } else { 'failed' }); exitCode = $exitCode; uacRequested = (-not $administrator); installerPid = $child.Id })
} finally { $stream.Dispose() }
