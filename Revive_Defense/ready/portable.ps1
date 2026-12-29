# Stage a Windows x64 archive from a trusted, clean checkout. Never download a runtime.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Destination,
    [string] $NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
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
$profile = & $exe -p "process.platform+' '+process.arch+' '+process.version"
if ($LASTEXITCODE -ne 0 -or $profile -notmatch '^win32 x64 v24\.') { throw 'Requires Node 24 x64.' }
& $exe (Join-Path $PSScriptRoot 'pack.mjs') $dest
if ($LASTEXITCODE -ne 0) { throw 'Staging failed.' }
$runtime = New-Item -ItemType Directory -Path (Join-Path $dest 'runtime')
$copy = Join-Path $runtime.FullName 'node.exe'
Copy-Item -LiteralPath $exe -Destination $copy -ErrorAction Stop
Copy-Item -LiteralPath $license -Destination (Join-Path $runtime.FullName 'LICENSE') -ErrorAction Stop
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $copy).Hash -ne $sha) { throw 'Runtime mismatch.' }
& $copy (Join-Path $dest 'Revive_Defense\ready\start.mjs') check
if ($LASTEXITCODE -ne 0) { throw 'Staged offline check failed.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($dest,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
Write-Output $profile
Get-FileHash -Algorithm SHA256 -LiteralPath $zip | Format-List
