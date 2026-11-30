# Rebuilds the older Antigravity faces as face packages in ../samples, with
# a preview picture each and samples/index.json for the website's gallery.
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

# Aperture Hour (also saved as luxury_diver): a cover with a window turns to show the hour.
New-Package 'aperture_hour' "$root\extracted_layers" @('bg', 'bezel', 'hour', 'min', 'sec') @"
{
  "name": "Aperture Hour",
  "layers": [
    { "image": "bg.png" },
    { "image": "bezel.png" },
    { "image": "hour.png", "rotate": "([HOUR_0_23] % 12) * 30 + [MINUTE] * 0.5" },
    { "image": "min.png", "rotate": "[MINUTE] * 6 + [SECOND] * 0.1" },
    { "image": "sec.png", "rotate": "[SECOND] * 6", "show": "normal" }
  ]
}
"@

Copy-Item "$root\dual_drum_project\latest_preview.png" "$out\dual_drum.png"
Copy-Item "$root\diagonal_caliber_project\latest_preview.png" "$out\diagonal_caliber.png"
Copy-Item "$root\watchface-studio-app\gallery\luxury_diver\preview.png" "$out\aperture_hour.png"
$utf8 = New-Object Text.UTF8Encoding $false
[IO.File]::WriteAllText("$out\index.json", @"
[
  { "name": "Dual Drum", "file": "dual_drum", "about": "Sliding hour and minute drums" },
  { "name": "Diagonal Caliber", "file": "diagonal_caliber", "about": "Turning number disc behind a fixed line" },
  { "name": "Aperture Hour", "file": "aperture_hour", "about": "The hour shows through a turning window" }
]
"@, $utf8)
"Wrote gallery index"
