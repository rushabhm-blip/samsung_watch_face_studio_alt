// Live time, day and date: how the preview draws them, and the matching watch
// face XML. An element is {x, y, size, color}; x and y are its center on the
// 450x450 face and color is '#rrggbb'. A custom font, when given, maps each
// character to {image, width, height, resource}.

import { covers } from './sheet.js';

export const KINDS = {
  time: { sample: (now) => `${pad(now.getHours())}:${pad(now.getMinutes())}`, widthPerSize: 3.4 },
  weekday: { sample: (now) => now.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(), widthPerSize: 3.2 },
  day: { sample: (now) => String(now.getDate()), widthPerSize: 2 },
};

// The longest text of each kind, used to size the box for custom characters.
const WIDEST = { time: ['00:00'], day: ['00', '28'], weekday: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] };

const pad = (n) => String(n).padStart(2, '0');
const widthOf = (text, font, size) => [...text]
  .reduce((total, c) => total + (font[c].width * size) / font[c].height, 0);

/** Width of the widest text of a kind, per unit of text size. */
export function unitWidth(kind, font) {
  if (covers(font, kind)) return Math.max(...WIDEST[kind].map((t) => widthOf(t, font, 1)));
  const g = document.createElement('canvas').getContext('2d');
  g.font = '700 100px Roboto, system-ui, sans-serif';
  return Math.max(...WIDEST[kind].map((t) => g.measureText(t).width)) / 100;
}

export function drawElement(g, kind, { x, y, size, color }, now, font) {
  const text = KINDS[kind].sample(now);
  g.save();
  if (covers(font, kind)) {
    g.imageSmoothingQuality = 'high';
    let left = x - widthOf(text, font, size) / 2;
    for (const c of text) {
      const width = (font[c].width * size) / font[c].height;
      g.drawImage(font[c].image, left, y - size / 2, width, size);
      left += width;
    }
  } else {
    g.fillStyle = color;
    g.font = `700 ${size}px Roboto, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y);
  }
  g.restore();
}

function elementXml(kind, { x, y, size, color }, font) {
  if (!KINDS[kind] || !/^#[0-9a-f]{6}$/i.test(color) || ![x, y, size].every(Number.isFinite)) {
    throw new Error('Invalid element settings');
  }
  const custom = covers(font, kind);
  const width = custom
    ? Math.ceil(Math.max(...WIDEST[kind].map((t) => widthOf(t, font, size)))) + 4
    : Math.round(size * KINDS[kind].widthPerSize);
  const height = Math.round(size * 1.5);
  const box = `x="${Math.round(x - width / 2)}" y="${Math.round(y - height / 2)}" width="${width}" height="${height}"`;
  const plain = `family="SYNC_TO_DEVICE" size="${Math.round(size)}" weight="BOLD" color="#ff${color.slice(1)}"`;
  const bitmap = `family="dial" size="${Math.round(size)}"`;

  if (kind === 'time') {
    // DigitalClock follows the watch's own 12 or 24 hour setting.
    return `<DigitalClock ${box}>
            <TimeText format="hh:mm" hourFormat="SYNC_TO_DEVICE" align="CENTER" x="0" y="0" width="${width}" height="${height}">
                ${custom ? `<BitmapFont ${bitmap} />` : `<Font ${plain} />`}
            </TimeText>
        </DigitalClock>`;
  }
  const template = (source) => `<Template>%s<Parameter expression="[${source}]" /></Template>`;
  const content = kind === 'weekday' ? `<Upper>${template('DAY_OF_WEEK_S')}</Upper>` : template('DAY');
  const styled = custom ? `<BitmapFont ${bitmap}>${content}</BitmapFont>` : `<Font ${plain}>${content}</Font>`;
  return `<PartText ${box}>
            <Text align="CENTER">
                ${styled}
            </Text>
        </PartText>`;
}

/**
 * Adds live elements to the template layout, underneath the hands.
 * @param {string} xml the template's watchface.xml
 * @param {{hands: boolean, elements: Record<string, object>, font?: object}} face
 */
export function faceXml(xml, { hands, elements, font }) {
  const clock = /[ \t]*<AnalogClock[\s\S]*?<\/AnalogClock>\r?\n/;
  const analog = xml.match(clock)?.[0];
  if (!analog) throw new Error('Template layout not recognised');
  const live = Object.entries(elements).map(([kind, e]) => `        ${elementXml(kind, e, font)}\n`).join('');
  let out = xml.replace(clock, () => live + (hands ? analog : ''));
  if (Object.keys(elements).some((kind) => covers(font, kind))) {
    const characters = Object.entries(font).map(([c, f]) =>
      `            <Character name="${c}" resource="${f.resource}" width="${f.width}" height="${f.height}" />`);
    out = out.replace(/([ \t]*)<Scene/, (match) => `    <BitmapFonts>
        <BitmapFont name="dial">
${characters.join('\n')}
        </BitmapFont>
    </BitmapFonts>
${match}`);
  }
  return hands ? out : out.replace('value="ANALOG"', 'value="DIGITAL"');
}
