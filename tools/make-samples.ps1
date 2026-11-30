# Rebuilds two of the older Antigravity faces as face packages in ../samples.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$root = "$PSScriptRoot\..\.."
$out = "$PSScriptRoot\..\samples"
New-Item -ItemType Directory -Force $out | Out-Null

function New-Package($zipName, $source, $images, $json) {
    $path = "$out\$zipName.zip"
    if (Test-Path $path) { Remove-Item $path }
    $zip = [IO.Compression.ZipFile]::Open($path, 'Create')
    foreach ($name in $images) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$source\$name.png", "$name.png") | Out-Null
    }
    $writer = New-Object IO.StreamWriter($zip.CreateEntry('face.json').Open())
    $writer.Write($json)
    $writer.Dispose()
    $zip.Dispose()
    "Wrote $path"
}

$hourX = '225 - (2 + [HOUR_1_12] + [MINUTE] / 60.0) * 126'
$minX = '225 - ([MINUTE] + 20 + [SECOND] / 60.0) * 14.4'
New-Package 'dual_drum' "$root\dual_drum_project\layers" @('bg', 'hour_tape', 'min_tape', 'overlay', 'hour_tape_aod', 'min_tape_aod', 'overlay_aod') @"
{
  "name": "Dual Drum",
  "layers": [
    { "image": "bg.png", "show": "normal" },
    { "image": "hour_tape.png", "y": 15, "moveX": "$hourX", "show": "normal" },
    { "image": "min_tape.png", "y": 239, "moveX": "$minX", "show": "normal" },
    { "image": "overlay.png", "show": "normal" },
    { "image": "hour_tape_aod.png", "y": 15, "moveX": "$hourX", "show": "ambient" },
    { "image": "min_tape_aod.png", "y": 239, "moveX": "$minX", "show": "ambient" },
    { "image": "overlay_aod.png", "show": "ambient" },
    { "text": "{HOUR_12}:{MIN}", "x": 55, "y": 334, "width": 120, "height": 36, "size": 21, "color": "#121316", "show": "normal" },
    { "text": "{MONTH} {DAY}", "x": 275, "y": 334, "width": 120, "height": 36, "size": 18, "color": "#121316", "show": "normal" },
    { "text": "{HOUR_12}:{MIN}", "x": 55, "y": 334, "width": 120, "height": 36, "size": 21, "color": "#ffffff", "show": "ambient" },
    { "text": "{MONTH} {DAY}", "x": 275, "y": 334, "width": 120, "height": 36, "size": 18, "color": "#ffffff", "show": "ambient" }
  ]
}
"@

New-Package 'diagonal_caliber' "$root\diagonal_caliber_project\layers" @('bg', 'hour', 'min', 'sec') @"
{
  "name": "Diagonal Caliber",
  "layers": [
    { "image": "bg.png" },
    { "image": "hour.png", "rotate": "304.5 - (([HOUR_0_23] % 12) * 30 + [MINUTE] * 0.5 + [SECOND] * 0.008333)" },
    { "image": "min.png" },
    { "image": "sec.png", "rotate": "[SECOND] * 6", "show": "normal" }
  ]
}
"@
