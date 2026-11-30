# WFS Studio (web)

Make a Wear OS watch face from a dial image. The whole app is static files: the
browser draws the layers, builds the APK and signs it. No server, and images are
not uploaded. To remove printed hands, the visitor shares the picture to the
Gemini app and adds its result back.

## Test on your computer

    node tools/serve.mjs

Open http://localhost:5178. Opening `index.html` directly as a file does not work.

## Host on GitHub Pages

1. Create an empty **public** repository on github.com.
2. From this folder:

       git init -b main
       git add .
       git commit -m "WFS Studio website"
       git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
       git push -u origin main

3. In the repository: **Settings > Pages > Deploy from a branch > main, / (root)**.

The site appears at `https://YOUR_USERNAME.github.io/YOUR_REPOSITORY/`.

## Files

| Path | Purpose |
|---|---|
| `index.html`, `css/`, `js/app.js` | The page, preview and hand drawing |
| `js/elements.js` | Live time, day and date: preview and watch face XML |
| `js/pack.js`, `FACE_PACKAGE.md`, `samples/` | Face packages: layered images with movement rules |
| `js/sheet.js` | Cuts pictures into the dial's own digits, day letters and hands |
| `js/apk.js` | Fills the template, zips it and signs it (APK Signature Scheme v2) |
| `template/` | Compiled watch face files that the page downloads |
| `tools/template-src/` | Source of the template (watch face layout is `res/raw/watchface.xml`) |
| `tools/build-template.ps1` | Recompiles the template (needs the Android SDK) |
| `tools/test-apk.mjs` | Builds a sample APK and checks it with the Android SDK |

## Limits

- One background, optional hour, minute and second hands, and optional live
  digital time, weekday and date in the watch's own font.
- Printed hands are removed in the Gemini app, within its usage limits. Check
  numbers and lettering. Direct sharing needs a phone and HTTPS; computers save
  the picture instead.
- Needs Wear OS 4 or later, installed with adb.
- APKs are signed with a key made in the visitor's browser. They are for
  sideloading, not for publishing on Google Play.
