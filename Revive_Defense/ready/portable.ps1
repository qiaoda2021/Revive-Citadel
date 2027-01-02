# Stage a Windows x64 archive from a trusted, clean checkout. Never download a runtime.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Destination,
    [string] $NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source,
    [switch] $SiteOnly
)
$ErrorActionPreference = 'Stop'
if ($Destination -notmatch '^[a-z]:[\\/]' -or $Destination -match '[\\/. ]$' -or
    $Destination.Substring(2).Contains(':')) { throw 'Use a fresh local output directory.' }
$dest = [IO.Path]::GetFullPath($Destination)
$zip = "$dest.zip"
if ((Test-Path -LiteralPath $dest) -or (Test-Path -LiteralPath $zip)) { throw 'Output already exists.' }
$exe = (Resolve-Path -LiteralPath $NodePath).Path
$sig = Get-AuthenticodeSignature -LiteralPath $exe
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )CN=OpenJS Foundation(,|$)') {
    throw 'Expected a signed OpenJS Foundation Node binary.'
}
$license = Join-Path (Split-Path -Parent $exe) 'LICENSE'
if (!(Test-Path -LiteralPath $license -PathType Leaf)) { throw 'Node LICENSE required.' }
$sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash
$licenseSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $license).Hash
$profile = & $exe -p "process.platform+' '+process.arch+' '+process.version"
if ($LASTEXITCODE -ne 0 -or $profile -notmatch '^win32 x64 v24\.') { throw 'Requires Node 24 x64.' }
$edition = if ($SiteOnly) { 'site' } else { 'ready' }
$staged = & $exe (Join-Path (Split-Path -Parent $PSScriptRoot) "$edition\pack.mjs") $dest
if ($LASTEXITCODE -ne 0) { throw 'Staging failed.' }
$sums = Join-Path $dest 'SHA256SUMS'
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $sums).Hash -ne ($staged | ConvertFrom-Json).manifestSHA256) {
    throw 'Staged manifest mismatch.'
}
$runtime = New-Item -ItemType Directory -Path (Join-Path $dest 'runtime')
$copy = Join-Path $runtime.FullName 'node.exe'
Copy-Item -LiteralPath $exe -Destination $copy -ErrorAction Stop
Copy-Item -LiteralPath $license -Destination (Join-Path $runtime.FullName 'LICENSE') -ErrorAction Stop
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $copy).Hash -ne $sha) { throw 'Runtime mismatch.' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $runtime.FullName 'LICENSE')).Hash -ne $licenseSha) {
    throw 'Runtime license mismatch.'
}
$extra = "$($sha.ToLowerInvariant())  runtime/node.exe`n$($licenseSha.ToLowerInvariant())  runtime/LICENSE`n"
[IO.File]::AppendAllText($sums, $extra, [Text.Encoding]::ASCII)
& $copy (Join-Path $dest "Revive_Defense\$edition\start.mjs") check
if ($LASTEXITCODE -ne 0) { throw 'Staged offline check failed.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($dest,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
Write-Output $profile
Get-FileHash -Algorithm SHA256 -LiteralPath $zip | Format-List
