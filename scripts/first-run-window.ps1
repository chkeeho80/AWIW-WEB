# Windows inbox WPF only. The installation worker is the ordinary launcher in
# another process, so downloads and OS installation never block this UI thread.
function Start-AwiwFirstRunWindowWorker([switch]$Retry) {
    $view = $script:AwiwFirstRunView
    $view.Session = [Guid]::NewGuid().ToString('N')
    $view.StatePath = Get-AwiwPreparationSessionPath $view.Workspace $view.Session
    $view.Sequence = -1; $view.Status = 'preparing'; $view.LastState = $null
    $view.Action.IsEnabled = $true
    $view.ErrorText.Visibility = 'Collapsed'; $view.Action.Visibility = 'Collapsed'; $view.Complete.Visibility = 'Collapsed'; $view.Content.Visibility = 'Visible'
    $view.Subtitle.Text = '이 PC에서 AWIW를 시작할 준비를 하고 있어요.'
    $view.Rows.Clear(); $view.RowPanel.Children.Clear()
    $workerArguments = '-NoLogo -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + (Quote-Argument $view.Launcher) + ' -PreparationWorker -PreparationSession ' + $view.Session
    if ($Retry) { $workerArguments += ' -RetryPreparation' }
    $view.Worker = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $workerArguments -WorkingDirectory $view.Workspace -WindowStyle Hidden -PassThru
    $null = $view.Worker.Handle
}

function Update-AwiwFirstRunWindow {
    $view = $script:AwiwFirstRunView
    if (-not $view.Worker) { return }
    $state = Read-AwiwPreparationState $view.StatePath $view.Session
    if (-not $state) {
        $view.Worker.Refresh()
        if ($view.Worker.HasExited) { $view.ErrorText.Text = '준비 상태를 읽지 못했어요. 기존 파일은 보존됐습니다. 로그를 확인한 뒤 다시 실행해 주세요.'; $view.ErrorText.Visibility = 'Visible'; $view.Action.Content = '다시 확인'; $view.Action.Visibility = 'Visible'; $view.Action.IsEnabled = $true; $view.Status = 'failed' }
        return
    }
    if ($state.sequence -le $view.Sequence) { return }
    $view.Sequence = $state.sequence; $view.LastState = $state; $view.Status = $state.status
    foreach ($item in @($state.rows)) {
        if (-not $view.Rows.ContainsKey([string]$item.id)) {
            $row = [Windows.Controls.StackPanel]::new(); $row.Margin = '0,0,0,18'
            $line = [Windows.Controls.DockPanel]::new()
            $icon = [Windows.Controls.TextBlock]::new(); $icon.Width = 26; $icon.FontSize = 17; $icon.Foreground = $view.Purple; $icon.Text = '●'
            [Windows.Controls.DockPanel]::SetDock($icon, 'Left'); $null = $line.Children.Add($icon)
            $title = [Windows.Controls.TextBlock]::new(); $title.FontSize = 14; $title.FontWeight = 'SemiBold'; $title.Foreground = $view.Ink; $title.Text = [string]$item.title
            $null = $line.Children.Add($title); $null = $row.Children.Add($line)
            $detail = [Windows.Controls.TextBlock]::new(); $detail.Margin = '26,4,0,0'; $detail.FontSize = 12; $detail.Foreground = $view.Muted; $detail.TextWrapping = 'Wrap'
            $null = $row.Children.Add($detail)
            $barHost = [Windows.Controls.Border]::new(); $barHost.Margin = '26,10,0,0'; $barHost.Height = 7
            $bar = [Windows.Controls.ProgressBar]::new(); $bar.Height = 6; $bar.Minimum = 0; $bar.Maximum = 100; $bar.Foreground = $view.Purple; $bar.Background = '#EEEAF7'; $bar.BorderThickness = 0; $bar.IsIndeterminate = $true
            $barHost.Child = $bar; $null = $row.Children.Add($barHost)
            $null = $view.RowPanel.Children.Add($row)
            $view.Rows[[string]$item.id] = @{ Panel=$row; Icon=$icon; Title=$title; Detail=$detail; Host=$barHost; Bar=$bar; State='' }
            $fade = [Windows.Media.Animation.DoubleAnimation]::new(0, 1, [TimeSpan]::FromMilliseconds(240)); $row.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
            $view.Scroll.ScrollToBottom()
        }
        $controls = $view.Rows[[string]$item.id]
        $controls.Detail.Text = [string]$item.detail
        if ($item.state -eq 'running') {
            $controls.Bar.IsIndeterminate = $item.mode -ne 'determinate'
            if ($item.mode -eq 'determinate' -and $item.totalBytes -gt 0 -and $item.receivedBytes -ge 0 -and $item.receivedBytes -le $item.totalBytes) {
                $percent = 100.0 * [double]$item.receivedBytes / [double]$item.totalBytes
                $controls.Bar.Value = $percent
                $controls.Detail.Text = ([string]$item.detail) + ('  {0:N1} / {1:N1} MB' -f ($item.receivedBytes / 1000000.0), ($item.totalBytes / 1000000.0))
            }
        }
        if ($controls.State -ne $item.state) {
            $controls.State = [string]$item.state
            if ($item.state -eq 'running') { $controls.Icon.Text = '●'; $controls.Icon.Foreground = $view.Purple; $controls.Host.Visibility = 'Visible'; $controls.Host.BeginAnimation([Windows.FrameworkElement]::HeightProperty, $null); $controls.Host.Height = 7 }
            else {
                $controls.Bar.IsIndeterminate = $false
                $controls.Icon.Text = if ($item.state -eq 'complete') { '✓' } elseif ($item.state -eq 'warning') { '·' } else { '!' }
                $controls.Icon.Foreground = if ($item.state -eq 'complete') { $view.Green } elseif ($item.state -eq 'warning') { $view.Muted } else { $view.Red }
                # Collapse the gauge after real validation; no simulated march
                # toward 100% and no completion check for optional failures.
                $collapse = [Windows.Media.Animation.DoubleAnimation]::new(7, 0, [TimeSpan]::FromMilliseconds(230))
                $controls.Host.BeginAnimation([Windows.FrameworkElement]::HeightProperty, $collapse)
            }
        }
    }
    if ($state.status -eq 'ready') {
        $view.Content.Visibility = 'Collapsed'; $view.Complete.Visibility = 'Visible'; $view.Subtitle.Text = '시작할 준비가 모두 끝났어요.'
        $view.Action.Content = 'AWIW 열기'; $view.Action.Visibility = 'Visible'; $view.Action.IsEnabled = $true
        $fade = [Windows.Media.Animation.DoubleAnimation]::new(0, 1, [TimeSpan]::FromMilliseconds(320)); $view.Complete.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
    } elseif ($state.status -eq 'failed') {
        $view.ErrorText.Text = [string]$state.message; $view.ErrorText.Visibility = 'Visible'
        $view.Action.Content = if ($state.retryAllowed) { '이어서 준비하기' } else { '다시 확인' }
        $view.Action.Visibility = 'Visible'; $view.Action.IsEnabled = $true
        $view.Subtitle.Text = '준비가 잠시 멈췄어요. 완료한 파일은 보존돼요.'
    }
}

function Show-AwiwFirstRunWindow([string]$Workspace, [string]$LauncherPath) {
    Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase | Out-Null
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $key = ([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($Workspace).ToLowerInvariant())))).Replace('-','').Substring(0,32) } finally { $hasher.Dispose() }
    $mutex = [Threading.Mutex]::new($false, ('Local\AWIW.FirstRun.' + $key))
    $owned = $false
    try {
        try { $owned = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owned = $true }
        if (-not $owned) { return } # Existing preparation window owns this workspace.
        [xml]$markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Title="AWIW 시작 준비" Width="520" Height="660" ResizeMode="NoResize" WindowStartupLocation="CenterScreen" Background="#FCFBFE" FontFamily="Segoe UI, Malgun Gothic" Foreground="#24202E">
  <Window.Resources>
    <Style TargetType="Button"><Setter Property="Cursor" Value="Hand"/><Setter Property="FontSize" Value="14"/><Setter Property="Padding" Value="20,12"/><Setter Property="BorderThickness" Value="0"/><Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button"><Border x:Name="ButtonBorder" Background="{TemplateBinding Background}" CornerRadius="10" Padding="{TemplateBinding Padding}"><ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border><ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="ButtonBorder" Property="Opacity" Value="0.88"/></Trigger><Trigger Property="IsEnabled" Value="False"><Setter TargetName="ButtonBorder" Property="Opacity" Value="0.55"/></Trigger></ControlTemplate.Triggers></ControlTemplate></Setter.Value></Setter></Style>
  </Window.Resources>
  <Grid Margin="32,27,32,24">
    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
    <StackPanel Grid.Row="0" Margin="0,0,0,22"><DockPanel><TextBlock Text="AWIW" FontSize="27" FontWeight="ExtraBold" Foreground="#6638B6"/><TextBlock Text="FIRST RUN" FontSize="10" FontWeight="SemiBold" Foreground="#91849F" VerticalAlignment="Center" Margin="15,5,0,0"/></DockPanel><TextBlock Text="나만의 작업실을 준비하고 있어요" FontSize="20" FontWeight="SemiBold" Margin="0,17,0,7"/><TextBlock x:Name="Subtitle" Text="초기화 중…" Foreground="#81788C" FontSize="12" TextWrapping="Wrap"/></StackPanel>
    <Grid Grid.Row="1">
      <Border x:Name="InstallContent" Background="White" CornerRadius="14" BorderBrush="#EFEAF5" BorderThickness="1" Padding="20,21,17,8"><ScrollViewer x:Name="RowsScroll" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled"><StackPanel x:Name="RowsPanel"><StackPanel x:Name="InitialRow"><TextBlock Text="시작에 필요한 항목을 확인하고 있어요" FontSize="13" Foreground="#81788C"/><ProgressBar IsIndeterminate="True" Height="6" Margin="0,16,0,20" Foreground="#7544C7" BorderThickness="0" Background="#EEEAF7"/></StackPanel></StackPanel></ScrollViewer></Border>
      <StackPanel x:Name="CompletePanel" Visibility="Collapsed" VerticalAlignment="Center" HorizontalAlignment="Center" Margin="0,0,0,15"><Border Width="72" Height="72" CornerRadius="36" Background="#F0EAFB" Margin="0,0,0,22"><TextBlock Text="✓" Foreground="#7040BD" FontSize="36" VerticalAlignment="Center" HorizontalAlignment="Center"/></Border><TextBlock Text="준비가 완료됐어요" FontSize="24" FontWeight="SemiBold" HorizontalAlignment="Center"/><TextBlock Text="이제 AWIW에서 가진 자산을 둘러보고&#10;나만의 작업을 시작해 보세요." FontSize="13" LineHeight="23" TextAlignment="Center" Foreground="#81788C" Margin="0,14,0,0"/><TextBlock Text="생성 모델은 필요한 기능에서 준비할 수 있어요." FontSize="11" Foreground="#9A90A4" Margin="0,24,0,0" TextAlignment="Center"/></StackPanel>
    </Grid>
    <TextBlock Grid.Row="2" x:Name="ErrorText" Visibility="Collapsed" Foreground="#AE3C52" FontSize="12" TextWrapping="Wrap" MaxHeight="95" Margin="0,13,0,0"/>
    <StackPanel Grid.Row="3" Margin="0,20,0,0"><Button x:Name="ActionButton" Visibility="Collapsed" Content="AWIW 열기" Background="#7040BD" Foreground="White" FontWeight="SemiBold" Margin="0,0,0,12"/><DockPanel><Button x:Name="LogsButton" Content="설치 로그" Padding="0,3" Background="Transparent" Foreground="#81788C" FontSize="11" DockPanel.Dock="Right"/><TextBlock Text="창을 닫아도 시작된 설치는 계속돼요.&#10;다시 실행하면 진행 상태를 확인할 수 있어요." FontSize="10" Foreground="#9A90A4" LineHeight="16"/></DockPanel></StackPanel>
  </Grid>
</Window>
'@
        $reader = [Xml.XmlNodeReader]::new($markup)
        try { $window = [Windows.Markup.XamlReader]::Load($reader) } finally { $reader.Close() }
        $brush = [Windows.Media.BrushConverter]::new()
        $script:AwiwFirstRunView = @{ Workspace=$Workspace; Launcher=$LauncherPath; Window=$window; RowPanel=$window.FindName('RowsPanel'); Scroll=$window.FindName('RowsScroll'); Rows=@{}; Subtitle=$window.FindName('Subtitle'); ErrorText=$window.FindName('ErrorText'); Action=$window.FindName('ActionButton'); Content=$window.FindName('InstallContent'); Complete=$window.FindName('CompletePanel'); Purple=$brush.ConvertFromString('#7544C7'); Ink=$brush.ConvertFromString('#292232'); Muted=$brush.ConvertFromString('#91869C'); Green=$brush.ConvertFromString('#31916C'); Red=$brush.ConvertFromString('#BC4C62'); Status='preparing'; Worker=$null; Session=$null; StatePath=$null }
        $timer = [Windows.Threading.DispatcherTimer]::new(); $timer.Interval = [TimeSpan]::FromMilliseconds(220); $script:AwiwFirstRunView.Timer = $timer
        $timer.Add_Tick({ try { Update-AwiwFirstRunWindow } catch { $script:AwiwFirstRunView.ErrorText.Text='상태 표시를 갱신하지 못했어요. 설치 로그를 확인해 주세요.'; $script:AwiwFirstRunView.ErrorText.Visibility='Visible' } })
        $window.Add_Loaded({ try { Start-AwiwFirstRunWindowWorker; $script:AwiwFirstRunView.Timer.Start() } catch { $script:AwiwFirstRunView.ErrorText.Text=$_.Exception.Message; $script:AwiwFirstRunView.ErrorText.Visibility='Visible' } })
        $script:AwiwFirstRunView.Action.Add_Click({
            $view = $script:AwiwFirstRunView
            $view.Action.IsEnabled = $false
            try {
                if ($view.Status -eq 'ready') { Open-AwiwPreparedBrowser $view.Workspace; $view.Window.Close() }
                else { $view.Worker.Refresh(); if ($view.Worker.HasExited) { Start-AwiwFirstRunWindowWorker -Retry:($view.LastState -and $view.LastState.retryAllowed) } else { $view.Action.IsEnabled = $true } }
            } catch { $view.ErrorText.Text=$_.Exception.Message; $view.ErrorText.Visibility='Visible'; $view.Action.IsEnabled=$true }
        })
        $window.FindName('LogsButton').Add_Click({ try { $folder=Join-Path (Get-AwiwPreparationDataRoot $script:AwiwFirstRunView.Workspace) 'runtime'; if([IO.Directory]::Exists($folder)){ $null=Start-Process -FilePath 'explorer.exe' -ArgumentList ('"'+$folder+'"') -PassThru } } catch { } })
        $window.Add_Closed({ $view=$script:AwiwFirstRunView; $view.Timer.Stop(); if($view.StatePath){try{Assert-AwiwPreparationPath ($view.StatePath+'.closed');[IO.File]::WriteAllText($view.StatePath+'.closed','closed')}catch{}} })
        $null = $window.ShowDialog()
    } finally { if ($owned) { $mutex.ReleaseMutex() }; $mutex.Dispose() }
}
