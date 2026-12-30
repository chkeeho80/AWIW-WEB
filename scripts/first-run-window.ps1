# Windows inbox WPF only. The installation worker is the ordinary launcher in
# another process, so downloads and OS installation never block this UI thread.
# The moving picture is first-run-ribbon.cs, with first-run-companion.cs for the long waits; this file is the words, the button and what they follow.
function Get-AwiwFirstRunWindowText([string]$Text) {
    return Get-AwiwFirstRunText $Text $script:AwiwFirstRunView.Language
}

# The share of the whole that a step usually takes, in the order the steps come: how far the ribbon is written.
$script:AwiwFirstRunShares = @(
    @('app-node', 6), @('app-dependencies', 7), @('app-app', 3), @('tools', 5), @('source', 6), @('python', 6), @('visual-cpp', 5),
    @('dependencies', 30), @('nodes', 9), @('accelerators', 7), @('verify', 6), @('register', 4), @('start', 6)
)
$script:AwiwLaunchShares = @(@('app-node', 35), @('app-dependencies', 35), @('app-app', 30))

function Get-AwiwFirstRunShare($Rows, [string]$Mode) {
    $shares = if ($Mode -eq 'launching') { $script:AwiwLaunchShares } else { $script:AwiwFirstRunShares }
    $before = 0; $done = 0.0
    foreach ($share in $shares) {
        $row = @($Rows | Where-Object { $_.id -eq $share[0] }) | Select-Object -Last 1
        if ($row) {
            # Only bytes that really arrived move it inside a step; a step of unknown length holds its place until it is done.
            $part = if ($row.state -in @('complete', 'warning')) { 1 } elseif ($row.state -eq 'running' -and $row.mode -eq 'determinate' -and $row.totalBytes -gt 0 -and $row.receivedBytes -ge 0 -and $row.receivedBytes -le $row.totalBytes) { [double]$row.receivedBytes / [double]$row.totalBytes } else { 0 }
            $done = $before + $share[1] * $part
        }
        $before += $share[1]
    }
    return $done / 100
}

# What to say of the present state: the step at work, its detail and the bytes that arrived.
function Get-AwiwFirstRunWords($State, [string]$Mode, $Copy) {
    $words = @{ Title = $Copy.heading; Detail = $Copy.subtitle; Received = ''; Total = '' }
    $row = @($State.rows | Where-Object { $_.state -eq 'running' }) | Select-Object -Last 1
    if ($row -and $Mode -eq 'launching') { $words.Detail = [string]$row.title }
    elseif ($row) {
        $words.Title = [string]$row.title; $words.Detail = [string]$row.detail
        if ($row.mode -eq 'determinate' -and $row.totalBytes -gt 0 -and $row.receivedBytes -ge 0 -and $row.receivedBytes -le $row.totalBytes) {
            $words.Received = '{0:N1}' -f ($row.receivedBytes / 1000000.0); $words.Total = ' / {0:N1} MB' -f ($row.totalBytes / 1000000.0)
        }
    }
    return $words
}

function New-AwiwFirstRunAnimation([double]$From, [double]$To, [int]$Milliseconds, [int]$Delay = 0) {
    $animation = [Windows.Media.Animation.DoubleAnimation]::new($From, $To, [TimeSpan]::FromMilliseconds($Milliseconds))
    $animation.BeginTime = [TimeSpan]::FromMilliseconds($Delay)
    $ease = [Windows.Media.Animation.QuinticEase]::new(); $ease.EasingMode = 'EaseOut'; $animation.EasingFunction = $ease
    return $animation
}

function Move-AwiwFirstRunElement($Element, [double]$From, [double]$To, [double]$FromOpacity, [double]$ToOpacity, [int]$Milliseconds, [int]$Delay = 0) {
    $shift = [Windows.Media.TranslateTransform]::new(0, $From); $Element.RenderTransform = $shift
    $blur = [Windows.Media.Effects.BlurEffect]::new(); $blur.Radius = 9 * (1 - $FromOpacity); $Element.Effect = $blur
    $Element.Opacity = $FromOpacity
    $shift.BeginAnimation([Windows.Media.TranslateTransform]::YProperty, (New-AwiwFirstRunAnimation $From $To $Milliseconds $Delay))
    $blur.BeginAnimation([Windows.Media.Effects.BlurEffect]::RadiusProperty, (New-AwiwFirstRunAnimation (9 * (1 - $FromOpacity)) (9 * (1 - $ToOpacity)) $Milliseconds $Delay))
    $fade = New-AwiwFirstRunAnimation $FromOpacity $ToOpacity $Milliseconds $Delay
    if ($ToOpacity -eq 1) { $fade.Add_Completed({ $Element.Effect = $null }.GetNewClosure()) }
    else { $fade.Add_Completed({ if ($Element.Parent) { $Element.Parent.Children.Remove($Element) } }.GetNewClosure()) }
    $Element.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
}

function New-AwiwFirstRunLine([string]$Text, [double]$Size, [string]$Color, [bool]$Strong) {
    $line = [Windows.Controls.TextBlock]::new(); $line.Text = $Text; $line.FontSize = $Size; $line.TextTrimming = 'CharacterEllipsis'
    $line.Foreground = [Windows.Media.BrushConverter]::new().ConvertFromString($Color)
    if ($Strong) { $line.FontFamily = $script:AwiwFirstRunView.TitleFont; $line.FontWeight = 'SemiBold' }
    return $line
}

# One thing at a time: the next step rises in as the one before leaves.
function Set-AwiwFirstRunWords($Words) {
    $view = $script:AwiwFirstRunView
    if (-not $view.Line -or $view.Line.Title.Text -cne $Words.Title) {
        if ($view.Line) { Move-AwiwFirstRunElement $view.Line.Panel 0 -34 1 0 300 }
        $panel = [Windows.Controls.DockPanel]::new(); $panel.VerticalAlignment = 'Bottom'; $panel.LastChildFill = $true
        $bytes = [Windows.Controls.StackPanel]::new(); $bytes.Orientation = 'Horizontal'; $bytes.VerticalAlignment = 'Bottom'; [Windows.Controls.DockPanel]::SetDock($bytes, 'Right')
        $received = New-AwiwFirstRunLine '' 24 '#F1EEE8' $true; $total = New-AwiwFirstRunLine '' 15 '#99F1EEE8' $true; $total.VerticalAlignment = 'Bottom'; $total.Margin = '0,0,0,3'
        [Windows.Documents.Typography]::SetNumeralAlignment($received, 'Tabular')
        $null = $bytes.Children.Add($received); $null = $bytes.Children.Add($total)
        $texts = [Windows.Controls.StackPanel]::new()
        $title = New-AwiwFirstRunLine $Words.Title 24 '#F1EEE8' $true; $detail = New-AwiwFirstRunLine '' 13 '#99F1EEE8' $false; $detail.Margin = '0,6,20,0'; $detail.MinHeight = 18
        $null = $texts.Children.Add($title); $null = $texts.Children.Add($detail)
        $null = $panel.Children.Add($bytes); $null = $panel.Children.Add($texts); $null = $view.Words.Children.Add($panel)
        Move-AwiwFirstRunElement $panel 30 0 0 1 520 $(if ($view.Line) { 90 } else { 0 })
        $view.Line = @{ Panel = $panel; Title = $title; Detail = $detail; Received = $received; Total = $total }
    }
    $view.Line.Detail.Text = $Words.Detail; $view.Line.Received.Text = $Words.Received; $view.Line.Total.Text = $Words.Total
}

function Set-AwiwFirstRunAction([string]$Text) {
    $action = $script:AwiwFirstRunView.Action
    if ($action.Visibility -eq 'Visible' -and $action.Content -ceq $Text) { $action.IsEnabled = $true; return }
    $action.Content = $Text; $action.Visibility = 'Visible'; $action.IsEnabled = $true
    Move-AwiwFirstRunElement $action 14 0 0 1 420
}

function Set-AwiwFirstRunSpot($Button, [double]$From, [double]$To) {
    $spot = $Button.Template.FindName('Spot', $Button); if (-not $spot) { return }
    $at = [Windows.Input.Mouse]::GetPosition($Button); $size = 2.2 * [Math]::Max(1, $Button.ActualWidth)
    $spot.Width = $size; $spot.Height = $size; $spot.RenderTransformOrigin = '0.5,0.5'
    [Windows.Controls.Canvas]::SetLeft($spot, $at.X - $size / 2); [Windows.Controls.Canvas]::SetTop($spot, $at.Y - $size / 2)
    $grow = [Windows.Media.ScaleTransform]::new($From, $From); $spot.RenderTransform = $grow
    foreach ($axis in @([Windows.Media.ScaleTransform]::ScaleXProperty, [Windows.Media.ScaleTransform]::ScaleYProperty)) { $grow.BeginAnimation($axis, (New-AwiwFirstRunAnimation $From $To 480)) }
}

# The reason a start stopped takes the place of the words; the dot comes to rest beside its title.
function Show-AwiwFirstRunStop([string]$Message, [string]$Action) {
    $view = $script:AwiwFirstRunView
    $view.Words.Visibility = 'Collapsed'; $view.Note.Text = ''
    $view.StopTitle.Text = Get-AwiwFirstRunWindowText $(if ($view.Copy.paused) { $view.Copy.paused } else { 'Startup has paused. Existing files are preserved.' })
    $view.ErrorText.Text = Get-AwiwFirstRunWindowText $Message
    if ($view.ErrorText.Visibility -ne 'Visible') {
        $view.ErrorText.Visibility = 'Visible'; $view.Stop.Visibility = 'Visible'
        Move-AwiwFirstRunElement $view.Stop 16 0 0 1 560 220
        if ($view.Ribbon) { $view.Ribbon.Fall() }
    }
    Set-AwiwFirstRunAction (Get-AwiwFirstRunWindowText $Action)
}

function Hide-AwiwFirstRunStop {
    $view = $script:AwiwFirstRunView
    $view.ErrorText.Text = ''; $view.ErrorText.Visibility = 'Collapsed'; $view.Stop.Visibility = 'Collapsed'; $view.Words.Visibility = 'Visible'
    $view.Note.Text = Get-AwiwFirstRunWindowText $view.Copy.closing
    if ($view.Ribbon) { $view.Ribbon.Rise() }
}

function Start-AwiwFirstRunWindowWorker([switch]$Retry) {
    $view = $script:AwiwFirstRunView
    if ($view.Mode -eq 'ready') { throw 'A ready launch window does not run installation or recovery.' }
    $view.Session = [Guid]::NewGuid().ToString('N')
    $view.StatePath = Get-AwiwPreparationSessionPath $view.Workspace $view.Session
    $view.Sequence = -1; $view.Status = 'preparing'; $view.LastState = $null; $view.StateWritten = $null
    $view.Action.IsEnabled = $false; $view.Action.Visibility = 'Collapsed'
    Hide-AwiwFirstRunStop
    Set-AwiwFirstRunWords @{ Title = (Get-AwiwFirstRunWindowText $view.Copy.heading); Detail = (Get-AwiwFirstRunWindowText $view.Copy.subtitle); Received = ''; Total = '' }
    $workerArguments = '-NoLogo -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + (Quote-Argument $view.Launcher) + ' -PreparationWorker -PreparationSession ' + $view.Session + ' -PreparationLanguage ' + $view.Language + ' -PreparationMode ' + $view.Mode
    if ($Retry) { $workerArguments += ' -RetryPreparation' }
    $view.Worker = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $workerArguments -WorkingDirectory $view.Workspace -WindowStyle Hidden -PassThru
    $null = $view.Worker.Handle
}

function Set-AwiwFirstRunWindowMode([ValidateSet('launching','first-run','recovery','ready')][string]$Mode) {
    $view = $script:AwiwFirstRunView
    $view.Mode = $Mode; $view.Copy = Get-AwiwPreparationWindowCopy $Mode
    $view.Window.Title = Get-AwiwFirstRunWindowText $view.Copy.title
    $view.Note.Text = Get-AwiwFirstRunWindowText $view.Copy.closing
    $view.Logs.Content = Get-AwiwFirstRunWindowText $(if ($view.Copy.logs) { $view.Copy.logs } else { 'Startup logs' })
}

function Show-AwiwFirstRunReady($State) {
    $view = $script:AwiwFirstRunView
    $view.Status = 'ready'
    # A step that could not be done but is not needed keeps its explanation.
    $warning = @($State.rows | Where-Object { $_.state -eq 'warning' }) | Select-Object -Last 1
    $detail = if ($warning) { [string]$warning.title + ' · ' + [string]$warning.detail } elseif ($view.Mode -in @('launching', 'ready')) { '' } else { Get-AwiwFirstRunWindowText 'Generation models can be added when you need them.' }
    Set-AwiwFirstRunWords @{ Title = (Get-AwiwFirstRunWindowText 'Your workspace is ready'); Detail = $detail; Received = ''; Total = '' }
    $view.Note.Text = Get-AwiwFirstRunWindowText 'AWIW keeps running if you close this window.'
    $view.Logs.Visibility = 'Collapsed'
    if ($view.Stop.Visibility -eq 'Visible') { Hide-AwiwFirstRunStop }
    if ($view.Ribbon) { $view.Ribbon.Land() }
    Set-AwiwFirstRunAction (Get-AwiwFirstRunWindowText 'Open AWIW')
}

function Update-AwiwFirstRunWindow {
    $view = $script:AwiwFirstRunView
    if (-not $view.Worker -or $view.Status -in @('ready', 'failed')) { return }
    # Read only what was written since: reading in vain would make the picture stumble.
    $written = [IO.File]::GetLastWriteTimeUtc($view.StatePath)
    $state = if ($written -ne $view.StateWritten) { Read-AwiwPreparationState $view.StatePath $view.Session }
    if (-not $state) {
        $view.Worker.Refresh()
        if ($view.Worker.HasExited -and $view.Status -ne 'failed') {
            # Its last words may have been written just now.
            $state = Read-AwiwPreparationState $view.StatePath $view.Session
            if (-not $state -or $state.sequence -le $view.Sequence) {
                $view.Status = 'failed'
                Show-AwiwFirstRunStop 'Preparation status is unavailable. Your files are preserved. Check the logs, then try again.' 'Check again'
                return
            }
        } else { return }
    }
    $view.StateWritten = $written
    if ($state.sequence -le $view.Sequence) { return }
    $view.Sequence = $state.sequence; $view.LastState = $state; $view.Status = $state.status
    if ($state.mode -and $state.mode -ne $view.Mode) { Set-AwiwFirstRunWindowMode $state.mode }
    if ($state.status -eq 'ready') { Show-AwiwFirstRunReady $state; return }
    if ($view.Ribbon) {
        $step = [string]@($state.rows | Where-Object { $_.state -eq 'running' } | ForEach-Object { $_.id })[-1]
        # The Visual C++ step may need the person's own answer: nothing plays in front of that.
        if ($step -eq 'visual-cpp') { $step = '' }
        $view.Ribbon.Step($step, $step -eq 'dependencies'); $view.Ribbon.Go((Get-AwiwFirstRunShare $state.rows $view.Mode))
    }
    if ($state.status -eq 'failed') {
        $row = @($state.rows | Where-Object { $_.state -eq 'failed' -and $_.detail }) | Select-Object -Last 1
        $message = Get-AwiwFirstRunWindowText ([string]$state.message)
        if ($row) { $message = [string]$row.title + ' · ' + [string]$row.detail + "`n" + $message }
        Show-AwiwFirstRunStop $message $(if ($state.retryAllowed) { $view.Copy.retry } else { 'Check again' })
        return
    }
    if ($view.Stop.Visibility -eq 'Visible') { Hide-AwiwFirstRunStop }
    $words = Get-AwiwFirstRunWords $state $view.Mode $view.Copy
    foreach ($name in @('Title', 'Detail')) { $words[$name] = Get-AwiwFirstRunWindowText $words[$name] }
    Set-AwiwFirstRunWords $words
}

function Invoke-AwiwFirstRunWindowAction {
    $view = $script:AwiwFirstRunView
    if (-not $view.Action.IsEnabled) { return }
    $view.Action.IsEnabled = $false
    try {
        if ($view.Status -eq 'ready') {
            Open-AwiwPreparedBrowser $view.Workspace -Mode $view.Mode
            # The light fills the window, and the window goes with it.
            if ($view.Ribbon) { $view.Front.IsHitTestVisible = $false; $view.Front.BeginAnimation([Windows.UIElement]::OpacityProperty, (New-AwiwFirstRunAnimation 1 0 160)); $view.Ribbon.Flood() }
            else { $view.Window.Close() }
        }
        else { if ($view.Worker) { $view.Worker.Refresh() }; if (-not $view.Worker -or $view.Worker.HasExited) { Start-AwiwFirstRunWindowWorker -Retry:($view.LastState -and $view.LastState.retryAllowed) } else { $view.Action.IsEnabled = $true } }
    } catch {
        if ($view.Stop) { Show-AwiwFirstRunStop $_.Exception.Message ([string]$view.Action.Content) }
        else { $view.ErrorText.Text = Get-AwiwFirstRunWindowText $_.Exception.Message; $view.ErrorText.Visibility = 'Visible' }
        $view.Action.IsEnabled = $true
    }
}

# What the dot says while a step takes long, in the order first-run-companion.cs asks for: the first word, the biggest step,
# any other step, four greetings, gymnastics, the view, waking up, three when it is touched; then its seven moods when it is poked on the i, being poked
# again, being left alone, the second round, giving up, wondering, a friend, and goodbye. It promises nothing it cannot know.
$script:AwiwFirstRunChatter = @(
    'Hehe, this one takes a while', 'This is the big one. Hang on', 'Let me have a look', "I'm right here!", 'Coffee break?', 'You can close this. I keep going', 'What will you make first?',
    'One, two! One, two!', 'Nice view up here', 'I was not asleep', 'Hey, that tickles!', 'Hee hee', 'Whoa!',
    'Hm? Did you call me?', 'Ow, stop poking me', 'Too loud! Stop it!', 'I said STOP!', 'Now I am really angry!', 'AAARGH!!', 'Hmph. Go and press that one', 'You again?', '... gone?',
    'I told you to stop!', 'You never listen!', 'Stop! Stop! STOP!', 'This is my last warning!', 'I said, press THAT one',
    'Haah ... do as you like', '... are you bored?', 'All right, friends then!', 'Come back any time'
)

function New-AwiwFirstRunRibbon([string]$Language, $Letters) {
    # A PC that forbids compiling, or an older Windows without a part of it, gets the still logo: a picture must never stop the setup.
    try {
        if (-not ('Awiw.FirstRun.Ribbon' -as [type])) {
            Add-Type -LiteralPath (Join-Path $PSScriptRoot 'first-run-ribbon.cs'), (Join-Path $PSScriptRoot 'first-run-companion.cs') -ReferencedAssemblies PresentationFramework, PresentationCore, WindowsBase, System.Xaml, System.Core -ErrorAction Stop | Out-Null
        }
        $ribbon = [Awiw.FirstRun.Ribbon]::new()
        $ribbon.Lines = @($script:AwiwFirstRunChatter | ForEach-Object { Get-AwiwFirstRunText $_ $Language }); $ribbon.Letters = $Letters
        return $ribbon
    } catch { return $null }
}

function New-AwiwFirstRunStillLogo([string]$Workspace) {
    try {
        $bitmap = [Windows.Media.Imaging.BitmapImage]::new([Uri](Join-Path $Workspace 'public\brand\awiw-wordmark-light.png'))
        $image = [Windows.Controls.Image]::new(); $image.Source = $bitmap; $image.Width = 624; $image.Margin = '68,92,68,0'; $image.VerticalAlignment = 'Top'
        return $image
    } catch { return $null }
}

function Show-AwiwFirstRunWindow([string]$Workspace, [string]$LauncherPath, [ValidateSet('launching','first-run','recovery','ready')][string]$Mode = 'first-run') {
    Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase | Out-Null
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $key = ([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($Workspace).ToLowerInvariant())))).Replace('-','').Substring(0,32) } finally { $hasher.Dispose() }
    $mutex = [Threading.Mutex]::new($false, ('Local\AWIW.FirstRun.' + $key))
    $owned = $false
    try {
        try { $owned = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owned = $true }
        if (-not $owned) { return } # Existing preparation window owns this workspace.
        [xml]$markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Title="AWIW" Width="760" Height="480" ResizeMode="CanMinimize" WindowStartupLocation="CenterScreen" Background="#0B0B0D" Foreground="#F1EEE8" UseLayoutRounding="True">
  <WindowChrome.WindowChrome><WindowChrome CaptionHeight="0" ResizeBorderThickness="0" GlassFrameThickness="0,0,0,1" UseAeroCaptionButtons="False"/></WindowChrome.WindowChrome>
  <Window.Resources>
    <Style x:Key="Quiet" TargetType="Button"><Setter Property="Cursor" Value="Hand"/><Setter Property="Foreground" Value="#99F1EEE8"/><Setter Property="FontSize" Value="12"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button"><Border Background="Transparent" Padding="{TemplateBinding Padding}"><ContentPresenter/></Border></ControlTemplate></Setter.Value></Setter>
      <Style.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter Property="Foreground" Value="#FF9D5C"/></Trigger><Trigger Property="IsKeyboardFocused" Value="True"><Setter Property="Foreground" Value="#FF9D5C"/></Trigger></Style.Triggers></Style>
    <Style x:Key="Frame" TargetType="Button"><Setter Property="Width" Value="38"/><Setter Property="Height" Value="30"/><Setter Property="Focusable" Value="False"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button"><Border x:Name="Back" CornerRadius="6" Background="Transparent"><Path Data="{Binding Tag, RelativeSource={RelativeSource TemplatedParent}}" Stroke="#8CF1EEE8" StrokeThickness="1" HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
        <ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="Back" Property="Background" Value="#17FFFFFF"/></Trigger></ControlTemplate.Triggers></ControlTemplate></Setter.Value></Setter></Style>
    <Style x:Key="Main" TargetType="Button"><Setter Property="Cursor" Value="Hand"/><Setter Property="Foreground" Value="#0E0E10"/><Setter Property="FontSize" Value="16"/><Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button"><Border CornerRadius="24" Background="#F8F7F3" Height="48"><Grid><Canvas><Ellipse x:Name="Spot" Width="0" Height="0" Fill="#FF9D5C"/></Canvas><ContentPresenter Margin="26,0" HorizontalAlignment="Center" VerticalAlignment="Center"/></Grid></Border></ControlTemplate></Setter.Value></Setter></Style>
  </Window.Resources>
  <Grid x:Name="Scene">
    <Grid x:Name="Front">
      <Grid x:Name="Words" Margin="44,0,44,72" Height="86" VerticalAlignment="Bottom" IsHitTestVisible="False"/>
      <StackPanel x:Name="Stop" Visibility="Collapsed" Margin="78,122,44,0" VerticalAlignment="Top">
        <TextBlock x:Name="StopTitle" FontSize="22" FontWeight="SemiBold"/>
        <TextBox x:Name="ErrorText" Visibility="Collapsed" IsReadOnly="True" TextWrapping="Wrap" Background="Transparent" BorderThickness="0" Padding="0" Margin="-2,8,0,0" MaxHeight="192" Foreground="#B8F1EEE8" SelectionBrush="#FF9D5C" CaretBrush="Transparent" FontSize="13" VerticalScrollBarVisibility="Hidden"/>
      </StackPanel>
      <Button x:Name="ActionButton" Style="{StaticResource Main}" Visibility="Collapsed" HorizontalAlignment="Right" VerticalAlignment="Bottom" Margin="0,0,44,72"/>
      <TextBlock x:Name="ClosingNote" FontSize="12" Foreground="#6BF1EEE8" HorizontalAlignment="Left" VerticalAlignment="Bottom" Margin="44,0,0,32" IsHitTestVisible="False"/>
      <Button x:Name="LogsButton" Style="{StaticResource Quiet}" Padding="0,6" HorizontalAlignment="Right" VerticalAlignment="Bottom" Margin="0,0,44,26"/>
      <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" VerticalAlignment="Top" Margin="6"><Button x:Name="MinimizeButton" Style="{StaticResource Frame}" Tag="M0,5.5 H11"/><Button x:Name="CloseButton" Style="{StaticResource Frame}" Tag="M0,0 L10,10 M10,0 L0,10"/></StackPanel>
    </Grid>
  </Grid>
</Window>
'@
        $reader = [Xml.XmlNodeReader]::new($markup)
        try { $window = [Windows.Markup.XamlReader]::Load($reader) } finally { $reader.Close() }
        $script:AwiwFirstRunView = @{ Workspace=$Workspace; Launcher=$LauncherPath; Window=$window; Front=$window.FindName('Front'); Words=$window.FindName('Words'); Stop=$window.FindName('Stop'); StopTitle=$window.FindName('StopTitle'); ErrorText=$window.FindName('ErrorText'); Action=$window.FindName('ActionButton'); Note=$window.FindName('ClosingNote'); Logs=$window.FindName('LogsButton'); Language=(Get-AwiwFirstRunLanguage); Line=$null; Mode=$Mode; Status=''; Sequence=-1; Worker=$null; StatePath=''; StateWritten=$null; LastState=$null; Rendered=$false }
        $view = $script:AwiwFirstRunView
        $body = if ($view.Language -eq 'ko') { 'Malgun Gothic' } else { 'Segoe UI' }
        $window.FontFamily = [Windows.Media.FontFamily]::new($body)
        $view.TitleFont = try { [Windows.Media.FontFamily]::new([Uri]((Join-Path $Workspace 'resources\fonts\mv-subtitles\faces') + '\'), ('./#Pretendard, ' + $body)) } catch { $window.FontFamily }
        $view.StopTitle.FontFamily = $view.TitleFont; $view.Action.FontFamily = $view.TitleFont
        foreach ($name in @('MinimizeButton', 'CloseButton')) { [Windows.Automation.AutomationProperties]::SetName($window.FindName($name), (Get-AwiwFirstRunWindowText $(if ($name -eq 'CloseButton') { 'Close' } else { 'Minimize' }))) }
        $view.Ribbon = New-AwiwFirstRunRibbon $view.Language $view.TitleFont
        if ($view.Ribbon) { $window.FindName('Scene').Children.Insert(0, $view.Ribbon); $view.Ribbon.Add_Flooded({ $script:AwiwFirstRunView.Window.Close() }) }
        else {
            $still = New-AwiwFirstRunStillLogo $Workspace
            if ($still) { $window.FindName('Scene').Children.Insert(0, $still) }
            $window.Add_MouseLeftButtonDown({ $script:AwiwFirstRunView.Window.DragMove() })
        }
        Set-AwiwFirstRunWindowMode $Mode
        $window.Add_SourceInitialized({ if ($script:AwiwFirstRunView.Ribbon) { [Awiw.FirstRun.Ribbon]::Darken($script:AwiwFirstRunView.Window) } })
        $timer = [Windows.Threading.DispatcherTimer]::new(); $timer.Interval = [TimeSpan]::FromMilliseconds(220); $view.Timer = $timer
        $timer.Add_Tick({ try { Update-AwiwFirstRunWindow } catch { Show-AwiwFirstRunStop 'Unable to refresh setup status. Please check the setup logs.' 'Check again' } })
        $window.Add_ContentRendered({
            $view = $script:AwiwFirstRunView
            if ($view.Rendered) { return }
            $view.Rendered = $true
            if ($view.Mode -eq 'ready') { Show-AwiwFirstRunReady $null; return }
            try { Start-AwiwFirstRunWindowWorker }
            catch { $view.Status = 'failed'; Show-AwiwFirstRunStop 'Preparation status is unavailable. Your files are preserved. Check the logs, then try again.' 'Check again' }
            $view.Timer.Start()
        })
        # The light spreads from where the pointer came in, and goes back to where it left.
        $view.Action.Add_SizeChanged({ $this.Clip = [Windows.Media.RectangleGeometry]::new([Windows.Rect]::new(0, 0, $this.ActualWidth, 48), 24, 24) })
        $view.Action.Add_MouseEnter({ Set-AwiwFirstRunSpot $this 0 1 }); $view.Action.Add_MouseLeave({ Set-AwiwFirstRunSpot $this 1 0 })
        $view.Action.Add_Click({ Invoke-AwiwFirstRunWindowAction })
        $window.FindName('MinimizeButton').Add_Click({ $script:AwiwFirstRunView.Window.WindowState = 'Minimized' })
        $window.FindName('CloseButton').Add_Click({ $script:AwiwFirstRunView.Window.Close() })
        $view.Logs.Add_Click({ try { $folder=Join-Path (Get-AwiwPreparationDataRoot $script:AwiwFirstRunView.Workspace) 'runtime'; if([IO.Directory]::Exists($folder)){ $null=Start-Process -FilePath 'explorer.exe' -ArgumentList ('"'+$folder+'"') -PassThru } } catch { } })
        $window.Add_Closed({ $view=$script:AwiwFirstRunView; $view.Timer.Stop(); if($view.StatePath){try{Assert-AwiwPreparationPath ($view.StatePath+'.closed');[IO.File]::WriteAllText($view.StatePath+'.closed','closed')}catch{}} })
        $null = $window.ShowDialog()
    } finally { if ($owned) { $mutex.ReleaseMutex() }; $mutex.Dispose() }
}
