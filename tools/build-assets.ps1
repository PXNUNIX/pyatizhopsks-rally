# Собирает локальные ассеты для аркады:
#  - сжимает CC0-текстуры Poly Haven в JPEG 768px и упаковывает в src/arcade/assets/texturesData.js
#  - убирает KTX2-текстуры из CC0-моделей tevy.dev (в них только normal карты шин) и упаковывает GLB в modelsData.js
# Запуск из корня проекта: powershell -ExecutionPolicy Bypass -File tools/build-assets.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$incoming = Join-Path $root 'vendor\incoming'
$assets = Join-Path $root 'src\arcade\assets'
New-Item -ItemType Directory -Force -Path $assets | Out-Null

Add-Type -AssemblyName System.Drawing

function Convert-Jpeg {
  param([string]$Src, [string]$Dst, [int]$MaxSize = 768, [long]$Quality = 82)
  $img = [System.Drawing.Image]::FromFile($Src)
  $scale = [Math]::Min(1.0, $MaxSize / [double][Math]::Max($img.Width, $img.Height))
  $w = [int]($img.Width * $scale)
  $h = [int]($img.Height * $scale)
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($img, 0, 0, $w, $h)
  $g.Dispose(); $img.Dispose()
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $params = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)
  $bmp.Save($Dst, $codec, $params)
  $bmp.Dispose()
}

# ---------- Текстуры ----------
$texJs = New-Object System.Text.StringBuilder
[void]$texJs.AppendLine('/*')
[void]$texJs.AppendLine(' * CC0 PBR-текстуры Poly Haven (asphalt_snow, snow_02, clean_asphalt),')
[void]$texJs.AppendLine(' * уменьшенные до 768px и упакованные в data URL для работы с file://.')
[void]$texJs.AppendLine(' * Источник: https://polyhaven.com/textures (CC0 1.0).')
[void]$texJs.AppendLine(' */')
[void]$texJs.AppendLine('(function (PGS) {')
[void]$texJs.AppendLine("  'use strict';")
[void]$texJs.AppendLine('  PGS.ARCADE_TEXTURES = Object.freeze({')
$texBuf = Join-Path $incoming 'textures\opt'
New-Item -ItemType Directory -Force -Path $texBuf | Out-Null
$texKeys = @(
  @('snowroad-color', 'snowroadColor'), @('snowroad-normal', 'snowroadNormal'), @('snowroad-rough', 'snowroadRough'),
  @('snow-color', 'snowColor'), @('snow-normal', 'snowNormal'), @('snow-rough', 'snowRough'),
  @('asphalt-color', 'asphaltColor'), @('asphalt-normal', 'asphaltNormal'), @('asphalt-rough', 'asphaltRough')
)
for ($i = 0; $i -lt $texKeys.Count; $i++) {
  $src = Join-Path $incoming ("textures\" + $texKeys[$i][0] + ".jpg")
  $dst = Join-Path $texBuf ($texKeys[$i][0] + '.jpg')
  Convert-Jpeg -Src $src -Dst $dst -MaxSize 768 -Quality 80
  $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($dst))
  $comma = if ($i -lt $texKeys.Count - 1) { ',' } else { '' }
  [void]$texJs.AppendLine("    " + $texKeys[$i][1] + ": 'data:image/jpeg;base64," + $b64 + "'" + $comma)
  Write-Output ("texture " + $texKeys[$i][0] + " -> " + (Get-Item $dst).Length + " bytes")
}
[void]$texJs.AppendLine('  });')
[void]$texJs.AppendLine('})(window.PGS = window.PGS || {});')
[IO.File]::WriteAllText((Join-Path $assets 'texturesData.js'), $texJs.ToString(), (New-Object System.Text.UTF8Encoding($false)))

# ---------- Модели ----------
function Strip-Glb {
  param([string]$Src, [string]$Dst)
  $fs = [IO.File]::OpenRead($Src)
  $br = New-Object IO.BinaryReader($fs)
  $null = $br.ReadUInt32(); $null = $br.ReadUInt32(); $len = $br.ReadUInt32()
  $jlen = $br.ReadUInt32(); $null = $br.ReadUInt32(); $bytes = $br.ReadBytes($jlen)
  $binLen = $br.ReadUInt32(); $null = $br.ReadUInt32(); $rest = $br.ReadBytes($binLen)
  $br.Close(); $fs.Close()
  $j = ([Text.Encoding]::UTF8.GetString($bytes)) | ConvertFrom-Json
  foreach ($m in $j.materials) {
    foreach ($k in @('normalTexture', 'occlusionTexture', 'emissiveTexture')) {
      if ($m.PSObject.Properties.Name -contains $k) { $m.PSObject.Properties.Remove($k) }
    }
    if ($m.pbrMetallicRoughness) {
      foreach ($k in @('baseColorTexture', 'metallicRoughnessTexture')) {
        if ($m.pbrMetallicRoughness.PSObject.Properties.Name -contains $k) { $m.pbrMetallicRoughness.PSObject.Properties.Remove($k) }
      }
    }
  }
  foreach ($k in @('textures', 'images', 'samplers')) { $j.PSObject.Properties.Remove($k) }
  if ($j.extensionsUsed) { $j.extensionsUsed = @($j.extensionsUsed | Where-Object { $_ -ne 'KHR_texture_basisu' }) }
  if ($j.extensionsRequired) {
    $j.extensionsRequired = @($j.extensionsRequired | Where-Object { $_ -ne 'KHR_texture_basisu' })
    if ($j.extensionsRequired.Count -eq 0) { $j.PSObject.Properties.Remove('extensionsRequired') }
  }
  $json = ($j | ConvertTo-Json -Depth 100 -Compress)
  $jsonBytes = [Text.Encoding]::UTF8.GetBytes($json)
  $pad = [int]((4 - ($jsonBytes.Length % 4)) % 4)
  $jsonLen = [int]($jsonBytes.Length + $pad)
  $binPad = [int]((4 - ($rest.Length % 4)) % 4)
  $binLenOut = [int]($rest.Length + $binPad)
  $total = [int](12 + 8 + $jsonLen + 8 + $binLenOut)
  $header = New-Object byte[] 20
  [Array]::Copy([BitConverter]::GetBytes([uint32]0x46546C67), 0, $header, 0, 4)
  [Array]::Copy([BitConverter]::GetBytes([uint32]2), 0, $header, 4, 4)
  [Array]::Copy([BitConverter]::GetBytes([uint32]$total), 0, $header, 8, 4)
  [Array]::Copy([BitConverter]::GetBytes([uint32]$jsonLen), 0, $header, 12, 4)
  [Array]::Copy([BitConverter]::GetBytes([uint32]0x4E4F534A), 0, $header, 16, 4)
  $binHeader = New-Object byte[] 8
  [Array]::Copy([BitConverter]::GetBytes([uint32]$binLenOut), 0, $binHeader, 0, 4)
  [Array]::Copy([BitConverter]::GetBytes([uint32]0x004E4942), 0, $binHeader, 4, 4)
  $spaces = New-Object byte[] ([Math]::Max($pad, $binPad))
  for ($i = 0; $i -lt $spaces.Length; $i++) { $spaces[$i] = 0x20 }
  $outFs = [IO.File]::Create($Dst)
  $outFs.Write($header, 0, 20)
  $outFs.Write($jsonBytes, 0, $jsonBytes.Length)
  if ($pad -gt 0) { $outFs.Write($spaces, 0, $pad) }
  $outFs.Write($binHeader, 0, 8)
  $outFs.Write($rest, 0, $rest.Length)
  if ($binPad -gt 0) { $outFs.Write($spaces, 0, $binPad) }
  $outFs.Close()
  return $total
}

$models = @(
  @('cityTaxi', 'city-taxi-lod2.glb'), @('classicCoupe', 'classic-coupe-lod2.glb'), @('familySedan', 'family-sedan-lod2.glb'),
  @('hatchback', 'hatchback-lod2.glb'), @('estateCar', 'estate-car-lod2.glb'), @('suv', 'suv-lod2.glb'),
  @('keiVan', 'kei-van-lod2.glb'), @('pickupTruck', 'pickup-truck-lod2.glb'), @('semiTruck', 'semi-truck-lod2.glb'),
  @('farmTractor', 'farm-tractor-lod2.glb'), @('cityBus', 'city-bus-lod2.glb'), @('nonStepBus', 'non-step-city-bus-lod2.glb'),
  @('teamTruck', 'team-truck-lod2.glb')
)
$modelsJs = New-Object System.Text.StringBuilder
[void]$modelsJs.AppendLine('/*')
[void]$modelsJs.AppendLine(' * CC0 1.0 модели транспорта с tevy.dev (LOD2, меши без KTX2-текстур шин).')
[void]$modelsJs.AppendLine(' * Источник: https://tevy.dev/models (CC0 1.0), упаковано в base64 для запуска с file://.')
[void]$modelsJs.AppendLine(' * city-taxi, classic-coupe, family-sedan, hatchback, estate-car, suv, kei-van, pickup-truck,')
[void]$modelsJs.AppendLine(' * semi-truck, farm-tractor, city-bus, non-step-city-bus, team-truck.')
[void]$modelsJs.AppendLine(' */')
[void]$modelsJs.AppendLine('(function (PGS) {')
[void]$modelsJs.AppendLine("  'use strict';")
[void]$modelsJs.AppendLine('  PGS.ARCADE_MODEL_B64 = Object.freeze({')
for ($i = 0; $i -lt $models.Count; $i++) {
  $key = $models[$i][0]; $src = Join-Path $incoming $models[$i][1]
  $dst = Join-Path $incoming ("stripped-" + $key + ".glb")
  $size = Strip-Glb -Src $src -Dst $dst
  $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($dst))
  $comma = if ($i -lt $models.Count - 1) { ',' } else { '' }
  [void]$modelsJs.AppendLine("    " + $key + ": '" + $b64 + "'" + $comma)
  Write-Output ("model " + $key + " stripped " + $size + " bytes")
}
[void]$modelsJs.AppendLine('  });')
[void]$modelsJs.AppendLine('})(window.PGS = window.PGS || {});')
[IO.File]::WriteAllText((Join-Path $assets 'modelsData.js'), $modelsJs.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Write-Output ("modelsData.js " + (Get-Item (Join-Path $assets 'modelsData.js')).Length + " bytes; texturesData.js " + (Get-Item (Join-Path $assets 'texturesData.js')).Length + " bytes")
