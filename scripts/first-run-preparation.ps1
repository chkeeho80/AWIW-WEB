# Pure preparation state and existing-owner adapters. Loading this file performs
# no I/O, installation, UI creation, or network requests.
function Get-AwiwPreparationDataRoot([string]$Workspace) {
    if ($env:AWIW_DATA_DIR) { return [IO.Path]::GetFullPath($env:AWIW_DATA_DIR) }
    return Join-Path $Workspace '.awiw-data'
}

function Assert-AwiwPreparationPath([string]$Path) {
    $current = [IO.Path]::GetFullPath($Path)
    while ($current) {
        try {
            if (([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'The preparation folder was redirected. Existing files were preserved.' }
        } catch [IO.FileNotFoundException] { } catch [IO.DirectoryNotFoundException] { }
        $parent = [IO.Path]::GetDirectoryName($current)
        if (-not $parent -or $parent -eq $current) { break }
        $current = $parent
    }
}

function Get-AwiwPreparationSessionPath([string]$Workspace, [string]$Session) {
    if ($Session -notmatch '^[a-f0-9]{32}$') { throw 'Invalid preparation session.' }
    return Join-Path (Join-Path (Get-AwiwPreparationDataRoot $Workspace) 'runtime\first-run') ($Session + '.json')
}

function Read-AwiwPreparationState([string]$Path, [string]$Session) {
    try {
        Assert-AwiwPreparationPath $Path
        if (([IO.FileInfo]$Path).Length -gt 65536) { return $null }
        $value = [IO.File]::ReadAllText($Path) | ConvertFrom-Json
        if ($value.schema -ne 1 -or $value.session -cne $Session -or ($value.sequence -isnot [int] -and $value.sequence -isnot [long]) -or $value.sequence -lt 0 -or $value.rows -isnot [array] -or @($value.rows).Count -gt 24 -or $value.status -notin @('preparing','ready','failed','detached')) { return $null }
        return $value
    } catch { return $null }
}

function Write-AwiwPreparationState {
    if (-not $script:AwiwPreparationState -or -not $script:AwiwPreparationStatePath) { return }
    # Progress reporting must never turn a successful installation into failure.
    try {
        $script:AwiwPreparationState.sequence++
        $script:AwiwPreparationState.updatedAt = [DateTime]::UtcNow.ToString('o')
        $path = $script:AwiwPreparationStatePath
        Assert-AwiwPreparationPath $path
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path)) | Out-Null
        $temporary = $path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
        [IO.File]::WriteAllText($temporary, ($script:AwiwPreparationState | ConvertTo-Json -Depth 8 -Compress), [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($path)) { [IO.File]::Replace($temporary, $path, [NullString]::Value) }
        else { [IO.File]::Move($temporary, $path) }
    } catch { }
}

function Initialize-AwiwPreparationState([string]$Workspace, [string]$Session) {
    $script:AwiwPreparationStatePath = Get-AwiwPreparationSessionPath $Workspace $Session
    $script:AwiwPreparationState = [ordered]@{ schema = 1; session = $Session; sequence = 0; status = 'preparing'; updatedAt = [DateTime]::UtcNow.ToString('o'); rows = @(); message = ''; retryAllowed = $false }
    Write-AwiwPreparationState
}

function Set-AwiwPreparationRow([string]$Id, [string]$Title, [string]$State = 'running', [string]$Mode = 'indeterminate', [long]$ReceivedBytes = 0, [long]$TotalBytes = -1, [string]$Detail = '') {
    if (-not $script:AwiwPreparationState -or $Id -notmatch '^[a-z][a-z0-9-]{0,39}$' -or $State -notin @('running','complete','failed','warning')) { return }
    $row = [ordered]@{ id = $Id; title = $Title; state = $State; mode = 'indeterminate'; receivedBytes = $null; totalBytes = $null; detail = $Detail }
    if ($State -eq 'running' -and $Mode -eq 'determinate' -and $TotalBytes -gt 0 -and $ReceivedBytes -ge 0 -and $ReceivedBytes -le $TotalBytes) {
        $row.mode = 'determinate'; $row.receivedBytes = $ReceivedBytes; $row.totalBytes = $TotalBytes
    }
    $rows = @($script:AwiwPreparationState.rows)
    $found = $false
    for ($index = 0; $index -lt $rows.Count; $index++) { if ($rows[$index].id -eq $Id) { $rows[$index] = $row; $found = $true; break } }
    if (-not $found -and $rows.Count -lt 24) { $rows += $row }
    $script:AwiwPreparationState.rows = $rows
    Write-AwiwPreparationState
}

function New-AwiwFirstRunRow([string]$Id, [string]$Title, [string]$State, $Progress, [string]$Detail = '') {
    $row = [ordered]@{ id = $Id; title = $Title; state = $State; mode = 'indeterminate'; receivedBytes = $null; totalBytes = $null; detail = $Detail }
    if ($State -eq 'running' -and $Progress.mode -eq 'determinate' -and $null -ne $Progress.totalBytes -and $Progress.totalBytes -gt 0 -and $null -ne $Progress.receivedBytes -and $Progress.receivedBytes -ge 0 -and $Progress.receivedBytes -le $Progress.totalBytes) {
        $row.mode = 'determinate'; $row.receivedBytes = [long]$Progress.receivedBytes; $row.totalBytes = [long]$Progress.totalBytes
    }
    return [pscustomobject]$row
}

function Get-AwiwFirstRunRows($Builtin) {
    $labels = @{ tools = 'Git 도구'; source = 'ComfyUI 소스'; python = 'Python 실행 환경'; dependencies = 'PyTorch · ComfyUI 패키지'; nodes = 'AWIW 확장 기능'; accelerators = 'GPU 가속 준비 (선택)'; verify = '실행 환경 검사'; register = '내장 환경 연결'; start = 'ComfyUI 시작' }
    $phaseLabels = @{ downloading = '다운로드 중'; verifying = '파일 확인 중'; extracting = '압축을 푸는 중'; installing = '설치 중'; checking = '필요 항목 확인 중'; 'checking-runtime' = '실행 확인 중'; working = '준비 중'; ready = '확인 완료' }
    foreach ($step in @($Builtin.steps)) {
        if (-not $labels.ContainsKey([string]$step.id) -or $step.status -notin @('running','complete','failed','skipped')) { continue }
        if ($step.id -eq 'dependencies' -and $Builtin.vcRuntime) {
            $vc = $Builtin.vcRuntime
            $vcState = if ($vc.ready -eq $true) { 'complete' } elseif ($vc.status -in @('checking','downloading','verifying-installer','installing','waiting-for-permission','still-running')) { 'running' } else { 'failed' }
            $vcDetail = switch ($vc.status) {
                'checking' { 'Windows 실행 라이브러리를 확인하고 있어요' }
                'downloading' { 'Microsoft 공식 설치 파일 다운로드 중' }
                'verifying-installer' { 'Microsoft 서명과 설치 파일 확인 중' }
                'installing' { 'Windows 설치 진행 중 · 관리자 확인창이 나타날 수 있어요' }
                'waiting-for-permission' { 'Windows 관리자 확인을 기다리고 있어요' }
                'still-running' { 'Windows 설치 프로그램이 실행 중이에요' }
                'ready' { '필요한 실행 라이브러리 검사를 통과했어요' }
                'restart-required' { 'Windows 재시작이 필요해요 · 작업을 저장한 뒤 재시작해 주세요' }
                default { 'Windows 설치 상태를 확인해 주세요' }
            }
            $vcProgress = if ($Builtin.progress.component -eq 'visual-cpp' -and $vc.status -eq 'downloading') { $Builtin.progress } else { $null }
            New-AwiwFirstRunRow 'visual-cpp' 'Visual C++ 실행 라이브러리' $vcState $vcProgress $vcDetail
            if ($vcState -ne 'complete') { continue }
        }
        $state = if ($step.status -eq 'complete') { 'complete' } elseif ($step.status -eq 'skipped' -or ($step.id -eq 'accelerators' -and $step.status -eq 'failed')) { 'warning' } elseif ($step.status -eq 'failed') { 'failed' } else { 'running' }
        $progress = if ($Builtin.progress.stage -eq $step.id) { $Builtin.progress } else { $null }
        $detail = if ($state -eq 'warning') { '기본 실행은 계속할 수 있어요 · 자세한 내용은 앱에서 확인하세요' } elseif ($state -eq 'complete') { '준비 완료' } elseif ($progress -and $phaseLabels.ContainsKey([string]$progress.phase)) { $phaseLabels[[string]$progress.phase] } else { '준비 중' }
        New-AwiwFirstRunRow ([string]$step.id) $labels[[string]$step.id] $state $progress $detail
    }
}

function Test-AwiwPreparationReady($Runtime, $Owner, $Builtin, $Health, [string]$Workspace) {
    if (-not $Runtime -or -not $Owner -or -not $Builtin -or -not $Health) { return $false }
    try { $sameRoot = [IO.Path]::GetFullPath([string]$Owner.projectRoot).TrimEnd('\') -ieq [IO.Path]::GetFullPath($Workspace).TrimEnd('\') } catch { return $false }
    return [bool]($sameRoot -and $Runtime.managed -eq $true -and $Runtime.state -eq 'running' -and $Runtime.supervisorId -and $Runtime.supervisorId -ceq $Owner.supervisorId -and $Builtin.status -eq 'complete' -and $Builtin.environmentId -and $Health.status -eq 'online' -and $Health.environmentId -ceq $Builtin.environmentId)
}

function Get-AwiwFirstRunRecovery($Builtin) {
    $blockedVc = @('installation-running','installation-state-unknown','restart-required','still-running','waiting-for-permission')
    $retry = $Builtin.status -in @('failed','canceled','interrupted') -and $Builtin.recovery.action -in @('retry-preparation','resume-installation') -and $Builtin.vcRuntime.status -notin $blockedVc -and -not $Builtin.vcRuntime.rebootRequired
    $message = if ($Builtin.vcRuntime.rebootRequired -or $Builtin.vcRuntime.status -eq 'restart-required') { 'Windows 재시작이 필요해요. 작업을 저장하고 재시작한 뒤 AWIW를 다시 실행해 주세요.' }
        elseif ($Builtin.vcRuntime.status -in $blockedVc) { 'Windows 설치가 실행 중이거나 결과를 아직 확인하지 못했어요. 설치 상태를 확인한 뒤 다시 확인해 주세요.' }
        elseif ($Builtin.status -eq 'unsupported') { '이 PC에서는 내장 환경 자동 준비를 지원하지 않아요. 지원 환경 안내를 확인해 주세요.' }
        elseif ($Builtin.status -eq 'registration-missing') { '설치 기록과 현재 연결이 일치하지 않아요. 기존 파일을 보존하고 연결 상태를 확인해 주세요.' }
        elseif ($retry) { '준비가 멈췄어요. 연결과 여유 공간을 확인한 뒤 이어서 진행할 수 있어요.' }
        else { '현재 준비 상태를 다시 확인해 주세요.' }
    return [pscustomobject]@{ canRetry = [bool]$retry; action = $(if ($retry) { 'retry-preparation' } else { 'refresh-status' }); message = $message }
}

function Read-AwiwPreparationOwner([string]$Workspace) {
    $path = Join-Path (Get-AwiwPreparationDataRoot $Workspace) 'runtime\app-server.lock'
    Assert-AwiwPreparationPath $path
    if (([IO.FileInfo]$path).Length -gt 16384) { throw 'Invalid application owner.' }
    $owner = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    if ([IO.Path]::GetFullPath([string]$owner.projectRoot).TrimEnd('\') -ine [IO.Path]::GetFullPath($Workspace).TrimEnd('\') -or -not $owner.supervisorId -or $owner.port -lt 1 -or $owner.port -gt 65535) { throw 'This application data belongs to another workspace.' }
    return $owner
}

function Read-AwiwPreparationLive([string]$Workspace) {
    $owner = Read-AwiwPreparationOwner $Workspace
    $url = 'http://127.0.0.1:' + [int]$owner.port
    $runtime = Invoke-RestMethod -Uri ($url + '/api/app/runtime') -TimeoutSec 3
    if (-not $runtime.managed -or $runtime.supervisorId -cne $owner.supervisorId) { throw 'Application instance changed. Run AWIW again to recover its current state.' }
    $environments = Invoke-RestMethod -Uri ($url + '/api/comfy/environments') -TimeoutSec 5
    $health = $null
    if ($environments.builtin.status -eq 'complete' -and $environments.builtin.environmentId) {
        $registered = @($environments.items | Where-Object { $_.id -ceq $environments.builtin.environmentId -and $_.setup.managed -eq $true })
        if ($registered.Count -eq 1) { $health = Invoke-RestMethod -Uri ($url + '/api/comfy/environments/' + [Uri]::EscapeDataString($environments.builtin.environmentId) + '/health') -TimeoutSec 5 }
    }
    # Re-read the retained owner after network awaits, including a worker restart.
    $currentOwner = Read-AwiwPreparationOwner $Workspace
    if ($currentOwner.supervisorId -cne $owner.supervisorId -or $currentOwner.port -ne $owner.port) { throw 'The application owner changed while checking readiness.' }
    $currentRuntime = Invoke-RestMethod -Uri ($url + '/api/app/runtime') -TimeoutSec 3
    if ($currentRuntime.instanceId -cne $runtime.instanceId -or $currentRuntime.supervisorId -cne $runtime.supervisorId -or $currentRuntime.state -ne 'running') { throw 'The application instance changed while checking readiness.' }
    return [pscustomobject]@{ owner = $owner; runtime = $runtime; builtin = $environments.builtin; health = $health; url = $url; ready = (Test-AwiwPreparationReady $runtime $owner $environments.builtin $health $Workspace) }
}

function Test-AwiwFirstRunNeeded([string]$Workspace) {
    # This is only a window-routing hint. Browser admission always uses live
    # current-owner/registration/health checks, never this retained hint alone.
    try {
        $data = Get-AwiwPreparationDataRoot $Workspace
        $markerPath = Join-Path $data 'runtime\first-run-complete.json'
        Assert-AwiwPreparationPath $markerPath
        if (([IO.FileInfo]$markerPath).Length -gt 8192) { return $true }
        $marker = [IO.File]::ReadAllText($markerPath) | ConvertFrom-Json
        $receipt = [IO.File]::ReadAllText((Join-Path $Workspace 'runtimes\native\.awiw-managed-install.json')) | ConvertFrom-Json
        $nodeReady = [IO.File]::Exists((Join-Path $Workspace 'node\node.exe')) -or [IO.File]::Exists((Join-Path $Workspace 'runtimes\node\24.22.1\x64\node.exe'))
        if ($marker.schema -eq 1 -and $marker.workspace -ieq [IO.Path]::GetFullPath($Workspace) -and $marker.jobId -ceq $receipt.id -and $marker.environmentId -and $nodeReady -and [IO.File]::Exists((Join-Path $Workspace 'node_modules\sharp\package.json'))) { return $false }
    } catch { }
    try { if ((Read-AwiwPreparationLive $Workspace).ready) { return $false } } catch { }
    return $true
}

function Save-AwiwFirstRunComplete([string]$Workspace, $Live) {
    if (-not $Live.ready) { throw 'Preparation is not currently ready.' }
    $path = Join-Path (Get-AwiwPreparationDataRoot $Workspace) 'runtime\first-run-complete.json'
    Assert-AwiwPreparationPath $path
    $value = [ordered]@{ schema = 1; workspace = [IO.Path]::GetFullPath($Workspace); jobId = $Live.builtin.jobId; environmentId = $Live.builtin.environmentId; checkedAt = [DateTime]::UtcNow.ToString('o') }
    [IO.File]::WriteAllText($path, ($value | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
}

function Wait-AwiwFirstRunReady([string]$Workspace, [switch]$RetryPreparation) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $retryPending = [bool]$RetryPreparation
    while ($clock.Elapsed.TotalMinutes -lt 45) {
        if ([IO.File]::Exists($script:AwiwPreparationStatePath + '.closed')) { $script:AwiwPreparationState.status = 'detached'; Write-AwiwPreparationState; return }
        $live = Read-AwiwPreparationLive $Workspace
        foreach ($row in @(Get-AwiwFirstRunRows $live.builtin)) { Set-AwiwPreparationRow $row.id $row.title $row.state $row.mode ([long]$row.receivedBytes) $(if ($null -eq $row.totalBytes) { -1 } else { [long]$row.totalBytes }) $row.detail }
        if ($live.ready) {
            try { Save-AwiwFirstRunComplete $Workspace $live } catch { } # A display-routing hint cannot invalidate live readiness.
            $script:AwiwPreparationState.status = 'ready'; $script:AwiwPreparationState.message = ''; $script:AwiwPreparationState.retryAllowed = $false
            Write-AwiwPreparationState
            return
        }
        if ($live.builtin.status -in @('failed','canceled','interrupted','registration-missing','unsupported')) {
            $recovery = Get-AwiwFirstRunRecovery $live.builtin
            if ($retryPending -and $recovery.canRetry) {
                $retryPending = $false
                # Canonical owner admission rechecks disk, active installers,
                # ownership and revision; the GUI never supplies a new profile.
                $null = Invoke-RestMethod -Uri ($live.url + '/api/comfy/setup/managed/prepare-default') -Method Post -ContentType 'application/json' -Body '{}' -TimeoutSec 30
            } else {
                $script:AwiwPreparationState.status = 'failed'; $script:AwiwPreparationState.message = $recovery.message; $script:AwiwPreparationState.retryAllowed = $recovery.canRetry
                Write-AwiwPreparationState
                return
            }
        }
        Start-Sleep -Milliseconds 800
    }
    $script:AwiwPreparationState.status = 'failed'; $script:AwiwPreparationState.retryAllowed = $false
    $script:AwiwPreparationState.message = '준비에 시간이 걸리고 있어요. 이미 진행 중인 설치는 유지됩니다. 잠시 뒤 다시 확인해 주세요.'
    Write-AwiwPreparationState
}

function Open-AwiwPreparedBrowser([string]$Workspace) {
    $live = Read-AwiwPreparationLive $Workspace
    if (-not $live.ready) { throw '준비 상태가 바뀌었어요. 현재 상태를 다시 확인해 주세요.' }
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $live.url + '/'; $info.UseShellExecute = $true
    try { $null = [Diagnostics.Process]::Start($info) }
    catch {
        # Use an already installed Windows browser only if URL shell dispatch
        # fails. No browser download, association or privacy setting changes.
        $candidates = @((Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'), (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
        $edge = $candidates | Where-Object { [IO.File]::Exists($_) } | Select-Object -First 1
        if (-not $edge) { throw }
        $null = Start-Process -FilePath $edge -ArgumentList ($live.url + '/') -PassThru
    }
}
