# Compiles the watch face template with the Android SDK and copies the compiled
# files into ../template, where the website reads them. Only needed when the
# files in tools/template-src change.
$ErrorActionPreference = 'Stop'
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$aapt2 = "$sdk\build-tools\36.0.0\aapt2.exe"
$androidJar = "$sdk\platforms\android-34\android.jar"
$src = "$PSScriptRoot\template-src"
$out = "$PSScriptRoot\..\template"
$tmp = Join-Path $env:TEMP "wfs-template-$(Get-Random)"
New-Item -ItemType Directory -Force "$tmp\res\drawable-nodpi", $out | Out-Null
Copy-Item "$src\res\*" "$tmp\res" -Recurse -Force

# Placeholder images: the website replaces their contents, only the names matter.
$png = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
# l00..l63 are the image slots used by face packages.
$slots = 0..63 | ForEach-Object { 'l{0:d2}' -f $_ }
foreach ($n in @('bg', 'hour', 'min', 'sec', 'preview') + $slots) {
    [IO.File]::WriteAllBytes("$tmp\res\drawable-nodpi\$n.png", $png)
}

& $aapt2 compile --dir "$tmp\res" -o "$tmp\res.zip"
if ($LASTEXITCODE) { throw 'aapt2 compile failed' }
& $aapt2 link -o "$tmp\base.apk" -I $androidJar --manifest "$src\AndroidManifest.xml" `
    --min-sdk-version 33 --target-sdk-version 34 --version-code 1 --version-name 1.0 "$tmp\res.zip"
if ($LASTEXITCODE) { throw 'aapt2 link failed' }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead("$tmp\base.apk")
$names = @()
foreach ($e in $zip.Entries) {
    $dest = Join-Path $out $e.FullName
    New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
    [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dest, $true)
    $names += $e.FullName
}
$zip.Dispose()
[IO.File]::WriteAllText("$out\files.json", (ConvertTo-Json $names))
Remove-Item -Recurse -Force $tmp
"Template written: $($names -join ', ')"
