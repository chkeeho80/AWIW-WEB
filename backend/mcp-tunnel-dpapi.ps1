$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$plain = $null
$result = $null
try {
    Add-Type -AssemblyName System.Security
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $entropy = [Text.Encoding]::UTF8.GetBytes('AWIW.OpenAI.McpTunnel.v1')
    if ($request.operation -ceq 'protect') {
        $plain = [Text.Encoding]::UTF8.GetBytes([string]$request.value)
        $result = [Security.Cryptography.ProtectedData]::Protect($plain, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        $value = [Convert]::ToBase64String($result)
    } elseif ($request.operation -ceq 'unprotect') {
        $plain = [Convert]::FromBase64String([string]$request.value)
        $result = [Security.Cryptography.ProtectedData]::Unprotect($plain, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        $value = [Text.Encoding]::UTF8.GetString($result)
    } else { throw 'Invalid operation' }
    [Console]::Out.Write((@{ value = $value } | ConvertTo-Json -Compress))
} catch { exit 1 }
finally {
    if ($null -ne $plain) { [Array]::Clear($plain, 0, $plain.Length) }
    if ($null -ne $result) { [Array]::Clear($result, 0, $result.Length) }
    $request = $null
    $value = $null
}
