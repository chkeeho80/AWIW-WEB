$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
    Add-Type -Path (Join-Path $PSScriptRoot 'recycle-file.cs')
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
# One reviewed file at a time; the app checks each again after READY, before it sends the path.
while ($true) {
    [Console]::WriteLine('AWIW_RECYCLE_READY')
    $line = [Console]::ReadLine()
    if (-not $line) { exit 0 }
    try {
        $recycleRequest = $line | ConvertFrom-Json
        if (-not $recycleRequest.path) { throw 'No reviewed file was supplied.' }
        [AwiwRecycle]::File([string]$recycleRequest.path)
        [Console]::WriteLine('AWIW_RECYCLED')
    } catch {
        # What Windows itself refuses is told by its number: its text is in the language of Windows, or only "HRESULT".
        $cause = $_.Exception.GetBaseException()
        $said = if (('{0:X8}' -f $cause.HResult) -like '8013*') { [string]$cause.Message } else { 'HRESULT: 0x{0:X8}' -f $cause.HResult }
        [Console]::WriteLine('AWIW_RECYCLE_FAILED ' + ($said -replace '\s+', ' '))
    }
}
