param([string]$AppRoot=(Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference='Stop'
$release='blender-4.5.17-windows-x64'
$hash='282b9bfc14065d6341c0d70d83992f80bde09d99e0099bff260c94bbec93803d'
if([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64'){throw 'The portable package requires Windows x64.'}
$root=[IO.Path]::GetFullPath((Join-Path $AppRoot 'runtimes/blender'))
[IO.Directory]::CreateDirectory($root) | Out-Null
$dest=Join-Path $root $release
if(Test-Path -LiteralPath (Join-Path $dest 'blender.exe')){Write-Output 'Blender is ready';exit 0}
$temp=[IO.Path]::GetFullPath((Join-Path $root ('setup-'+[guid]::NewGuid().ToString('N'))))
if([IO.Path]::GetDirectoryName($temp) -ne $root){throw 'Invalid staging directory'}
[IO.Directory]::CreateDirectory($temp) | Out-Null
try{
 $archive=Join-Path $temp 'release.zip'
 $ProgressPreference='SilentlyContinue'
 Invoke-WebRequest -UseBasicParsing -Uri "https://download.blender.org/release/Blender4.5/$release.zip" -OutFile $archive
 if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $hash){throw 'Blender download checksum mismatch.'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 [IO.Compression.ZipFile]::ExtractToDirectory($archive,$temp)
 $source=[IO.Path]::GetFullPath((Join-Path $temp $release))
 if([IO.Path]::GetDirectoryName($source) -ne $temp -or !(Test-Path -LiteralPath (Join-Path $source 'blender.exe'))){throw 'Incomplete Blender package.'}
 if(!(Test-Path -LiteralPath $dest)){[IO.Directory]::Move($source,$dest)}
 Write-Output "Blender 4.5.17 LTS is ready"
}finally{
 if([IO.Path]::GetDirectoryName($temp) -eq $root -and [IO.Path]::GetFileName($temp) -match '^setup-[0-9a-f]{32}$'){Remove-Item -LiteralPath $temp -Recurse -Force}
}
