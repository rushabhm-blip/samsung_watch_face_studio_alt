import { buildApk, createSigningKey, cleanName } from './apk.js';
import { KINDS, drawElement, faceXml, unitWidth } from './elements.js';
import { ALL_PROMPT, isPartSheet, removeBackground, findCharacters, nameCharacters, findHandParts, covers } from './sheet.js';
import { unzip, checkFace, drawFace, packXml, slotName } from './pack.js';

const SIZE = 450;
const C = SIZE / 2;
const EXPORT = 480; // pixels saved for the watch; the layout stays ${SIZE} units
const PROMPT = `Edit this watch face image. Make only these removals:
1. All rotating hands (hour, minute, second), including their tails, shadows and center cap.
2. The weekday and date text inside the date window. Keep the window itself, empty.
3. If there is a digital time readout, erase only its digits and keep its background.

Do NOT remove or redraw the hour numbers, minute numbers, 24-hour numbers, tick marks, brand name, other lettering, rings or bezel. They are printed on the dial and never move.

Where something was removed, continue the dial behind it so no trace or shadow remains. At the center, leave a plain, clean dial.

Output the same square image with the same size, position, alignment, colors and sharpness. Change nothing else.`;
const STEPS = [
  ['Your picture,<br>on your wrist', 'Start with a watch dial you love.'],
  ['Get the pictures', 'Gemini makes them, you upload them all.'],
  ['Make it tick', 'Choose what moves. Drag text into place.'],
  ['Ready to wear', 'Name it and download.'],
];

const $ = (id) => document.getElementById(id);
const canvas = $('face');
const ctx = canvas.getContext('2d');

const dial = { image: null, x: 0, y: 0 };
let step = 1;
let pack = null; // an uploaded face package: {face, images}
// Simulated clock: a starting moment, when it was set, and how fast it runs.
const sim = { base: Date.now(), real: Date.now(), speed: 1, live: true };
const simNow = () => (sim.live ? new Date() : new Date(sim.base + (Date.now() - sim.real) * sim.speed));
function setSim(base, speed = sim.speed) {
  Object.assign(sim, { base, real: Date.now(), speed, live: false });
}
let cleaned = null; // the picture Gemini returned, if any
let cleanedSource = null; // the same at full resolution, for the download
let font = null; // characters cut from a sheet, in the dial's own lettering
let customHands = null; // hands cut from a picture
let shareFile = null; // prepared ahead: sharing must start directly from the tap
// Live text: where it sits, and which kinds are switched on.
const elements = {
  time: { x: 225, y: 305, size: 64, color: '#ffffff' },
  weekday: { x: 295, y: 225, size: 28, color: '#ffffff' },
  day: { x: 355, y: 225, size: 28, color: '#ffffff' },
};
const enabled = new Set(['hands']);
let picked = null; // the live text being adjusted
let fitting = false; // waiting for a tap on the window the picked text belongs in
const LABELS = { time: 'time', weekday: 'day', day: 'date' };
const liveElements = () => Object.fromEntries(
  Object.keys(KINDS).filter((kind) => enabled.has(kind)).map((kind) => [kind, elements[kind]]));

function layer(size = SIZE) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

const original = layer(); // the picture as fitted in step 1
const background = () => cleaned ?? original;

// ---------- Drawing ----------

function clipToDial(g) {
  g.beginPath();
  g.arc(C, C, C, 0, Math.PI * 2);
  g.clip();
}

function drawOriginal(target = original) {
  const g = target.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, target.width, target.height);
  g.save();
  g.scale(target.width / SIZE, target.width / SIZE);
  clipToDial(g);
  g.fillStyle = '#000';
  g.fillRect(0, 0, SIZE, SIZE);
  if (dial.image) {
    const { width, height } = dial.image;
    const scale = (SIZE / Math.min(width, height)) * Number($('zoom').value);
    g.imageSmoothingQuality = 'high';
    g.drawImage(dial.image, C - (width * scale) / 2 + dial.x, C - (height * scale) / 2 + dial.y,
      width * scale, height * scale);
  }
  g.restore();
}

// A picture from Gemini, center-cropped to a square in case its shape changed.
function drawCleaned(target) {
  const g = target.getContext('2d');
  g.save();
  g.scale(target.width / SIZE, target.width / SIZE);
  clipToDial(g);
  g.imageSmoothingQuality = 'high';
  const side = Math.min(cleanedSource.width, cleanedSource.height);
  g.drawImage(cleanedSource, (cleanedSource.width - side) / 2, (cleanedSource.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  g.restore();
  return target;
}

function exportDial() {
  const target = layer(EXPORT);
  if (cleanedSource) return drawCleaned(target);
  drawOriginal(target);
  return target;
}

function drawHand(kind, size = SIZE) {
  const c = layer(size);
  const g = c.getContext('2d');
  g.scale(size / SIZE, size / SIZE);
  if (customHands) {
    const hand = customHands[kind];
    const scale = hand.length / (hand.pivot * hand.height); // length runs from pivot to tip
    g.imageSmoothingQuality = 'high';
    g.drawImage(hand.image, C - hand.pivotX * scale, C - hand.length, hand.width * scale, hand.height * scale);
    return c;
  }
  const style = document.querySelector('[name="style"]:checked').value;
  const isSecond = kind === 'sec';
  const length = { hour: 120, min: 175, sec: 195 }[kind];
  const width = isSecond ? 3 : { baton: 1, sword: 1.6, needle: 0.5 }[style] * (kind === 'hour' ? 12 : 8);
  const tail = isSecond ? 45 : 20;
  g.fillStyle = $(isSecond ? 'secondColor' : 'handColor').value;
  g.shadowColor = 'rgba(0,0,0,.5)';
  g.shadowBlur = (5 * size) / SIZE; // shadows ignore the scale
  g.beginPath();
  if (style === 'sword' && !isSecond) {
    g.moveTo(C - width / 2, C + tail);
    g.lineTo(C - width / 2, C - length * 0.75);
    g.lineTo(C, C - length);
    g.lineTo(C + width / 2, C - length * 0.75);
    g.lineTo(C + width / 2, C + tail);
    g.closePath();
  } else {
    g.roundRect(C - width / 2, C - length, width, length + tail, width / 2);
  }
  g.fill();
  g.beginPath();
  g.arc(C, C, { hour: 13, min: 10, sec: 6 }[kind], 0, Math.PI * 2);
  g.fill();
  return c;
}

let hands;
const drawHands = () => { hands = { hour: drawHand('hour'), min: drawHand('min'), sec: drawHand('sec') }; };

// Draws the face the way the watch will at the given time.
function compose(g, now, ambient = false) {
  // Matches the watch layout: the dial dims and the second hand hides in always-on mode.
  g.fillStyle = '#000';
  g.fillRect(0, 0, SIZE, SIZE);
  g.globalAlpha = ambient ? 90 / 255 : 1;
  g.drawImage(background(), 0, 0);
  g.globalAlpha = 1;
  for (const [kind, element] of Object.entries(liveElements())) drawElement(g, kind, element, now, font);
  if (!enabled.has('hands')) return;
  const [h, m, s] = [now.getHours(), now.getMinutes(), now.getSeconds() + now.getMilliseconds() / 1000];
  const angles = { hour: (h % 12) * 30 + m * 0.5, min: m * 6 + s * 0.1, sec: s * 6 };
  for (const [kind, angle] of Object.entries(angles)) {
    if (ambient && kind === 'sec') continue;
    g.save();
    g.translate(C, C);
    g.rotate((angle * Math.PI) / 180);
    g.drawImage(hands[kind], -C, -C);
    g.restore();
  }
}

function tick() {
  ctx.clearRect(0, 0, SIZE, SIZE);
  const now = simNow();
  if (step >= 3) showSim(now);
  if (pack) {
    drawFace(ctx, pack.face, pack.images, now, $('aod').checked);
  } else if (step >= 3) {
    compose(ctx, now, $('aod').checked);
  } else if (dial.image) {
    ctx.drawImage(background(), 0, 0);
  }
  requestAnimationFrame(tick);
}

// ---------- Steps ----------

const say = (text = '') => { $('status').textContent = text; };

const added = () => ({
  dial: Boolean(cleaned),
  digits: covers(font, 'day'),
  letters: covers(font, 'weekday'),
  hands: Boolean(customHands),
});

function update() {
  for (const [part, present] of Object.entries(added())) {
    document.querySelector(`[data-chip="${part}"]`).classList.toggle('on', present);
  }
  $('drop').hidden = Boolean(dial.image || pack);
  document.body.classList.toggle('has-pack', Boolean(pack));
  document.body.classList.toggle('has-image', Boolean(dial.image));
}

function go(next) {
  step = next;
  document.body.dataset.step = step;
  $('title').innerHTML = STEPS[step - 1][0]; // fixed text from STEPS only
  $('subtitle').textContent = STEPS[step - 1][1];
  [...$('progress').children].forEach((dot, i) => {
    dot.className = i + 1 === step ? 'now' : i + 1 < step ? 'done' : '';
  });
  say();
  update();
  if (step === 2 || step === 3) prepareShare();
  if (step === 3) { showTools(); autoPlace(); } // parts added in step 2 change what is adjustable
  $('promptText').hidden = true;
  scrollTo(0, 0);
}

for (const button of document.querySelectorAll('.next')) button.addEventListener('click', () => go(step + 1));
$('back').addEventListener('click', () => {
  if (pack) closePack();
  else go(Math.max(1, step - 1));
});

// ---------- Step 1: picture ----------

async function loadImage(file) {
  try {
    return await createImageBitmap(file);
  } catch {
    return null;
  }
}

// Moving the picture would no longer match Gemini's result, so that is cleared.
function refit() {
  cleaned = cleanedSource = null;
  drawOriginal();
  update();
}

async function choose(file) {
  const image = file && (await loadImage(file));
  if (!image) {
    if (file) say('That file could not be read. Try a PNG or JPG.');
    return;
  }
  Object.assign(dial, { image, x: 0, y: 0 });
  $('zoom').value = 1;
  clearParts();
  refit();
  // How many picture pixels end up across the watch face.
  say(Math.min(image.width, image.height) < EXPORT
    ? 'This picture is small and may look soft on the watch.'
    : 'Drag and zoom until the dial fills the circle.');
}

$('dialFile').addEventListener('change', (e) => {
  choose(e.target.files[0]);
  e.target.value = '';
});
$('change').addEventListener('click', () => $('dialFile').click());
for (const type of ['dragover', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') choose(e.dataTransfer.files[0]);
  });
}
$('zoom').addEventListener('input', refit);

// ---------- Face packages ----------

// Turns one solid color (for AI tools that cannot make transparency) see-through.
function removeColor(canvas, hex) {
  const g = canvas.getContext('2d');
  const data = g.getImageData(0, 0, canvas.width, canvas.height);
  const key = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < data.data.length; i += 4) {
    const distance = Math.max(...key.map((v, c) => Math.abs(data.data[i + c] - v)));
    if (distance < 90) data.data[i + 3] = Math.min(data.data[i + 3], Math.max(0, (distance - 40) * 5));
  }
  g.putImageData(data, 0, 0);
}

async function openPack(file) {
  if (file.size > 30 * 1024 * 1024) throw new Error('The zip is larger than 30 MB.');
  const files = await unzip(new Uint8Array(await file.arrayBuffer()));
  if (!files.has('face.json')) throw new Error('The zip has no face.json.');
  let json;
  try {
    json = JSON.parse(new TextDecoder().decode(files.get('face.json')));
  } catch {
    throw new Error('face.json is not valid JSON.');
  }
  const images = new Map();
  for (const [name, bytes] of files) {
    if (!/\.(png|webp|jpe?g)$/i.test(name)) continue;
    const bitmap = await loadImage(new Blob([bytes]));
    if (!bitmap) throw new Error(`${name} is not a readable image.`);
    if (bitmap.width > 4096 || bitmap.height > 4096) throw new Error(`${name} is larger than 4096 pixels.`);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    if (/^#[0-9a-f]{6}$/i.test(json.removeColor)) removeColor(canvas, json.removeColor);
    images.set(name, canvas);
  }
  return { face: checkFace(json, images), images };
}

function closePack() {
  pack = null;
  go(1);
}

async function choosePack(file) {
  say('Opening…');
  try {
    pack = await openPack(file);
    $('name').value = cleanName(pack.face.name);
    showCommand();
    go(4);
  } catch (error) {
    say(error.message);
  }
}

$('packFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) choosePack(file);
});

// Ready-made faces listed in samples/index.json.
fetch('samples/index.json').then((r) => (r.ok ? r.json() : [])).then((faces) => {
  for (const face of faces) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gallery-item';
    const picture = document.createElement('img');
    picture.src = `samples/${face.file}.png`;
    picture.alt = '';
    const name = document.createElement('b');
    name.textContent = face.name;
    const about = document.createElement('small');
    about.textContent = face.about;
    button.append(picture, name, about);
    button.addEventListener('click', async () => {
      try {
        const response = await fetch(`samples/${face.file}.zip`);
        if (!response.ok) throw new Error('That face could not be loaded.');
        await choosePack(new File([await response.blob()], `${face.file}.zip`));
      } catch (error) {
        say(error.message);
      }
    });
    $('gallery').append(button);
  }
}).catch(() => {});

// ---------- Simulator ----------

const pad2 = (n) => String(n).padStart(2, '0');
let shown = '';
function showSim(now) {
  const label = `${pad2(now.getHours())}:${pad2(now.getMinutes())}  ·  ${now.toLocaleDateString('en-US',
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`;
  if (label === shown) return;
  shown = label;
  $('simLabel').textContent = label;
  if (document.activeElement !== $('simTime')) $('simTime').value = now.getHours() * 60 + now.getMinutes();
  if (document.activeElement !== $('simDate')) {
    $('simDate').value = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }
}

// Moving away from the real time: Live is no longer selected, so it can be chosen again.
const leaveLive = () => { document.querySelector('[name="speed"][value="live"]').checked = false; };

for (const radio of document.querySelectorAll('[name="speed"]')) {
  radio.addEventListener('change', () => {
    if (radio.value === 'live') sim.live = true;
    else setSim(simNow().getTime(), Number(radio.value));
  });
}

// Choosing a time or date stops the clock there, so it can be looked at.
$('simTime').addEventListener('input', () => {
  const value = Number($('simTime').value);
  const at = simNow();
  at.setHours(Math.floor(value / 60), value % 60, 0, 0);
  setSim(at.getTime(), sim.live ? 1 : sim.speed);
  leaveLive();
});
$('simDate').addEventListener('change', () => {
  const [y, m, d] = $('simDate').value.split('-').map(Number);
  if (!y) return;
  const at = simNow();
  at.setFullYear(y, m - 1, d);
  setSim(at.getTime(), sim.live ? 1 : sim.speed);
  leaveLive();
});

let guide = '';
fetch('FACE_PACKAGE.md').then((r) => (r.ok ? r.text() : '')).then((text) => { guide = text; });
$('copyGuide').addEventListener('click', async () => {
  if (!guide) {
    say('The instructions could not be loaded.');
    return;
  }
  try {
    await navigator.clipboard.writeText(guide);
    say('Copied. Paste into your AI tool and attach your design.');
  } catch {
    $('guideText').value = guide;
    $('guideText').hidden = false;
    $('guideText').select();
    say('Copy the text below.');
  }
});

// ---------- Dragging the picture in step 1 ----------

function onFace(e) {
  const box = canvas.getBoundingClientRect();
  return [((e.clientX - box.left) / box.width) * SIZE, ((e.clientY - box.top) / box.height) * SIZE];
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (fitting && step === 3) {
    fitting = false;
    fitInto(picked, onFace(e));
    return;
  }
  if (pack || !dial.image || (step !== 1 && !(step === 3 && picked))) return;
  const point = onFace(e);
  if (step === 3) {
    // Pick up whichever live text is closest to the finger.
    const distance = (kind) => Math.hypot(elements[kind].x - point[0], elements[kind].y - point[1]);
    const nearest = Object.keys(liveElements()).sort((a, b) => distance(a) - distance(b))[0];
    if (distance(nearest) < 60) pick(nearest);
  }
  canvas.setPointerCapture(e.pointerId);
  drag = point;
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const point = onFace(e);
  const target = step === 1 ? dial : elements[picked];
  target.x += point[0] - drag[0];
  target.y += point[1] - drag[1];
  drag = point;
  if (step === 1) refit();
  else {
    delete target.box; // placed by hand now
    target.moved = true;
    target.x = Math.min(SIZE, Math.max(0, target.x));
    target.y = Math.min(SIZE, Math.max(0, target.y));
  }
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { drag = null; });

// ---------- Step 2: Gemini ----------

function prepareShare() {
  shareFile = null;
  const large = document.createElement('canvas');
  large.width = large.height = 1024;
  large.getContext('2d').drawImage(original, 0, 0, 1024, 1024);
  large.toBlob((blob) => { shareFile = new File([blob], 'watch_dial.png', { type: 'image/png' }); }, 'image/png');
}

// Phones can hand the picture straight to an app. Computers mostly cannot.
const canShare = () => matchMedia('(pointer: coarse)').matches
  && Boolean(navigator.canShare?.({ files: [shareFile] }));

function showPrompt(prompt) {
  $('promptText').value = prompt;
  $('promptText').hidden = false;
}

async function sendToGemini(prompt) {
  if (!shareFile) return;
  // The message is also copied, in case the Gemini app drops it while sharing.
  const copied = (navigator.clipboard?.writeText(prompt) ?? Promise.reject(new Error('no clipboard')))
    .then(() => true, () => { showPrompt(prompt); return false; });
  if (canShare()) {
    try {
      await navigator.share({ files: [shareFile], text: prompt });
      say((await copied)
        ? 'Choose Gemini. If the message is empty, paste. Save its picture, then upload it here.'
        : 'Choose Gemini. If the message is empty, copy it below. Then upload its picture here.');
    } catch (error) {
      if (error.name !== 'AbortError') say('Sharing did not work on this device.');
    }
    return;
  }
  download(shareFile, shareFile.name);
  window.open('https://gemini.google.com/app', '_blank', 'noopener');
  say((await copied)
    ? 'Picture saved and message copied. Attach and paste in Gemini, then upload its result here.'
    : 'Picture saved. Attach it in Gemini with the message below, then upload its result here.');
}

// A picture on a flat background, with that background made see-through.
function cutOut(image) {
  const sheet = document.createElement('canvas');
  sheet.width = image.width;
  sheet.height = image.height;
  const g = sheet.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  const data = g.getImageData(0, 0, sheet.width, sheet.height);
  removeBackground(data.data, sheet.width, sheet.height);
  g.putImageData(data, 0, 0);
  return { sheet, pixels: data.data };
}

function crop(sheet, box) {
  const c = document.createElement('canvas');
  c.width = box.width;
  c.height = box.height;
  c.getContext('2d').drawImage(sheet, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  return c;
}

// One entry per part: takes the uploaded picture and returns what to tell the user.
const addPart = {
  dial(image) {
    cleanedSource = image;
    cleaned = drawCleaned(layer());
    for (const e of Object.values(elements)) { delete e.box; delete e.moved; }
    return Math.min(image.width, image.height) < EXPORT
      ? 'Dial added, but it is small and may look soft.'
      : 'Dial added. Check its numbers and lettering.';
  },
  digits: (image) => addCharacters(image, 'digits'),
  letters: (image) => addCharacters(image, 'letters'),
  hands(image) {
    const { sheet, pixels } = cutOut(image);
    const found = findHandParts(pixels, sheet.width, sheet.height);
    const length = { hour: 120, min: 175, sec: 195 };
    customHands = Object.fromEntries(Object.entries(found).map(([kind, box]) => [kind, {
      image: crop(sheet, box), width: box.width, height: box.height,
      pivotX: box.pivotX, pivot: box.pivotY / box.height, length: length[kind],
    }]));
    enabled.add('hands');
    document.querySelector('[data-part="hands"]').checked = true;
    drawHands();
    showTools();
    return found.min.height < 200
      ? 'Hands added, but they are small and may look soft.'
      : 'Hands added. Check length and pivot in the next step.';
  },
};

function addCharacters(image, kind) {
  const { sheet, pixels } = cutOut(image);
  const boxes = nameCharacters(findCharacters(pixels, sheet.width, sheet.height), kind);
  const characters = Object.fromEntries(Object.entries(boxes).map(([character, box]) =>
    [character, { image: crop(sheet, box), width: box.width, height: box.height }]));
  font = { ...font, ...characters };
  const short = Math.min(...Object.entries(characters).filter(([c]) => c !== ':').map(([, c]) => c.height)) < 80;
  return short ? 'Characters added, but they are small and may look soft.' : 'Characters added.';
}

// Shows what was cut out, so a bad result is noticed before downloading.
function showParts() {
  const items = [...Object.values(font ?? {}), ...Object.values(customHands ?? {})];
  const preview = $('sheetPreview');
  preview.hidden = !items.length;
  if (!items.length) return;
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  const places = items.map((item) => {
    const height = item.pivot ? 120 : 40; // hands are shown taller
    const width = (item.width * height) / item.height;
    if (x + width > 600) { x = 0; y += rowHeight + 8; rowHeight = 0; }
    const place = [x, y, width, height];
    x += width + 8;
    rowHeight = Math.max(rowHeight, height);
    return place;
  });
  preview.width = 600;
  preview.height = y + rowHeight;
  const g = preview.getContext('2d');
  places.forEach((place, i) => g.drawImage(items[i].image, ...place));
}

const removePart = {
  dial() { cleaned = cleanedSource = null; },
  digits() { dropCharacters(/[0-9:]/); },
  letters() { dropCharacters(/[A-Z]/); },
  hands() { customHands = null; drawHands(); showTools(); },
};

function dropCharacters(pattern) {
  const kept = Object.entries(font ?? {}).filter(([c]) => !pattern.test(c));
  font = kept.length ? Object.fromEntries(kept) : null;
}

function clearParts() {
  for (const e of Object.values(elements)) { delete e.box; delete e.moved; }
  cleaned = cleanedSource = font = customHands = null;
  drawHands();
  showTools();
  showParts();
}

// Works out which part a picture is: the dial has a normal background, the
// others sit on magenta and differ in how many shapes they hold.
function addAnyPart(image) {
  const probe = document.createElement('canvas');
  probe.width = image.width;
  probe.height = image.height;
  const g = probe.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  if (!isPartSheet(g.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height)) {
    return ['dial', addPart.dial(image)];
  }
  const { sheet, pixels } = cutOut(image);
  const count = findCharacters(pixels, sheet.width, sheet.height).flat().length;
  if (count === 10 || count === 11) return ['digits', addPart.digits(image)];
  if (count === 14) return ['letters', addPart.letters(image)];
  try {
    return ['hands', addPart.hands(image)];
  } catch {
    throw new Error(`found ${count} shapes, so it could not be matched to hands, digits or letters`);
  }
}

$('askAll').addEventListener('click', () => sendToGemini(ALL_PROMPT));

$('partFiles').addEventListener('change', async () => {
  const chosen = [...$('partFiles').files];
  $('partFiles').value = '';
  if (!chosen.length) return;
  const names = { dial: 'dial', hands: 'hands', digits: 'digits', letters: 'day letters' };
  const done = [];
  const problems = [];
  let soft = false;
  for (const file of chosen) {
    try {
      const image = await loadImage(file);
      if (!image) throw new Error('it could not be read');
      if (image.width * image.height > 16e6) throw new Error('it is larger than 4000 x 4000');
      const [part, message] = addAnyPart(image);
      done.push(names[part]);
      soft ||= /soft/.test(message);
    } catch (error) {
      problems.push(`${file.name}: ${error.message}`);
    }
  }
  $('promptText').hidden = true;
  showParts();
  update();
  say([
    done.length ? `Added: ${done.join(', ')}.` : '',
    soft ? 'Some pictures are small and may look soft. Ask Gemini for higher resolution.' : '',
    ...problems,
  ].filter(Boolean).join(' '));
});

$('clearParts').addEventListener('click', () => {
  clearParts();
  update();
  say();
});

// ---------- Step 3: what moves ----------

function pick(kind) {
  picked = kind;
  fitting = false;
  if (!kind) return;
  document.querySelector(`[name="picked"][value="${kind}"]`).checked = true;
  $('textSize').value = elements[kind].size;
  $('textColor').value = elements[kind].color;
  $('textColor').disabled = covers(font, kind);
}

function showTools() {
  const live = Object.keys(liveElements());
  $('elementTools').hidden = !live.length;
  $('handTools').hidden = !enabled.has('hands');
  $('customHands').hidden = !customHands;
  $('builtinHands').hidden = Boolean(customHands);
  pickHand();
  for (const radio of document.querySelectorAll('[name="picked"]')) {
    radio.parentElement.hidden = !enabled.has(radio.value);
  }
  pick(live.includes(picked) ? picked : live[0] ?? null);
  document.body.classList.toggle('moving-text', Boolean(picked));
}

for (const box of document.querySelectorAll('[data-part]')) {
  box.addEventListener('change', () => {
    if (box.checked) enabled.add(box.dataset.part);
    else enabled.delete(box.dataset.part);
    if (box.checked && KINDS[box.dataset.part]) picked = box.dataset.part;
    showTools();
    if (box.checked) autoPlace();
  });
}
for (const radio of document.querySelectorAll('[name="picked"]')) {
  radio.addEventListener('change', () => pick(radio.value));
}
$('textSize').addEventListener('input', () => {
  elements[picked].size = Number($('textSize').value);
  delete elements[picked].box;
});

// The empty window under a tap: the connected area of the same color.
function windowAt([px, py]) {
  const data = background().getContext('2d').getImageData(0, 0, SIZE, SIZE).data;
  const start = Math.round(py) * SIZE + Math.round(px);
  const seed = [0, 1, 2].map((c) => data[start * 4 + c]);
  const seen = new Uint8Array(SIZE * SIZE);
  const stack = [start];
  let [left, top, right, bottom, count] = [SIZE, SIZE, 0, 0, 0];
  while (stack.length) {
    const i = stack.pop();
    if (seen[i]) continue;
    seen[i] = 1;
    if (Math.max(...seed.map((v, c) => Math.abs(data[i * 4 + c] - v))) > 40) continue;
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
    if (++count > SIZE * SIZE * 0.15) return null; // that is the dial, not a window
    if (x > 0) stack.push(i - 1);
    if (x < SIZE - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - SIZE);
    if (y < SIZE - 1) stack.push(i + SIZE);
  }
  if (count < 40) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

const sameBox = (a, b) => a && b && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 3);

// Sizes and centers text in a window. Day and date share one window when both are put in it.
function fitInto(kind, point) {
  const box = windowAt(point);
  if (!box) {
    Object.assign(elements[kind], { x: point[0], y: point[1], moved: true });
    delete elements[kind].box;
    pick(kind);
    say(`No clear window there, so the ${LABELS[kind]} was centered on your tap. Adjust its size if needed.`);
    return;
  }
  placeIn(kind, box);
}

function placeIn(kind, box, quiet = false) {
  const other = { weekday: 'day', day: 'weekday' }[kind];
  // When placing automatically, each kind is put in its own spot unless told otherwise.
  const together = other && enabled.has(other) && sameBox(elements[other].box, box) && !(quiet && !elements[other].moved && kind === 'weekday');
  const order = together ? ['weekday', 'day'] : [kind];
  const GAP = 0.3; // space between day and date, per unit of size
  const widths = order.map((k) => unitWidth(k, font));
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (order.length - 1);
  const size = Math.max(8, Math.min(110, box.height * 0.72, (box.width * 0.88) / total));
  let x = box.x + (box.width - size * total) / 2;
  order.forEach((k, i) => {
    Object.assign(elements[k], { x: x + (size * widths[i]) / 2, y: box.y + box.height / 2, size, box, moved: !quiet });
    x += size * (widths[i] + GAP);
  });
  if (quiet) return;
  pick(kind);
  say(together ? 'Day and date fitted together.' : `The ${LABELS[kind]} fits its window.`);
}

// Small, solid, wider-than-tall areas of one color: the dial's date windows.
function findWindows() {
  const data = background().getContext('2d').getImageData(0, 0, SIZE, SIZE).data;
  const seen = new Int32Array(SIZE * SIZE); // which area each pixel belongs to
  const found = [];
  let id = 0;
  for (let start = 0; start < SIZE * SIZE; start++) {
    if (seen[start]) continue;
    id++;
    const seed = [0, 1, 2].map((c) => data[start * 4 + c]);
    const stack = [start];
    let [left, top, right, bottom, count] = [SIZE, SIZE, 0, 0, 0];
    while (stack.length) {
      const i = stack.pop();
      if (seen[i]) continue;
      if (Math.max(...seed.map((v, c) => Math.abs(data[i * 4 + c] - v))) > 28) continue;
      seen[i] = id;
      count++;
      const x = i % SIZE;
      const y = (i - x) / SIZE;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (x > 0) stack.push(i - 1);
      if (x < SIZE - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - SIZE);
      if (y < SIZE - 1) stack.push(i + SIZE);
    }
    const box = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
    if (box.height < 12 || box.height > 90 || box.width < box.height * 0.6 || box.width > 220) continue;
    const fill = count / (box.width * box.height);
    // A window keeps a complete edge even when old text is left inside it,
    // so also check how much of the edge (just inside the outline) is this area.
    let edge = 0;
    let onEdge = 0;
    const check = (x, y) => { edge++; if (seen[y * SIZE + x] === id) onEdge++; };
    for (let x = left + 1; x < right; x++) { check(x, top + 1); check(x, bottom - 1); }
    for (let y = top + 1; y < bottom; y++) { check(left + 1, y); check(right - 1, y); }
    const edges = onEdge / edge;
    const fromCenter = Math.hypot(box.x + box.width / 2 - C, box.y + box.height / 2 - C);
    const light = (seed[0] * 299 + seed[1] * 587 + seed[2] * 114) / 1000;
    if ((fill > 0.5 || edges > 0.8) && fromCenter < C * 0.72) found.push({ ...box, fill, edges, light });
  }
  // How far each area's brightness is from the dial's usual brightness.
  const levels = [];
  for (let i = 0; i < data.length; i += 4 * 37) levels.push((data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000);
  levels.sort((a, b) => a - b);
  const usual = levels[levels.length >> 1];
  for (const w of found) w.contrast = Math.abs(w.light - usual);
  return found;
}

// Puts the day and date into the dial's window without a tap, when one is clear.
function autoPlace() {
  const wanted = ['weekday', 'day'].filter((k) => enabled.has(k) && !elements[k].moved);
  if (!wanted.length || !(cleaned || dial.image)) return;
  const all = findWindows();
  // A date window is a tidy box that stands out from the dial and is wider than tall.
  const tidy = all.filter((w) => (w.fill > 0.8 || w.edges > 0.9) && w.width >= w.height * 1.1);
  const score = (w) => w.width * w.height * (w.contrast > 60 ? 4 : 1);
  const main = tidy.sort((a, b) => score(b) - score(a))[0];
  if (!main) {
    // No window found: at least keep the day and date apart, next to each other.
    if (wanted.length === 2) {
      const [day, date] = [elements.weekday, elements.day];
      date.size = day.size;
      date.y = day.y;
      date.x = day.x + day.size * (unitWidth('weekday', font) / 2 + 0.3 + unitWidth('day', font) / 2);
    }
    say('The date window was not found. Drag the day and date into place, or use Fit into its window.');
    return;
  }
  const middle = (w) => w.y + w.height / 2;
  const gap = (w) => Math.min(Math.abs(w.x - (main.x + main.width)), Math.abs(main.x - (w.x + w.width)));
  // A second cell on the same line, right next to the main one.
  const beside = all.filter((w) => w !== main && Math.abs(middle(w) - middle(main)) < main.height / 2
    && w.height > main.height * 0.6 && w.height < main.height * 1.5 && gap(w) < Math.max(14, main.height * 0.6))
    .sort((a, b) => gap(a) - gap(b))[0];

  if (wanted.length === 1) {
    placeIn(wanted[0], main, true);
  } else if (beside) {
    // Day on the left, date on the right.
    const [first, second] = main.x < beside.x ? [main, beside] : [beside, main];
    placeIn('weekday', first, true);
    placeIn('day', second, true);
  } else if (main.width >= main.height * 2.6) {
    // One long window has room for both side by side.
    placeIn('weekday', main, true);
    placeIn('day', main, true);
  } else {
    // Only one cell was found. Use it for the part it suits, and put the other
    // right next to it, where the second cell of a day-date window usually is.
    const narrow = main.width < main.height * 1.6;
    const next = narrow
      ? { x: main.x - main.height * 2 - 2, y: main.y, width: main.height * 2, height: main.height }
      : { x: main.x + main.width + 2, y: main.y, width: main.height * 1.3, height: main.height };
    placeIn(narrow ? 'day' : 'weekday', main, true);
    placeIn(narrow ? 'weekday' : 'day', next, true);
  }
  say('Placed in the dial\'s window. If the day or date is off, use Fit into its window.');
}

$('fitWindow').addEventListener('click', () => {
  if (!picked) return;
  fitting = true;
  say(`Tap inside the empty window for the ${LABELS[picked]} on the preview.`);
});
$('textColor').addEventListener('input', () => { elements[picked].color = $('textColor').value; });

function pickHand() {
  if (!customHands) return;
  const hand = customHands[document.querySelector('[name="hand"]:checked').value];
  $('handLength').value = hand.length;
  $('handPivot').value = hand.pivot;
}

for (const radio of document.querySelectorAll('[name="hand"]')) radio.addEventListener('change', pickHand);
for (const [id, key] of [['handLength', 'length'], ['handPivot', 'pivot']]) {
  $(id).addEventListener('input', () => {
    customHands[document.querySelector('[name="hand"]:checked').value][key] = Number($(id).value);
    drawHands();
  });
}

for (const input of document.querySelectorAll('[name="style"], #handColor, #secondColor')) {
  input.addEventListener('input', drawHands);
}

// ---------- Step 4: download ----------

const fileName = () => `${cleanName($('name').value).toLowerCase().replace(/ /g, '_')}.apk`;
const showCommand = () => { $('installCommand').textContent = `adb install -r ${fileName()}`; };
$('name').addEventListener('input', showCommand);

// The signing key stays in IndexedDB so that new builds can update installed faces.
function keyStore(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('wfs-studio', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode);
      const request = action(tx.objectStore('keys'));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}

async function signingKey() {
  try {
    const saved = await keyStore('readonly', (s) => s.get('signing'));
    if (saved) return saved;
  } catch { /* storage blocked: fall through to a one-off key */ }
  const key = await createSigningKey();
  try { await keyStore('readwrite', (s) => s.put(key, 'signing')); } catch { /* not saved */ }
  return key;
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

async function loadTemplate() {
  const names = JSON.parse(new TextDecoder().decode(await fetchBytes('template/files.json')));
  return new Map(await Promise.all(names.map(async (n) => [n, await fetchBytes(`template/${n}`)])));
}

function resized(source, width, height) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

// Saves each custom character at the largest size it is shown.
async function fontForExport(images, live) {
  const sizes = Object.entries(live).filter(([kind]) => covers(font, kind)).map(([, e]) => e.size);
  if (!sizes.length) return null;
  const tallest = Math.ceil((Math.max(...sizes) * EXPORT) / SIZE);
  const out = {};
  for (const [i, [character, glyph]] of Object.entries(font).entries()) {
    const height = Math.min(glyph.height, tallest);
    const small = resized(glyph.image, (glyph.width * height) / glyph.height, height);
    images[slotName(i)] = await png(small);
    out[character] = { resource: slotName(i), width: small.width, height: small.height };
  }
  return out;
}

// Shrinks package images that are much larger than they are shown.
async function packForExport(images) {
  const k = EXPORT / SIZE;
  const shown = new Map(); // file -> largest scale at which it is needed
  const need = (file, scale) => shown.set(file, Math.max(shown.get(file) ?? 0, scale));
  for (const layer of pack.face.layers.filter((l) => l.image)) {
    const source = pack.images.get(layer.image);
    need(layer.image, Math.max((layer.width * k) / source.width, (layer.height * k) / source.height));
  }
  for (const f of pack.face.fonts) {
    const tallest = Math.max(0, ...pack.face.layers.filter((l) => l.digitFont === f.name).map((l) => l.size));
    for (const c of f.characters) need(c.file, tallest ? (tallest * k) / c.height : 1);
  }
  const sizes = new Map();
  for (const [i, file] of pack.face.files.entries()) {
    const source = pack.images.get(file);
    const scale = Math.min(1, shown.get(file) ?? 1);
    const out = scale < 1 ? resized(source, source.width * scale, source.height * scale) : source;
    sizes.set(file, { width: out.width, height: out.height });
    images[slotName(i)] = await png(out);
  }
  const fonts = pack.face.fonts.map((f) => ({ ...f, characters: f.characters.map((c) => ({ ...c, ...sizes.get(c.file) })) }));
  return { ...pack.face, fonts };
}

let lastApk = null;

// Hands the face to the WFS Studio phone app. Most browsers refuse to share APK
// files, so the app can also open the downloaded file itself.
$('sendWatch').addEventListener('click', async () => {
  if (lastApk && navigator.canShare?.({ files: [lastApk] })) {
    try {
      await navigator.share({ files: [lastApk] });
      say('Choose WFS Studio to send it to your watch.');
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  say('Open the WFS Studio phone app, tap Choose face file and pick the download.');
});

async function png(source) {
  const blob = await new Promise((resolve) => source.toBlob(resolve, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

$('build').addEventListener('click', async () => {
  $('build').disabled = true;
  say('Building…');
  try {
    const preview = layer();
    const sampleTime = new Date(2026, 0, 8, 10, 8, 32);
    let images;
    let layout;
    if (pack) {
      drawFace(preview.getContext('2d'), pack.face, pack.images, sampleTime);
      images = { preview: await png(preview) };
      const face = await packForExport(images);
      layout = () => packXml(face);
    } else {
      compose(preview.getContext('2d'), sampleTime);
      images = {
        bg: await png(exportDial()),
        hour: await png(drawHand('hour', EXPORT)),
        min: await png(drawHand('min', EXPORT)),
        sec: await png(drawHand('sec', EXPORT)),
        preview: await png(preview),
      };
      const live = liveElements();
      const face = { hands: enabled.has('hands'), elements: live, font: await fontForExport(images, live) };
      layout = (xml) => faceXml(xml, face);
    }
    const { apk } = await buildApk(await loadTemplate(), {
      name: $('name').value, images, key: await signingKey(), layout,
    });
    download(new Blob([apk], { type: 'application/vnd.android.package-archive' }), fileName());
    lastApk = new File([apk], fileName(), { type: 'application/vnd.android.package-archive' });
    $('sendWatch').hidden = false;
    say('Downloaded. Now add it to your watch.');
    $('install').open = true;
  } catch (error) {
    say(`Something went wrong: ${error.message}`);
  } finally {
    $('build').disabled = false;
  }
});

$('restart').addEventListener('click', () => {
  pack = null;
  dial.image = null;
  clearParts();
  $('install').open = false;
  refit();
  go(1);
});

drawOriginal();
drawHands();
showTools();
showCommand();
go(1);
requestAnimationFrame(tick);
