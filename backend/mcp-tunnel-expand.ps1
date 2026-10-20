$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $archive = [string]$request.archive
    $destination = [string]$request.destination
    foreach ($path in @($archive, $destination)) {
        if (-not [IO.Path]::IsPathRooted($path)) { throw 'Invalid path' }
        for ($current = [IO.Path]::GetFullPath($path); $current; $current = [IO.Path]::GetDirectoryName($current)) {
            if (Test-Path -LiteralPath $current) {
                if ((Get-Item -LiteralPath $current -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected path' }
            }
        }
    }
    if (-not (Test-Path -LiteralPath $archive -PathType Leaf) -or -not (Test-Path -LiteralPath $destination -PathType Container)) { throw 'Missing stage' }
    if (@(Get-ChildItem -LiteralPath $destination -Force).Count -ne 0) { throw 'Nonempty stage' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        $names = @('tunnel-client.exe', 'cloudflared.exe', 'cloudflared-manifest.json', 'LICENSE', 'NOTICE', 'tunnel-client-v0.0.16-windows-amd64-licenses.txt', 'tunnel-client-v0.0.16-windows-amd64.spdx.json')
        if ($zip.Entries.Count -ne $names.Count) { throw 'Unexpected archive' }
        foreach ($entry in $zip.Entries) {
            if ($names -cnotcontains $entry.FullName -or $entry.Length -gt 100MB) { throw 'Unexpected entry' }
            $names = @($names | Where-Object { $_ -cne $entry.FullName })
        }
        if ($names.Count -ne 0) { throw 'Missing entry' }
    } finally { $zip.Dispose() }
    Expand-Archive -LiteralPath $archive -DestinationPath $destination
    [Console]::Out.Write('{"ok":true}')
} catch { exit 1 }
