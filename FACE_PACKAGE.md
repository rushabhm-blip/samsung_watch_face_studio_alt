# Make a watch face package

You are given a picture of a watch face design. Work out how it tells the time,
then produce a **zip file** containing `face.json` and the images it names.
Use code to draw the images precisely. Do not paste the design picture as the
background if it contains anything that moves or changes.

## Think first

1. What moves? Hands, rotating discs, sliding number strips, rotating covers
   with windows.
2. What changes? Digital time, date, weekday, month, battery, steps.
3. What stays still? Dial, fixed pointers, covers, bezel, lettering.
4. Which layer is in front of which?

## Images

- The face is a **450 x 450** circle with its center at (225, 225).
- PNG with a **transparent** background. Only the layer's own artwork is opaque.
  If you cannot save transparency, fill the empty area with pure magenta and add
  `"removeColor": "#ff00ff"` to face.json.
- One image for each layer that moves differently. Full-face layers are 450 x 450.
- A rotating hand or disc is drawn at the 12 o'clock / zero position, with its
  pivot at the image center.
- A sliding strip may be wider or taller than the face (at most 4096 pixels). Repeat
  numbers at both ends so that nothing is missing when the value wraps around.
- At most 64 images.

## face.json

```json
{
  "name": "Example",
  "layers": [
    { "image": "dial.png" },
    { "image": "disc.png", "rotate": "([HOUR_0_23] % 12) * 30 + [MINUTE] * 0.5" },
    { "image": "strip.png", "x": 0, "y": 200, "moveX": "225 - [MINUTE] * 14.4" },
    { "image": "pointer.png" },
    { "image": "second.png", "rotate": "[SECOND] * 6", "show": "normal" },
    { "text": "{WEEKDAY} {DAY}", "x": 275, "y": 330, "width": 120, "height": 36, "size": 20, "color": "#ffffff" }
  ]
}
```

Layers are listed from back to front.

| Field | Meaning |
|---|---|
| `image` | File name in the zip |
| `x`, `y` | Top-left corner, default 0 |
| `width`, `height` | Default: the image's own size. Required for text |
| `rotate` | Expression: degrees clockwise around the pivot |
| `pivotX`, `pivotY` | Pivot as a fraction of the layer's size, default 0.5 |
| `moveX`, `moveY` | Expression: the layer's top-left position, replacing `x` or `y` |
| `show` | `always` (default), `normal` (not in always-on mode) or `ambient` (only in always-on mode) |
| `text` | Live text instead of an image. Text is centered in its box and cannot move |
| `size`, `color` | Text height in pixels and color `#rrggbb` |
| `digitFont` | Name of a digit font to draw the text with custom images |

**Expressions** may use numbers, `+ - * / %`, parentheses, `floor()`, `abs()` and
`[HOUR_0_23]`, `[HOUR_1_12]`, `[MINUTE]`, `[SECOND]`, `[DAY]`, `[MONTH]` (1-12),
`[DAY_OF_WEEK]` (1 is Sunday), `[BATTERY_PERCENT]`, `[STEP_COUNT]`.

**Text** may use `{HOUR_12}`, `{HOUR_24}`, `{MIN}`, `{SEC}`, `{DAY}`,
`{WEEKDAY}`, `{MONTH}`, `{BATTERY}`, `{STEPS}`, plus English letters, digits,
spaces and `: . / -`.

**Digit fonts** keep stylized lettering exactly. Give one image per character,
all the same height:

```json
"digitFonts": {
  "neon": { "0": "n0.png", "1": "n1.png", "2": "n2.png", ":": "colon.png" }
}
```

Include every character the text can show (all ten digits for numbers), then use
`"digitFont": "neon"` on a text layer.

## Always-on mode

Mark bright layers `"show": "normal"` and add thin, mostly black versions with
`"show": "ambient"`. Keep less than 15% of pixels lit in always-on mode.

## Deliver

Return only the zip file. If you cannot create a zip, return face.json and each
image as separate downloads.
