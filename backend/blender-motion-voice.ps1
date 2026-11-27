param([Parameter(Mandatory)][string]$Cue,[Parameter(Mandatory)][string]$OutputFile)
$ErrorActionPreference='Stop'
$direction=[IO.File]::ReadAllText($Cue) | ConvertFrom-Json
$language=[Globalization.CultureInfo]::GetCultureInfo($direction.locale).LCID.ToString('x')
$voice=New-Object -ComObject SAPI.SpVoice
$token=$null
foreach ($root in @('SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens','SOFTWARE\Microsoft\Speech\Voices\Tokens')) {
    foreach ($entry in Get-ChildItem -LiteralPath ('HKLM:\'+$root) -ErrorAction SilentlyContinue) {
        $attrs=Get-ItemProperty -LiteralPath ($entry.PSPath+'\Attributes')
        if (($attrs.Language -split ';') -contains $language) {
            $token=New-Object -ComObject SAPI.SpObjectToken
            $token.SetId($entry.Name)
            break
        }
    }
    if ($token) { break }
}
if (!$token) { throw "No installed Windows voice for $($direction.locale)." }
$voice.Voice=$token
$stream=New-Object -ComObject SAPI.SpFileStream
$stream.Open([IO.Path]::GetFullPath($OutputFile),3,$false)
try {
    $voice.AudioOutputStream=$stream
    [void]$voice.Speak([string]$direction.text,16)
} finally { $stream.Close() }
