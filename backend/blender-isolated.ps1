param([Parameter(Mandatory)][ValidatePattern('^AWIW\.Blender\.[0-9a-f]{32}$')][string]$Container,
      [string]$Engine,[string]$Work,[switch]$Cleanup)
$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'BlenderAppContainer.cs')
if ($Cleanup) { [void][BlenderAppContainer]::DeleteAppContainerProfile($Container); return }
# The worker is stopped before reading its tree. Copy regular files only, preserving
# relative directories for textures, simulation caches and animation sequences.
function Copy-SceneTree([string]$From,[string]$To) {
    $queue = [Collections.Generic.Queue[string]]::new()
    $queue.Enqueue('')
    $remaining = 4GB
    $count = 0
    while ($queue.Count) {
        $relative = $queue.Dequeue()
        $source = [IO.Path]::Combine($From,$relative)
        $target = [IO.Path]::Combine($To,$relative)
        if ([IO.File]::GetAttributes($source) -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid Blender directory link.' }
        [IO.Directory]::CreateDirectory($target) | Out-Null
        foreach ($item in [IO.Directory]::EnumerateFileSystemEntries($source)) {
            if ((++$count) -gt 20000) { throw 'Too many Blender workspace files.' }
            $name = [IO.Path]::GetFileName($item)
            if ($name -match '[:\\/]' -or $name -match '[. ]$') { throw 'Invalid Blender workspace filename.' }
            $attr = [IO.File]::GetAttributes($item)
            if ($attr -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid Blender output link.' }
            if ($attr -band [IO.FileAttributes]::Directory) {
                $queue.Enqueue([IO.Path]::Combine($relative,$name))
            } else {
                $remaining -= [BlenderAppContainer]::CopyOutput($item,(Join-Path $target $name),$remaining)
            }
        }
    }
}
$sid = [BlenderAppContainer]::Create($container)
try {
    $storage = [BlenderAppContainer]::Storage($sid)
    $scratch = Join-Path $storage 'LocalState'
    [IO.Directory]::CreateDirectory($scratch) | Out-Null
    foreach ($item in @('worker.py','edit.py','source.blend','performer.blend','options.json','motion.bvh','cue.wav')) {
        $inputFile = Join-Path $Work $item
        if ([IO.File]::Exists($inputFile)) { [IO.File]::Copy($inputFile,(Join-Path $scratch $item)) }
    }
    $exports = Join-Path $scratch 'exports'
    [IO.Directory]::CreateDirectory($exports) | Out-Null
    $prior = Join-Path $Work 'assets'
    if ([IO.Directory]::Exists($prior)) {
        Copy-SceneTree $prior $exports
    }
    # Catalog downloads (Poly Haven models and textures) the app placed for this pass.
    foreach ($folder in @('models','textures')) {
        $from = Join-Path $Work $folder
        if ([IO.Directory]::Exists($from)) { Copy-SceneTree $from (Join-Path $scratch $folder) }
    }
    $tmp = Join-Path $scratch 'tmp'
    [IO.Directory]::CreateDirectory($tmp) | Out-Null
    $envBlock = @("SystemRoot=$env:SystemRoot","WINDIR=$env:SystemRoot","PATH=$([Environment]::SystemDirectory)","TEMP=$tmp","TMP=$tmp","HOME=$tmp","USERPROFILE=$tmp","LOCALAPPDATA=$tmp","APPDATA=$tmp","BLENDER_USER_RESOURCES=$tmp","PYTHONNOUSERSITE=1")
    $argsLine = '"' + $Engine + '" --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 7 --python "' + (Join-Path $scratch 'worker.py') + '"'
    $code = [BlenderAppContainer]::Run($container,$Engine,$argsLine,$scratch,$envBlock)
    foreach ($root in @($storage,$scratch)) {
        if ([IO.File]::GetAttributes($root) -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid Blender work directory.' }
    }
    foreach ($item in @('result.blend','preview.jpg','console.txt','error.txt','report.json')) {
        $out = Join-Path $scratch $item
        if ([IO.File]::Exists($out)) {
            if ([IO.File]::GetAttributes($out) -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid Blender output link.' }
            $limit = switch ($item) { 'result.blend' {4GB} 'preview.jpg' {64MB} 'report.json' {1MB} default {8MB} }
            [void][BlenderAppContainer]::CopyOutput($out,(Join-Path $Work $item),$limit)
        }
    }
    if ($code -ne 0) { throw ('Blender exit 0x{0:X8}' -f $code) }
    Copy-SceneTree $exports (Join-Path $Work 'exports')
} finally { [void][BlenderAppContainer]::DeleteAppContainerProfile($container) }
