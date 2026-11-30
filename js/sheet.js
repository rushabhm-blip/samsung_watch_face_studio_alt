// Cuts a "character sheet" picture (characters on one plain background color,
// in rows) into separate transparent characters.

const DIGITS = '0123456789';
const LETTERS = 'ADEFHIMNORSTUW'; // everything SUN to SAT needs

/** One message that asks Gemini for every picture the website can use. */
export const ALL_PROMPT = `Look at this watch face design. I am rebuilding it as a real smartwatch face, so create the separate images below. Make each one a separate, HIGH RESOLUTION image (at least 1024 pixels on its shortest side), sharp and clean, with no labels, captions, watermarks or blur.

IMAGE 1 - Clean dial: the same dial as a square image with exactly the same framing, size and alignment. Remove all hands with their tails, shadows and center cap, the weekday and date text, and any digital time digits. Keep date windows and time displays in place but empty. Do NOT remove or redraw the printed hour numbers, minute numbers, tick marks, logo, other lettering, rings or bezel. Continue the dial behind removed parts so no trace remains.

IMAGE 2 - Hands (skip if the watch has no hands): the hour, minute and second hands in exactly their style and colors, side by side in this order from left to right: hour, minute, second. Each points straight up and includes its tail and round center hub. Wide empty space between them. Flat pure magenta (#FF00FF) background.

IMAGE 3 - Digits (skip if the watch shows no date and no digital time): 0 1 2 3 4 5 on the first row and 6 7 8 9 : on the second row, in exactly the lettering style and color of the dial's date or time. Every character separate, with wide empty space between characters and between rows. Flat pure magenta (#FF00FF) background.

IMAGE 4 - Day letters (skip if the watch shows no weekday): capital letters A D E F H I M on the first row and N O R S T U W on the second row, in exactly the lettering style and color of the weekday text. Every letter separate, with wide empty space between letters and between rows. Flat pure magenta (#FF00FF) background.

Do not draw anything else on the magenta images.`;

/** Whether a picture sits on the magenta background used for parts. */
export function isPartSheet(pixels, width, height) {
  const corners = [0, width - 1, (height - 1) * width, height * width - 1];
  const magenta = corners.filter((i) => {
    const [r, g, b] = [pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]];
    return r > 170 && b > 170 && g < 110;
  });
  return magenta.length >= 3;
}

/** Makes the background color (taken from the corners) transparent, in place. */
export function removeBackground(pixels, width, height) {
  const corners = [0, width - 1, (height - 1) * width, height * width - 1];
  // The middle value of the four corners ignores one corner with a mark on it.
  const key = [0, 1, 2].map((c) => corners.map((i) => pixels[i * 4 + c]).sort((a, b) => a - b)[2]);
  for (let i = 0; i < pixels.length; i += 4) {
    const distance = Math.max(...key.map((v, c) => Math.abs(pixels[i + c] - v)));
    const alpha = Math.min(1, Math.max(0, (distance - 40) / 100));
    if (alpha > 0 && alpha < 1) {
      // Edge pixels are a blend: take the background color back out of them.
      for (let c = 0; c < 3; c++) pixels[i + c] = (pixels[i + c] - key[c] * (1 - alpha)) / alpha;
    }
    pixels[i + 3] = Math.round(alpha * pixels[i + 3]);
  }
}

// Stretches of consecutive "used" positions, ignoring specks.
function runs(used, minimumGap) {
  const found = [];
  for (let i = 0; i < used.length; i++) {
    if (!used[i]) continue;
    const last = found.at(-1);
    if (last && i - last.end <= minimumGap) last.end = i + 1;
    else found.push({ start: i, end: i + 1 });
  }
  return found;
}

/** Rows of character boxes, top to bottom and left to right. */
export function findCharacters(pixels, width, height) {
  const solid = (x, y) => pixels[(y * width + x) * 4 + 3] > 100;
  const usedRows = Array.from({ length: height }, (_, y) => {
    let count = 0;
    for (let x = 0; x < width; x++) if (solid(x, y)) count++;
    return count > 1;
  });
  const bands = runs(usedRows, Math.round(height * 0.01));
  const tallest = Math.max(0, ...bands.map((b) => b.end - b.start));
  return bands.filter((b) => b.end - b.start > tallest * 0.4).map((band) => {
    const columns = Array.from({ length: width }, (_, x) => {
      for (let y = band.start; y < band.end; y++) if (solid(x, y)) return true;
      return false;
    });
    return runs(columns, 1)
      .filter((run) => run.end - run.start > (band.end - band.start) * 0.05)
      .map((run) => ({ x: run.start, y: band.start, width: run.end - run.start, height: band.end - band.start }));
  });
}

/**
 * Names the boxes by reading order, however many rows they are in.
 * @param {'digits'|'letters'} kind
 * @returns {Record<string, object>} box per character
 */
export function nameCharacters(rows, kind) {
  const boxes = rows.flat();
  const options = kind === 'digits' ? [`${DIGITS}:`, DIGITS] : [LETTERS];
  const text = options.find((t) => t.length === boxes.length);
  if (!text) {
    const expected = kind === 'digits' ? '11 (0 to 9 and :)' : '14 letters';
    throw new Error(`Found ${boxes.length} characters, expected ${expected}. The background must be flat, with space between characters.`);
  }
  return Object.fromEntries([...text].map((character, i) => [character, boxes[i]]));
}

// Where a hand turns: the middle of its round hub, found as an unusually wide
// part in the lower half. A hand without one turns a little above its end.
function pivotOf(pixels, width, box) {
  const spans = [];
  for (let y = box.y; y < box.y + box.height; y++) {
    let first = -1;
    let last = -1;
    for (let x = box.x; x < box.x + box.width; x++) {
      if (pixels[(y * width + x) * 4 + 3] <= 100) continue;
      if (first < 0) first = x;
      last = x;
    }
    spans.push(first < 0 ? { size: 0, middle: box.width / 2 } : { size: last - first + 1, middle: (first + last + 1) / 2 - box.x });
  }
  const sizes = spans.map((s) => s.size).sort((a, b) => a - b);
  const usual = sizes[sizes.length >> 1];
  const from = Math.floor(box.height * 0.45);
  const widest = Math.max(...spans.slice(from).map((s) => s.size));
  if (widest >= usual * 1.6) {
    const rows = spans.map((s, y) => y).filter((y) => y >= from && spans[y].size >= widest * 0.9);
    const y = rows[rows.length >> 1];
    return { pivotX: spans[y].middle, pivotY: y + 0.5 };
  }
  const y = Math.floor(box.height * 0.82);
  return { pivotX: spans[y].middle, pivotY: y };
}

/** Finds the hour, minute and second hand, side by side in that order. */
export function findHandParts(pixels, width, height) {
  const solid = (x, y) => pixels[(y * width + x) * 4 + 3] > 100;
  const columns = Array.from({ length: width }, (_, x) => {
    for (let y = 0; y < height; y++) if (solid(x, y)) return true;
    return false;
  });
  const found = runs(columns, 3).filter((run) => run.end - run.start >= Math.max(3, width * 0.004));
  if (found.length !== 3) {
    throw new Error(`Found ${found.length} shapes, expected 3 hands side by side on a flat background.`);
  }
  return Object.fromEntries(['hour', 'min', 'sec'].map((kind, i) => {
    const { start, end } = found[i];
    const rows = Array.from({ length: height }, (_, y) => {
      for (let x = start; x < end; x++) if (solid(x, y)) return true;
      return false;
    });
    const top = rows.indexOf(true);
    const box = { x: start, y: top, width: end - start, height: rows.lastIndexOf(true) + 1 - top };
    return [kind, { ...box, ...pivotOf(pixels, width, box) }];
  }));
}

/** Whether a set of characters can show this kind of live text. */
export function covers(characters, kind) {
  const needed = { time: `${DIGITS}:`, day: DIGITS, weekday: LETTERS }[kind];
  return Boolean(characters) && [...needed].every((c) => characters[c]);
}
