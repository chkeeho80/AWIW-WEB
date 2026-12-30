# Windows inbox WPF only. The installation worker is the ordinary launcher in
# another process, so downloads and OS installation never block this UI thread.
function Get-AwiwFirstRunThemeMode {
    try {
        $setting = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -Name 'AppsUseLightTheme' -ErrorAction Stop
        $value = $setting.AppsUseLightTheme
        if (($value -is [int] -or $value -is [long]) -and $value -eq 0) { return 'Dark' }
    } catch { }
    return 'Light'
}

function Get-AwiwFirstRunWindowText([string]$Text) {
    return Get-AwiwFirstRunText $Text $script:AwiwFirstRunView.Language
}

function Set-AwiwFirstRunTheme([ValidateSet('Light','Dark')][string]$Mode) {
    $view = $script:AwiwFirstRunView
    if ($view.ThemeMode -eq $Mode) { return }
    $palette = if ($Mode -eq 'Dark') {
        @{ Background='#19171F'; Foreground='#F2EFF7'; Ink='#EEE9F4'; Muted='#B1A7BC'; Faint='#A298AD'; Purple='#B18AF2'; Brand='#BE99F4'; Action='#8550CA'; ActionText='#FFFFFF'; Track='#342C40'; Badge='#30243F'; Green='#6DCE9C'; Red='#F18BA2' }
    } else {
        @{ Background='#FCFBFE'; Foreground='#24202E'; Ink='#292232'; Muted='#81788C'; Faint='#9A90A4'; Purple='#7544C7'; Brand='#6638B6'; Action='#7040BD'; ActionText='#FFFFFF'; Track='#EEEAF7'; Badge='#F0EAFB'; Green='#31916C'; Red='#AE3C52' }
    }
    $converter = [Windows.Media.BrushConverter]::new()
    foreach ($name in $palette.Keys) { $view.Window.Resources['Theme' + $name] = $converter.ConvertFromString($palette[$name]) }
    Set-AwiwFirstRunBrandLogo $Mode
    $view.ThemeMode = $Mode
    Set-AwiwFirstRunTitleBarTheme
}

function Set-AwiwFirstRunBrandLogo([ValidateSet('Light','Dark')][string]$Mode) {
    $view = $script:AwiwFirstRunView
    try {
        if (-not $view.BrandImages.ContainsKey($Mode)) {
            $name = if ($Mode -eq 'Dark') { 'awiw-wordmark-light.png' } else { 'awiw-wordmark.png' }
            $stream = [IO.File]::OpenRead((Join-Path $view.BrandRoot $name))
            try {
                $bitmap = [Windows.Media.Imaging.BitmapImage]::new()
                $bitmap.BeginInit(); $bitmap.CacheOption = 'OnLoad'; $bitmap.StreamSource = $stream; $bitmap.EndInit()
                $bitmap.Freeze()
                $view.BrandImages[$Mode] = $bitmap
            } finally { $stream.Dispose() }
        }
        $view.BrandLogo.Source = $view.BrandImages[$Mode]
        $view.BrandLogo.Visibility = 'Visible'; $view.BrandFallback.Visibility = 'Collapsed'
    } catch {
        # Branding must not block setup if an optional image is missing/damaged.
        $view.BrandLogo.Source = $null; $view.BrandLogo.Visibility = 'Collapsed'; $view.BrandFallback.Visibility = 'Visible'
    }
}

function Set-AwiwFirstRunTitleBarTheme {
    # Older Windows versions may retain their native caption. Cosmetic failure
    # must never affect installation, readiness or the worker's lifecycle.
    try {
        $view = $script:AwiwFirstRunView
        $handle = [Windows.Interop.WindowInteropHelper]::new($view.Window).Handle
        if ($handle -ne [IntPtr]::Zero) { [Awiw.FirstRun.WindowTheme]::Apply($handle, ($view.ThemeMode -eq 'Dark')) }
    } catch { }
}

function Update-AwiwFirstRunTheme {
    $view = $script:AwiwFirstRunView
    $now = [Diagnostics.Stopwatch]::GetTimestamp()
    if (($now - $view.ThemeCheckedAt) -lt [Diagnostics.Stopwatch]::Frequency) { return }
    $view.ThemeCheckedAt = $now
    Set-AwiwFirstRunTheme (Get-AwiwFirstRunThemeMode)
}

function Start-AwiwFirstRunWindowWorker([switch]$Retry) {
    $view = $script:AwiwFirstRunView
    if ($view.Mode -eq 'ready') { throw 'A ready launch window does not run installation or recovery.' }
    $view.Session = [Guid]::NewGuid().ToString('N')
    $view.StatePath = Get-AwiwPreparationSessionPath $view.Workspace $view.Session
    $view.Sequence = -1; $view.Status = 'preparing'; $view.LastState = $null
    $view.Action.IsEnabled = $false
    $view.ErrorText.Visibility = 'Collapsed'; $view.Action.Visibility = 'Collapsed'; $view.Complete.Visibility = 'Collapsed'; $view.Content.Visibility = 'Visible'
    $view.Heading.Text = Get-AwiwFirstRunWindowText $view.Copy.heading
    $view.Subtitle.Text = Get-AwiwFirstRunWindowText $view.Copy.subtitle
    $view.Rows.Clear(); $view.RowPanel.Children.Clear()
    if ($view.Mode -eq 'launching') {
        $view.Window.FindName('InitialHint').Text = Get-AwiwFirstRunWindowText 'Starting AWIW'
        $null = $view.RowPanel.Children.Add($view.Window.FindName('InitialRow'))
    }
    $workerArguments = '-NoLogo -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + (Quote-Argument $view.Launcher) + ' -PreparationWorker -PreparationSession ' + $view.Session + ' -PreparationLanguage ' + $view.Language + ' -PreparationMode ' + $view.Mode
    if ($Retry) { $workerArguments += ' -RetryPreparation' }
    $view.Worker = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $workerArguments -WorkingDirectory $view.Workspace -WindowStyle Hidden -PassThru
    $null = $view.Worker.Handle
}

function Set-AwiwFirstRunWindowMode([ValidateSet('launching','first-run','recovery','ready')][string]$Mode) {
    $view = $script:AwiwFirstRunView
    if ($view.Mode -eq 'launching' -and $Mode -in @('first-run','recovery')) { $view.RowPanel.Children.Clear() }
    $view.Mode = $Mode; $view.Copy = Get-AwiwPreparationWindowCopy $Mode
    $view.Window.Title = Get-AwiwFirstRunWindowText $view.Copy.title
    foreach ($entry in @{ FirstRunLabel='label'; Heading='heading'; Subtitle='subtitle'; CompleteTitle='complete'; ClosingNote='closing' }.GetEnumerator()) {
        $view.Window.FindName($entry.Key).Text = Get-AwiwFirstRunWindowText $view.Copy.($entry.Value)
    }
    $view.Window.FindName('LogsButton').Content = Get-AwiwFirstRunWindowText $view.Copy.logs
    $view.Window.FindName('LogsButton').Visibility = $(if ($Mode -eq 'ready') { 'Collapsed' } else { 'Visible' })
    $view.Window.Height = $(if ($Mode -eq 'ready') { 270 } elseif ($Mode -eq 'launching') { 320 } else { 540 })
    $view.Window.Content.RowDefinitions[1].Height = $(if ($Mode -eq 'ready') { [Windows.GridLength]::new(0) } elseif ($Mode -eq 'launching') { [Windows.GridLength]::new(64) } else { [Windows.GridLength]::new(1, [Windows.GridUnitType]::Star) })
    $view.Content.Visibility = $(if ($Mode -eq 'ready') { 'Collapsed' } else { 'Visible' })
    $view.Complete.Visibility = 'Collapsed'
    $view.Action.Content = Get-AwiwFirstRunWindowText 'Open AWIW'
    $view.Action.Visibility = $(if ($Mode -eq 'ready') { 'Visible' } else { 'Collapsed' })
    $view.Action.IsEnabled = $Mode -eq 'ready'
}

# Presentation only: follow the growing list without a scrollbar, fading old
# rows at the top. Installation progress still comes only from worker state.
function Move-AwiwFirstRunViewport {
    $view = $script:AwiwFirstRunView
    if ($view.Content.Visibility -ne 'Visible') { return }
    $target = $view.Scroll.ScrollableHeight
    $offset = $view.Scroll.VerticalOffset
    $delta = $target - $offset
    if ([Math]::Abs($delta) -gt 0.3) { $view.Scroll.ScrollToVerticalOffset($offset + $delta * 0.22) }
    elseif ($delta -ne 0) { $view.Scroll.ScrollToVerticalOffset($target) }
    $view.Scroll.OpacityMask = if ($view.Scroll.VerticalOffset -gt 0.5) { $view.TopFade } else { $null }
}

function Update-AwiwFirstRunWindow {
    $view = $script:AwiwFirstRunView
    if (-not $view.Worker) { return }
    $state = Read-AwiwPreparationState $view.StatePath $view.Session
    if (-not $state) {
        $view.Worker.Refresh()
        if ($view.Worker.HasExited) { $view.ErrorText.Text = Get-AwiwFirstRunWindowText 'Preparation status is unavailable. Your files are preserved. Check the logs, then try again.'; $view.ErrorText.Visibility = 'Visible'; $view.Action.Content = Get-AwiwFirstRunWindowText 'Check again'; $view.Action.Visibility = 'Visible'; $view.Action.IsEnabled = $true; $view.Status = 'failed' }
        return
    }
    if ($state.sequence -le $view.Sequence) { return }
    $view.Sequence = $state.sequence; $view.LastState = $state; $view.Status = $state.status
    if ($state.mode -and $state.mode -ne $view.Mode) { Set-AwiwFirstRunWindowMode $state.mode }
    if ($state.status -ne 'failed') { $view.ErrorText.Text = ''; $view.ErrorText.Visibility = 'Collapsed' }
    if ($state.status -eq 'preparing') {
        $view.Action.Visibility = 'Collapsed'
        $view.Heading.Text = Get-AwiwFirstRunWindowText $view.Copy.heading
        $view.Subtitle.Text = Get-AwiwFirstRunWindowText $view.Copy.subtitle
    }
    if ($view.Mode -eq 'launching') {
        # Real worker phases, without an installation checklist for normal use.
        $running = @($state.rows | Where-Object { $_.state -eq 'running' }) | Select-Object -Last 1
        if ($running) { $view.Window.FindName('InitialHint').Text = [string]$running.title }
    }
    $displayRows = @()
    if ($view.Mode -notin @('launching','ready')) { $displayRows = @($state.rows) }
    foreach ($item in $displayRows) {
        if (-not $view.Rows.ContainsKey([string]$item.id)) {
            $row = [Windows.Controls.StackPanel]::new(); $row.Margin = '0,0,0,10'
            $line = [Windows.Controls.DockPanel]::new(); $line.MinHeight = 22
            $icon = [Windows.Controls.TextBlock]::new(); $icon.Width = 25; $icon.FontSize = 15; $icon.FontFamily = [Windows.Media.FontFamily]::new('Segoe UI'); $icon.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty, 'ThemePurple'); $icon.Text = '●'
            [Windows.Controls.DockPanel]::SetDock($icon, 'Left'); $null = $line.Children.Add($icon)
            $title = [Windows.Controls.TextBlock]::new(); $title.FontSize = 13; $title.FontWeight = 'SemiBold'; $title.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty, 'ThemeInk'); $title.Text = Get-AwiwFirstRunWindowText ([string]$item.title); $title.TextWrapping = 'Wrap'
            $null = $line.Children.Add($title); $null = $row.Children.Add($line)
            $activity = [Windows.Controls.StackPanel]::new(); $activity.ClipToBounds = $true
            $detail = [Windows.Controls.TextBlock]::new(); $detail.Margin = '25,2,0,0'; $detail.FontSize = 11; $detail.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty, 'ThemeMuted'); $detail.TextWrapping = 'Wrap'
            $null = $activity.Children.Add($detail)
            $barHost = [Windows.Controls.Border]::new(); $barHost.Padding = '25,8,0,6'; $barHost.Height = 19
            $bar = [Windows.Controls.ProgressBar]::new(); $bar.Height = 5; $bar.Minimum = 0; $bar.Maximum = 100; $bar.SetResourceReference([Windows.Controls.ProgressBar]::ForegroundProperty, 'ThemePurple'); $bar.SetResourceReference([Windows.Controls.ProgressBar]::BackgroundProperty, 'ThemeTrack'); $bar.BorderThickness = 0; $bar.IsIndeterminate = $true
            $barHost.Child = $bar; $null = $activity.Children.Add($barHost); $null = $row.Children.Add($activity)
            $null = $view.RowPanel.Children.Add($row)
            $view.Rows[[string]$item.id] = @{ Panel=$row; Icon=$icon; Title=$title; Detail=$detail; Activity=$activity; Host=$barHost; Bar=$bar; State='' }
            $fade = [Windows.Media.Animation.DoubleAnimation]::new(0, 1, [TimeSpan]::FromMilliseconds(240)); $row.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
        }
        $controls = $view.Rows[[string]$item.id]
        $controls.Detail.Text = if ($item.state -eq 'complete') { '' } else { Get-AwiwFirstRunWindowText ([string]$item.detail) }
        if ($item.state -eq 'running') {
            $controls.Bar.IsIndeterminate = $item.mode -ne 'determinate'
            if ($item.mode -eq 'determinate' -and $item.totalBytes -gt 0 -and $item.receivedBytes -ge 0 -and $item.receivedBytes -le $item.totalBytes) {
                $percent = 100.0 * [double]$item.receivedBytes / [double]$item.totalBytes
                $controls.Bar.Value = $percent
                $controls.Detail.Text = (Get-AwiwFirstRunWindowText ([string]$item.detail)) + ('  {0:N1} / {1:N1} MB' -f ($item.receivedBytes / 1000000.0), ($item.totalBytes / 1000000.0))
            }
        }
        if ($controls.State -ne $item.state) {
            $controls.State = [string]$item.state
            if ($item.state -eq 'running') {
                $controls.Icon.Text = '●'; $controls.Icon.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty, 'ThemePurple')
                $controls.Activity.BeginAnimation([Windows.FrameworkElement]::HeightProperty, $null); $controls.Activity.Height = [double]::NaN
                $controls.Activity.BeginAnimation([Windows.UIElement]::OpacityProperty, $null); $controls.Activity.Opacity = 1
                $controls.Host.Visibility = 'Visible'
            }
            else {
                $controls.Bar.IsIndeterminate = $false
                $controls.Icon.Text = if ($item.state -eq 'complete') { '✓' } elseif ($item.state -eq 'warning') { '·' } else { '!' }
                $colorKey = if ($item.state -eq 'complete') { 'ThemeGreen' } elseif ($item.state -eq 'warning') { 'ThemeMuted' } else { 'ThemeRed' }
                $controls.Icon.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty, $colorKey)
                # Collapse the complete detail + gauge, including their spacing.
                # Warnings and errors retain their explanation; never fake 100%.
                if ($item.state -eq 'complete') {
                    $controls.Activity.Measure([Windows.Size]::new([double]::PositiveInfinity, [double]::PositiveInfinity))
                    $height = [Math]::Max($controls.Activity.ActualHeight, $controls.Activity.DesiredSize.Height)
                    $collapse = [Windows.Media.Animation.DoubleAnimation]::new($height, 0, [TimeSpan]::FromMilliseconds(260))
                    $collapse.EasingFunction = [Windows.Media.Animation.CubicEase]::new(); $collapse.EasingFunction.EasingMode = 'EaseInOut'
                    $controls.Activity.BeginAnimation([Windows.FrameworkElement]::HeightProperty, $collapse)
                    $fade = [Windows.Media.Animation.DoubleAnimation]::new(0, [TimeSpan]::FromMilliseconds(180))
                    $controls.Activity.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
                } else {
                    $controls.Activity.BeginAnimation([Windows.FrameworkElement]::HeightProperty, $null); $controls.Activity.Height = [double]::NaN
                    $controls.Activity.BeginAnimation([Windows.UIElement]::OpacityProperty, $null); $controls.Activity.Opacity = 1
                    $controls.Host.Visibility = 'Collapsed'
                }
            }
        }
    }
    if ($state.status -eq 'ready') {
        $view.Content.Visibility = 'Collapsed'; $view.Complete.Visibility = $(if ($view.Mode -eq 'ready') { 'Collapsed' } else { 'Visible' }); $view.Heading.Text = Get-AwiwFirstRunWindowText 'Your workspace is ready'; $view.Subtitle.Text = Get-AwiwFirstRunWindowText $(if ($view.Mode -eq 'ready') { "Open AWIW when you're ready." } else { 'Everything is in place. Make something yours.' })
        $view.Action.Content = Get-AwiwFirstRunWindowText 'Open AWIW'; $view.Action.Visibility = 'Visible'; $view.Action.IsEnabled = $true
        $fade = [Windows.Media.Animation.DoubleAnimation]::new(0, 1, [TimeSpan]::FromMilliseconds(320)); $view.Complete.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
    } elseif ($state.status -eq 'failed') {
        $view.ErrorText.Text = Get-AwiwFirstRunWindowText ([string]$state.message); $view.ErrorText.Visibility = 'Visible'
        $view.Action.Content = Get-AwiwFirstRunWindowText $(if ($state.retryAllowed) { $view.Copy.retry } else { 'Check again' })
        $view.Action.Visibility = 'Visible'; $view.Action.IsEnabled = $true
        $view.Subtitle.Text = Get-AwiwFirstRunWindowText $view.Copy.paused
        if ($view.Mode -eq 'launching') { $view.Window.Height = 420 }
    }
}

function Invoke-AwiwFirstRunWindowAction {
    $view = $script:AwiwFirstRunView
    if (-not $view.Action.IsEnabled) { return }
    $view.Action.IsEnabled = $false
    try {
        if ($view.Status -eq 'ready') { Open-AwiwPreparedBrowser $view.Workspace -Mode $view.Mode; $view.Window.Close() }
        else { if ($view.Worker) { $view.Worker.Refresh() }; if (-not $view.Worker -or $view.Worker.HasExited) { Start-AwiwFirstRunWindowWorker -Retry:($view.LastState -and $view.LastState.retryAllowed) } else { $view.Action.IsEnabled = $true } }
    } catch { $view.ErrorText.Text=Get-AwiwFirstRunWindowText $_.Exception.Message; $view.ErrorText.Visibility='Visible'; $view.Action.IsEnabled=$true; if ($view.Mode -eq 'ready') { $view.Window.Height=360 } }
}

function Show-AwiwFirstRunWindow([string]$Workspace, [string]$LauncherPath, [ValidateSet('launching','first-run','recovery','ready')][string]$Mode = 'first-run') {
    Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase | Out-Null
    if (-not ('Awiw.FirstRun.WindowTheme' -as [type])) {
        try {
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Awiw.FirstRun {
    public static class WindowTheme {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
        public static void Apply(IntPtr window, bool dark) {
            int value = dark ? 1 : 0;
            DwmSetWindowAttribute(window, 20, ref value, sizeof(int));
        }
    }
}
'@ -ErrorAction Stop | Out-Null
        } catch { } # The native caption is optional; the client theme still works.
    }
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $key = ([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($Workspace).ToLowerInvariant())))).Replace('-','').Substring(0,32) } finally { $hasher.Dispose() }
    $mutex = [Threading.Mutex]::new($false, ('Local\AWIW.FirstRun.' + $key))
    $owned = $false
    try {
        try { $owned = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owned = $true }
        if (-not $owned) { return } # Existing preparation window owns this workspace.
        [xml]$markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Title="AWIW Setup" Width="450" Height="540" ResizeMode="NoResize" WindowStartupLocation="CenterScreen" Background="{DynamicResource ThemeBackground}" FontFamily="Segoe UI" Foreground="{DynamicResource ThemeForeground}" UseLayoutRounding="True">
  <Window.Resources>
    <LinearGradientBrush x:Key="ListTopFade" MappingMode="Absolute" StartPoint="0,0" EndPoint="0,28"><GradientStop Color="Transparent" Offset="0"/><GradientStop Color="White" Offset="1"/></LinearGradientBrush>
    <Style TargetType="Button"><Setter Property="Cursor" Value="Hand"/><Setter Property="FontSize" Value="14"/><Setter Property="Padding" Value="20,12"/><Setter Property="BorderThickness" Value="0"/><Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button"><Border x:Name="ButtonBorder" Background="{TemplateBinding Background}" CornerRadius="10" Padding="{TemplateBinding Padding}"><ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border><ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="ButtonBorder" Property="Opacity" Value="0.88"/></Trigger><Trigger Property="IsEnabled" Value="False"><Setter TargetName="ButtonBorder" Property="Opacity" Value="0.55"/></Trigger></ControlTemplate.Triggers></ControlTemplate></Setter.Value></Setter></Style>
  </Window.Resources>
  <Grid Margin="26,20,26,18">
    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
    <StackPanel Grid.Row="0" Margin="0,0,0,24"><StackPanel Orientation="Horizontal"><Grid Width="82" Height="28"><Image x:Name="BrandLogo" Width="82" Height="22" Stretch="Uniform" VerticalAlignment="Center" RenderOptions.BitmapScalingMode="HighQuality" AutomationProperties.Name="AWIW" Visibility="Collapsed"/><TextBlock x:Name="BrandFallback" Text="AWIW" FontFamily="Segoe UI" FontSize="21" FontWeight="ExtraBold" Foreground="{DynamicResource ThemeBrand}" VerticalAlignment="Center"/></Grid><TextBlock x:Name="FirstRunLabel" Text="FIRST RUN" FontSize="9" FontWeight="SemiBold" Foreground="{DynamicResource ThemeFaint}" VerticalAlignment="Center" Margin="12,3,0,0"/></StackPanel><TextBlock x:Name="Heading" Text="Preparing your workspace" FontSize="16" FontWeight="SemiBold" Margin="0,10,0,4"/><TextBlock x:Name="Subtitle" Text="Initializing…" Foreground="{DynamicResource ThemeMuted}" FontSize="12" TextWrapping="Wrap"/></StackPanel>
    <Grid Grid.Row="1">
      <Grid x:Name="InstallContent"><ScrollViewer x:Name="RowsScroll" VerticalScrollBarVisibility="Hidden" HorizontalScrollBarVisibility="Disabled" CanContentScroll="False" Focusable="False" ClipToBounds="True"><StackPanel x:Name="RowsPanel"><StackPanel x:Name="InitialRow"><TextBlock x:Name="InitialHint" Text="Checking what AWIW needs…" FontSize="12" Foreground="{DynamicResource ThemeMuted}"/><ProgressBar IsIndeterminate="True" Height="5" Margin="0,12,0,16" Foreground="{DynamicResource ThemePurple}" BorderThickness="0" Background="{DynamicResource ThemeTrack}"/></StackPanel></StackPanel></ScrollViewer></Grid>
      <StackPanel x:Name="CompletePanel" Visibility="Collapsed" VerticalAlignment="Center" HorizontalAlignment="Center" Margin="0,0,0,12"><Border Width="60" Height="60" CornerRadius="30" Background="{DynamicResource ThemeBadge}" Margin="0,0,0,18"><TextBlock Text="✓" FontFamily="Segoe UI" Foreground="{DynamicResource ThemePurple}" FontSize="30" VerticalAlignment="Center" HorizontalAlignment="Center"/></Border><TextBlock x:Name="CompleteTitle" Text="Setup complete" FontSize="22" FontWeight="SemiBold" HorizontalAlignment="Center"/><TextBlock x:Name="CompleteIntro" Text="Bring your assets. Find your next idea.&#10;Your workspace is ready when you are." FontSize="12" LineHeight="21" TextAlignment="Center" Foreground="{DynamicResource ThemeMuted}" Margin="0,10,0,0"/><TextBlock x:Name="CompleteNote" Text="Generation models can be added when you need them." FontSize="10" Foreground="{DynamicResource ThemeFaint}" Margin="0,22,0,0" TextAlignment="Center"/></StackPanel>
    </Grid>
    <TextBlock Grid.Row="2" x:Name="ErrorText" Visibility="Collapsed" Foreground="{DynamicResource ThemeRed}" FontSize="12" TextWrapping="Wrap" MaxHeight="210" Margin="0,13,0,0"/>
    <StackPanel Grid.Row="3" Margin="0,16,0,0"><Button x:Name="ActionButton" Visibility="Collapsed" Content="Open AWIW" Background="{DynamicResource ThemeAction}" Foreground="{DynamicResource ThemeActionText}" FontWeight="SemiBold" Margin="0,0,0,12"/><DockPanel><Button x:Name="LogsButton" Content="Setup logs" Padding="0,3" Background="Transparent" Foreground="{DynamicResource ThemeMuted}" FontSize="10" DockPanel.Dock="Right"/><TextBlock x:Name="ClosingNote" Text="Setup continues if you close this window.&#10;Run AWIW again to check its progress." FontSize="10" Foreground="{DynamicResource ThemeFaint}" LineHeight="15"/></DockPanel></StackPanel>
  </Grid>
</Window>
'@
        $reader = [Xml.XmlNodeReader]::new($markup)
        try { $window = [Windows.Markup.XamlReader]::Load($reader) } finally { $reader.Close() }
        $copy = Get-AwiwPreparationWindowCopy $Mode
        $script:AwiwFirstRunView = @{ Workspace=$Workspace; Launcher=$LauncherPath; Window=$window; RowPanel=$window.FindName('RowsPanel'); Scroll=$window.FindName('RowsScroll'); TopFade=$window.FindResource('ListTopFade'); Rows=@{}; Heading=$window.FindName('Heading'); Subtitle=$window.FindName('Subtitle'); ErrorText=$window.FindName('ErrorText'); Action=$window.FindName('ActionButton'); Content=$window.FindName('InstallContent'); Complete=$window.FindName('CompletePanel'); BrandRoot=(Join-Path $Workspace 'public\brand'); BrandLogo=$window.FindName('BrandLogo'); BrandFallback=$window.FindName('BrandFallback'); BrandImages=@{}; Language=(Get-AwiwFirstRunLanguage); Copy=$copy; Mode=$Mode; ThemeMode=''; ThemeCheckedAt=0; Status='preparing'; Worker=$null; Session=$null; StatePath=$null }
        $window.Title = $copy.title
        foreach ($entry in @{ FirstRunLabel='label'; Heading='heading'; Subtitle='subtitle'; CompleteTitle='complete'; ClosingNote='closing' }.GetEnumerator()) { $window.FindName($entry.Key).Text = $copy.($entry.Value) }
        $window.FindName('LogsButton').Content = $copy.logs
        $window.FontFamily = [Windows.Media.FontFamily]::new($(if ($script:AwiwFirstRunView.Language -eq 'ko') { 'Malgun Gothic' } else { 'Segoe UI' }))
        $window.Title = Get-AwiwFirstRunWindowText $window.Title
        foreach ($name in @('FirstRunLabel','Heading','Subtitle','InitialHint','CompleteTitle','CompleteIntro','CompleteNote','ClosingNote')) {
            $control = $window.FindName($name); $control.Text = Get-AwiwFirstRunWindowText $control.Text
        }
        foreach ($name in @('ActionButton','LogsButton')) {
            $control = $window.FindName($name); $control.Content = Get-AwiwFirstRunWindowText ([string]$control.Content)
        }
        Set-AwiwFirstRunWindowMode $Mode
        if ($Mode -eq 'ready') { $script:AwiwFirstRunView.Status = 'ready' }
        Update-AwiwFirstRunTheme
        $window.Add_SourceInitialized({ Set-AwiwFirstRunTitleBarTheme })
        $timer = [Windows.Threading.DispatcherTimer]::new(); $timer.Interval = [TimeSpan]::FromMilliseconds(220); $script:AwiwFirstRunView.Timer = $timer
        $timer.Add_Tick({ try { Update-AwiwFirstRunTheme } catch { }; try { Update-AwiwFirstRunWindow } catch { $script:AwiwFirstRunView.ErrorText.Text=Get-AwiwFirstRunWindowText 'Unable to refresh setup status. Please check the setup logs.'; $script:AwiwFirstRunView.ErrorText.Visibility='Visible' } })
        $scrollTimer = [Windows.Threading.DispatcherTimer]::new(); $scrollTimer.Interval = [TimeSpan]::FromMilliseconds(20); $script:AwiwFirstRunView.ScrollTimer = $scrollTimer
        $scrollTimer.Add_Tick({ Move-AwiwFirstRunViewport })
        $window.Add_ContentRendered({
            $view = $script:AwiwFirstRunView
            if ($view.Rendered) { return }
            $view.Rendered = $true
            $view.Timer.Start(); $view.ScrollTimer.Start()
            if ($view.Mode -ne 'ready') {
                try { Start-AwiwFirstRunWindowWorker }
                catch { $view.Status='failed'; $view.ErrorText.Text=Get-AwiwFirstRunWindowText 'Preparation status is unavailable. Your files are preserved. Check the logs, then try again.'; $view.ErrorText.Visibility='Visible'; $view.Action.Content=Get-AwiwFirstRunWindowText 'Check again'; $view.Action.Visibility='Visible'; $view.Action.IsEnabled=$true }
            }
        })
        $script:AwiwFirstRunView.Action.Add_Click({ Invoke-AwiwFirstRunWindowAction })
        $window.FindName('LogsButton').Add_Click({ try { $folder=Join-Path (Get-AwiwPreparationDataRoot $script:AwiwFirstRunView.Workspace) 'runtime'; if([IO.Directory]::Exists($folder)){ $null=Start-Process -FilePath 'explorer.exe' -ArgumentList ('"'+$folder+'"') -PassThru } } catch { } })
        $window.Add_Closed({ $view=$script:AwiwFirstRunView; $view.Timer.Stop(); $view.ScrollTimer.Stop(); if($view.StatePath){try{Assert-AwiwPreparationPath ($view.StatePath+'.closed');[IO.File]::WriteAllText($view.StatePath+'.closed','closed')}catch{}} })
        $null = $window.ShowDialog()
    } finally { if ($owned) { $mutex.ReleaseMutex() }; $mutex.Dispose() }
}
