param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = 'https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.3.0'
$cache = Join-Path $env:TMPDIR "new-year-island-models-v0.3.0"
New-Item -ItemType Directory -Force $cache, (Join-Path $root 'public/models') | Out-Null

function Download([string]$name) {
  $file = Join-Path $cache $name
  if ($Force -or -not (Test-Path $file)) {
    Invoke-WebRequest -UseBasicParsing "$release/$name" -OutFile $file -TimeoutSec 180
  }
  return $file
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
foreach ($spec in @(
  @{ archive = 'rocketbox-threejs-low.zip'; names = @('Female_Party_01.low.glb', 'Business_Male_02.low.glb') },
  @{ archive = 'rocketbox-threejs-animations.zip'; names = @('rocketbox-anims-female.glb', 'rocketbox-anims-male.glb') },
  @{ archive = 'rocketbox-threejs-thumbs.zip'; names = @('Female_Party_01.webp', 'Business_Male_02.webp') }
)) {
  $archivePath = Download $spec.archive
  $archive = [IO.Compression.ZipFile]::OpenRead($archivePath)
  try {
    foreach ($name in $spec.names) {
      $entries = @($archive.Entries | Where-Object { $_.Name -eq $name })
      if ($entries.Count -ne 1) { throw "Expected one $name in $($spec.archive), found $($entries.Count)" }
      $outputName = switch ($name) {
        'Female_Party_01.webp' { 'girl-preview.webp' }
        'Business_Male_02.webp' { 'boy-preview.webp' }
        default { $name }
      }
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entries[0], (Join-Path $root "public/models/$outputName"), $true)
      Write-Output "Ready: $outputName ($($entries[0].Length) bytes)"
    }
    if ($spec.archive -notlike '*thumbs*') {
      $license = @($archive.Entries | Where-Object { $_.Name -eq 'LICENSE-ROCKETBOX.md' })[0]
      if ($license) { [IO.Compression.ZipFileExtensions]::ExtractToFile($license, (Join-Path $root 'public/models/LICENSE-ROCKETBOX.md'), $true) }
      $credits = @($archive.Entries | Where-Object { $_.Name -eq 'CREDITS.md' })[0]
      if ($credits) { [IO.Compression.ZipFileExtensions]::ExtractToFile($credits, (Join-Path $root 'public/models/CREDITS.md'), $true) }
    }
  } finally { $archive.Dispose() }
}
Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/main/LICENSE' -OutFile (Join-Path $root 'public/models/CONVERTER_LICENSE.txt') -TimeoutSec 30
Write-Output 'Only the selected pair and required shared clips were extracted. All media is local.'
