$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
    Add-Type -Path (Join-Path $PSScriptRoot 'recycle-file.cs')
    [Console]::WriteLine('AWIW_RECYCLE_READY')
    $recycleRequest = [Console]::ReadLine() | ConvertFrom-Json
    if (-not $recycleRequest.path) { throw 'No reviewed file was supplied.' }
    [AwiwRecycle]::File([string]$recycleRequest.path)
    [Console]::WriteLine('AWIW_RECYCLED')
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
