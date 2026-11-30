// Face packages: a zip with face.json and transparent images. This module reads
// and checks one, draws its preview, and writes the matching watch face XML.
// The format is described in FACE_PACKAGE.md.

export const MAX_IMAGES = 64; // image slots in the APK template
const MAX_FILE = 8 * 1024 * 1024;
const MAX_LAYERS = 60;

const VARIABLES = ['HOUR_0_23', 'HOUR_1_12', 'MINUTE', 'SECOND', 'DAY', 'MONTH', 'DAY_OF_WEEK', 'BATTERY_PERCENT', 'STEP_COUNT'];

// Text placeholders: watch data source, and the same value for the preview.
const pad = (n) => String(n).padStart(2, '0');
const english = (now, options) => now.toLocaleDateString('en-US', options).toUpperCase();
const FIELDS = {
  HOUR_12: ['HOUR_1_12_Z', (d) => pad(d.getHours() % 12 || 12)],
  HOUR_24: ['HOUR_0_23_Z', (d) => pad(d.getHours())],
  MIN: ['MINUTE_Z', (d) => pad(d.getMinutes())],
  SEC: ['SECOND_Z', (d) => pad(d.getSeconds())],
  DAY: ['DAY', (d) => String(d.getDate())],
  WEEKDAY: ['DAY_OF_WEEK_S', (d) => english(d, { weekday: 'short' })],
  MONTH: ['MONTH_S', (d) => english(d, { month: 'short' })],
  BATTERY: ['BATTERY_PERCENT', () => '80'],
  STEPS: ['STEP_COUNT', () => '4200'],
};

export function values(now) {
  const h = now.getHours();
  return {
    HOUR_0_23: h, HOUR_1_12: h % 12 || 12, MINUTE: now.getMinutes(), SECOND: now.getSeconds(),
    DAY: now.getDate(), MONTH: now.getMonth() + 1, DAY_OF_WEEK: now.getDay() + 1,
    BATTERY_PERCENT: 80, STEP_COUNT: 4200,
  };
}

// ---------- Movement expressions (parsed here; never run as code) ----------

// The watch only knows [MINUTE] and [SECOND]; older tools write [MIN] and [SEC].
export const officialNames = (source) => String(source).trim()
  .replaceAll('[MIN]', '[MINUTE]').replaceAll('[SEC]', '[SECOND]');

export function compile(source) {
  const text = officialNames(source);
  if (text.length > 300) throw new Error('An expression is too long');
  const tokens = text.match(/\s*(\d+(?:\.\d+)?|\[[A-Z0-9_]+\]|floor|abs|[-+*/%()])\s*/gy) ?? [];
  if (tokens.join('').length !== text.length || !tokens.length) throw new Error(`Cannot read expression: ${text}`);
  const list = tokens.map((t) => t.trim());
  let at = 0;
  const fail = () => { throw new Error(`Cannot read expression: ${text}`); };
  const take = (t) => (list[at] === t ? (at++, true) : false);

  function sum() {
    let left = product();
    while (list[at] === '+' || list[at] === '-') {
      const [op, a, b] = [list[at++], left, product()];
      left = op === '+' ? (v) => a(v) + b(v) : (v) => a(v) - b(v);
    }
    return left;
  }
  function product() {
    let left = single();
    while (['*', '/', '%'].includes(list[at])) {
      const [op, a, b] = [list[at++], left, single()];
      left = { '*': (v) => a(v) * b(v), '/': (v) => a(v) / b(v), '%': (v) => a(v) % b(v) }[op];
    }
    return left;
  }
  function group() {
    const inner = sum();
    if (!take(')')) fail();
    return inner;
  }
  function single() {
    const t = list[at++];
    if (t === '-') { const a = single(); return (v) => -a(v); }
    if (t === '(') return group();
    if (t === 'floor' || t === 'abs') {
      if (!take('(')) fail();
      const a = group();
      return (v) => Math[t](a(v));
    }
    if (/^\d/.test(t ?? '')) return () => Number(t);
    const name = t?.slice(1, -1);
    if (t?.startsWith('[') && VARIABLES.includes(name)) return (v) => v[name];
    return fail();
  }

  const result = sum();
  if (at !== list.length) fail();
  return result;
}

function parseText(text) {
  const parts = String(text).split(/(\{[A-Z0-9_]+\})/).filter(Boolean);
  return parts.map((part) => {
    const field = part.match(/^\{(.+)\}$/)?.[1];
    if (field && FIELDS[field]) return { field };
    if (!/^[A-Za-z0-9 :./-]+$/.test(part)) throw new Error(`Text not supported: ${part}`);
    return { literal: part };
  });
}

// ---------- Checking face.json ----------

const number = (value, name, min = -5000, max = 5000) => {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`"${name}" must be a number from ${min} to ${max}`);
  return value;
};
const color = (value) => {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Colors must look like #1a2b3c');
  return value.toLowerCase();
};

/**
 * @param {object} json parsed face.json
 * @param {Map<string, {width: number, height: number}>} images by file name
 */
export function checkFace(json, images) {
  if (!Array.isArray(json?.layers) || !json.layers.length) throw new Error('face.json needs a "layers" list');
  if (json.layers.length > MAX_LAYERS) throw new Error('Too many layers');
  const used = [];
  const useImage = (file) => {
    if (!images.has(file)) throw new Error(`The zip has no image called ${file}`);
    if (!used.includes(file)) used.push(file);
    return file;
  };

  const fonts = Object.entries(json.digitFonts ?? {}).map(([name, characters]) => {
    if (!/^[a-z][a-z0-9_]{0,20}$/.test(name)) throw new Error(`Bad digit font name: ${name}`);
    const list = Object.entries(characters).map(([character, file]) => {
      if (!/^[A-Z0-9:./ -]$/.test(character)) throw new Error(`Digit fonts cannot hold "${character}"`);
      useImage(file);
      return { character, file, ...images.get(file) };
    });
    return { name, characters: list };
  });

  const layers = json.layers.map((layer, i) => {
    const show = layer.show ?? 'always';
    if (!['always', 'normal', 'ambient'].includes(show)) throw new Error(`Layer ${i + 1}: bad "show"`);
    const size = layer.image ? images.get(layer.image) : null;
    const out = {
      show,
      x: number(layer.x ?? 0, 'x'),
      y: number(layer.y ?? 0, 'y'),
      width: number(layer.width ?? size?.width, 'width', 1),
      height: number(layer.height ?? size?.height, 'height', 1),
    };
    for (const key of ['rotate', 'moveX', 'moveY']) {
      if (layer[key] !== undefined) out[key] = { source: officialNames(layer[key]), run: compile(layer[key]) };
    }
    if (layer.image) {
      out.image = useImage(layer.image);
      out.pivotX = number(layer.pivotX ?? 0.5, 'pivotX', -5, 5);
      out.pivotY = number(layer.pivotY ?? 0.5, 'pivotY', -5, 5);
    } else if (layer.text) {
      if (out.rotate || out.moveX || out.moveY) throw new Error(`Layer ${i + 1}: text cannot move`);
      out.text = parseText(layer.text);
      out.size = number(layer.size, 'size', 4, 400);
      if (layer.digitFont) {
        if (!fonts.some((f) => f.name === layer.digitFont)) throw new Error(`Unknown digit font ${layer.digitFont}`);
        out.digitFont = layer.digitFont;
      } else out.color = color(layer.color ?? '#ffffff');
    } else throw new Error(`Layer ${i + 1} needs "image" or "text"`);
    return out;
  });

  if (used.length > MAX_IMAGES) throw new Error(`A face can use at most ${MAX_IMAGES} images`);
  return { name: String(json.name ?? 'My Watch Face'), layers, fonts, files: used };
}

// ---------- Reading the zip ----------

export async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not a zip file');
  const count = view.getUint16(end + 10, true);
  if (count > 200) throw new Error('The zip has too many files');
  let at = view.getUint32(end + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const skip = nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + skip;
    const name = path.split('/').at(-1);
    // Folders and the hidden files some computers add are ignored.
    if (!name || name.startsWith('.') || path.startsWith('__MACOSX')) continue;
    if (size > MAX_FILE) throw new Error(`${name} is too large`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + packed);
    if (method === 0) files.set(name, data);
    else if (method === 8) files.set(name, await inflate(data, size, name));
    else throw new Error(`${name} uses an unsupported zip method`);
  }
  return files;
}

async function inflate(data, size, name) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) throw new Error(`${name} is damaged`);
    out.set(value, at);
    at += value.length;
  }
  return out;
}

// ---------- Preview ----------

const textOf = (parts, now) => parts.map((p) => p.literal ?? FIELDS[p.field][1](now)).join('');

/** Draws the face at a moment in time, as the watch would. */
export function drawFace(g, face, images, now, ambient = false) {
  g.save();
  g.clearRect(0, 0, 450, 450);
  g.beginPath();
  g.arc(225, 225, 225, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = '#000';
  g.fillRect(0, 0, 450, 450);
  const v = values(now);
  for (const layer of face.layers) {
    if (layer.show === (ambient ? 'normal' : 'ambient')) continue;
    const x = layer.moveX ? layer.moveX.run(v) : layer.x;
    const y = layer.moveY ? layer.moveY.run(v) : layer.y;
    g.save();
    if (layer.image) {
      const px = x + layer.width * layer.pivotX;
      const py = y + layer.height * layer.pivotY;
      g.translate(px, py);
      if (layer.rotate) g.rotate((layer.rotate.run(v) * Math.PI) / 180);
      g.drawImage(images.get(layer.image), x - px, y - py, layer.width, layer.height);
    } else if (layer.digitFont) {
      const font = face.fonts.find((f) => f.name === layer.digitFont);
      const glyphs = [...textOf(layer.text, now)].map((c) => font.characters.find((f) => f.character === c)).filter(Boolean);
      const widths = glyphs.map((c) => (c.width * layer.size) / c.height);
      let left = x + (layer.width - widths.reduce((a, b) => a + b, 0)) / 2;
      glyphs.forEach((c, i) => {
        g.drawImage(images.get(c.file), left, y + (layer.height - layer.size) / 2, widths[i], layer.size);
        left += widths[i];
      });
    } else {
      g.fillStyle = layer.color;
      g.font = `700 ${layer.size}px Roboto, system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(textOf(layer.text, now), x + layer.width / 2, y + layer.height / 2);
    }
    g.restore();
  }
  g.restore();
}

// ---------- Watch face XML ----------

export const slotName = (index) => `l${String(index).padStart(2, '0')}`;

export function packXml(face) {
  const resource = (file) => slotName(face.files.indexOf(file));
  const int = Math.round;

  const fonts = face.fonts.map((font) => `        <BitmapFont name="${font.name}">
${font.characters.map((c) => `            <Character name="${c.character}" resource="${resource(c.file)}" width="${c.width}" height="${c.height}" />`).join('\n')}
        </BitmapFont>`).join('\n');

  const layers = face.layers.map((layer) => {
    const box = `x="${int(layer.x)}" y="${int(layer.y)}" width="${int(layer.width)}" height="${int(layer.height)}"`;
    const hidden = layer.show === 'ambient' ? ' alpha="0"' : '';
    const variant = layer.show === 'always' ? ''
      : `\n            <Variant mode="AMBIENT" target="alpha" value="${layer.show === 'ambient' ? 255 : 0}" />`;
    const moves = [['rotate', 'angle'], ['moveX', 'x'], ['moveY', 'y']]
      .filter(([key]) => layer[key])
      .map(([key, target]) => `\n            <Transform target="${target}" value="${layer[key].source}" />`).join('');
    if (layer.image) {
      return `        <PartImage ${box} pivotX="${layer.pivotX}" pivotY="${layer.pivotY}"${hidden}>${variant}${moves}
            <Image resource="${resource(layer.image)}" />
        </PartImage>`;
    }
    const fields = layer.text.filter((p) => p.field);
    const content = fields.length
      ? `<Template>${layer.text.map((p) => p.literal ?? '%s').join('')}${fields.map((p) => `<Parameter expression="[${FIELDS[p.field][0]}]" />`).join('')}</Template>`
      : layer.text.map((p) => p.literal).join('');
    const upper = layer.text.some((p) => p.field === 'WEEKDAY' || p.field === 'MONTH');
    const styled = layer.digitFont
      ? `<BitmapFont family="${layer.digitFont}" size="${int(layer.size)}">${upper ? `<Upper>${content}</Upper>` : content}</BitmapFont>`
      : `<Font family="SYNC_TO_DEVICE" size="${int(layer.size)}" weight="BOLD" color="#ff${layer.color.slice(1)}">${upper ? `<Upper>${content}</Upper>` : content}</Font>`;
    return `        <PartText ${box}${hidden}>${variant}
            <Text align="CENTER">${styled}</Text>
        </PartText>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<WatchFace width="450" height="450">
    <Metadata key="CLOCK_TYPE" value="DIGITAL" />
    <Metadata key="PREVIEW_TIME" value="10:08:32" />
${fonts ? `    <BitmapFonts>\n${fonts}\n    </BitmapFonts>\n` : ''}    <Scene backgroundColor="#ff000000">
${layers}
    </Scene>
</WatchFace>
`;
}
