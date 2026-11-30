// Builds and signs a Watch Face Format APK without a server.
// Works in the browser and in Node 20+ (both provide WebCrypto).

const NAME_PLACEHOLDER = 'WFS_NAME_PLACEHOLDER_000000000';
// Watch Face Push only accepts faces named <app package>.watchfacepush.<name>.
const PACKAGE_PREFIX = 'com.wfsstudio.app.watchfacepush.f';
const PACKAGE_PLACEHOLDER = PACKAGE_PREFIX + '0000000000';
const SIG_RSA_SHA256 = 0x0103;
const V2_BLOCK_ID = 0x7109871a;
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

const enc = new TextEncoder();

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const le = (size, value) => {
  const b = new Uint8Array(size);
  let v = BigInt(value);
  for (let i = 0; i < size; i++) { b[i] = Number(v & 0xffn); v >>= 8n; }
  return b;
};
const u16 = (v) => le(2, v);
const u32 = (v) => le(4, v);
const u64 = (v) => le(8, v);
const prefixed = (...parts) => { const body = concat(...parts); return concat(u32(body.length), body); };
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));

// ---------- Patching the compiled template ----------

function replaceAll(data, from, to) {
  if (from.length !== to.length) throw new Error('Replacement must keep the same length');
  const out = data.slice();
  let count = 0;
  for (let i = 0; i + from.length <= out.length; i++) {
    let j = 0;
    while (j < from.length && out[i + j] === from[j]) j++;
    if (j === from.length) { out.set(to, i); i += from.length - 1; count++; }
  }
  return { out, count };
}

const utf16 = (s) => concat(...[...s].map((c) => u16(c.charCodeAt(0))));

export function cleanName(name) {
  const ascii = String(name).replace(/[^A-Za-z0-9 _-]/g, '').trim();
  return (ascii || 'My Watch Face').slice(0, NAME_PLACEHOLDER.length);
}

// The same name gives the same package, so rebuilding a face updates it on the watch.
export async function packageNameFor(name) {
  const hash = await sha256(enc.encode(cleanName(name).toLowerCase()));
  const hex = [...hash.slice(0, 5)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return PACKAGE_PREFIX + hex;
}

// ---------- ZIP (all entries stored, data aligned to 4 bytes) ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data) {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const entries = [];
  const directory = [];
  let offset = 0;
  const DOS_DATE = 0x0021; // 1980-01-01, keeps builds reproducible
  for (const [name, data] of files) {
    const nameBytes = enc.encode(name);
    const padding = (4 - ((offset + 30 + nameBytes.length) % 4)) % 4;
    const crc = crc32(data);
    const common = concat(u16(20), u16(0), u16(0), u16(0), u16(DOS_DATE), u32(crc),
      u32(data.length), u32(data.length), u16(nameBytes.length));
    const local = concat(u32(0x04034b50), common, u16(padding), nameBytes, new Uint8Array(padding), data);
    directory.push(concat(u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u16(0),
      u32(0), u32(offset), nameBytes));
    entries.push(local);
    offset += local.length;
  }
  const cd = concat(...directory);
  const body = concat(...entries);
  const eocd = concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(cd.length), u32(body.length), u16(0));
  return { body, cd, eocd };
}

// ---------- Signing key and self-signed certificate ----------

function der(tag, ...parts) {
  const body = concat(...parts);
  const len = [];
  if (body.length < 128) len.push(body.length);
  else {
    for (let n = body.length; n > 0; n >>= 8) len.unshift(n & 0xff);
    len.unshift(0x80 | len.length);
  }
  return concat(new Uint8Array([tag, ...len]), body);
}

export async function createSigningKey() {
  const pair = await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    false, ['sign', 'verify']);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));

  // sha256WithRSAEncryption
  const algorithm = der(0x30, new Uint8Array([6, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 1, 11, 5, 0]));
  const commonName = der(0x30, new Uint8Array([6, 3, 0x55, 4, 3]), der(0x0c, enc.encode('WFS Studio')));
  const issuer = der(0x30, der(0x31, commonName));
  const validity = der(0x30, der(0x17, enc.encode('200101000000Z')), der(0x17, enc.encode('491231235959Z')));
  const serial = crypto.getRandomValues(new Uint8Array(8));
  serial[0] = (serial[0] & 0x3f) | 0x40; // positive, minimally encoded
  const tbs = der(0x30, der(0xa0, der(0x02, new Uint8Array([2]))), der(0x02, serial), algorithm,
    issuer, validity, issuer, publicKey);
  const signature = new Uint8Array(await crypto.subtle.sign(RSA.name, pair.privateKey, tbs));
  const certificate = der(0x30, tbs, algorithm, der(0x03, new Uint8Array([0]), signature));

  return { privateKey: pair.privateKey, publicKey, certificate };
}

// ---------- APK Signature Scheme v2 ----------

async function contentDigest(sections) {
  const CHUNK = 1 << 20;
  const digests = [];
  for (const section of sections) {
    for (let at = 0; at < section.length; at += CHUNK) {
      const chunk = section.subarray(at, at + CHUNK);
      digests.push(await sha256(concat(new Uint8Array([0xa5]), u32(chunk.length), chunk)));
    }
  }
  return sha256(concat(new Uint8Array([0x5a]), u32(digests.length), ...digests));
}

async function sign({ body, cd, eocd }, key) {
  // While digesting, the EOCD's directory offset points at the signing block,
  // which starts where the entries end: exactly what the unsigned EOCD holds.
  const digest = await contentDigest([body, cd, eocd]);
  const signedData = concat(
    prefixed(prefixed(u32(SIG_RSA_SHA256), prefixed(digest))),
    prefixed(prefixed(key.certificate)),
    prefixed());
  const signature = new Uint8Array(await crypto.subtle.sign(RSA.name, key.privateKey, signedData));
  const signer = concat(
    prefixed(signedData),
    prefixed(prefixed(u32(SIG_RSA_SHA256), prefixed(signature))),
    prefixed(key.publicKey));
  const value = prefixed(prefixed(signer));
  const pair = concat(u64(value.length + 4), u32(V2_BLOCK_ID), value);
  const size = u64(pair.length + 8 + 16);
  const block = concat(size, pair, size, enc.encode('APK Sig Block 42'));

  const signedEocd = eocd.slice();
  signedEocd.set(u32(body.length + block.length), 16);
  return concat(body, block, cd, signedEocd);
}

// ---------- Public entry point ----------

/**
 * @param {Map<string, Uint8Array>} template compiled files, keyed by APK path
 * @param {{name: string, images: Record<string, Uint8Array>, key: object}} options
 *        images holds PNG bytes by template name (preview, bg, hour, min, sec, l00...);
 *        layout optionally rewrites the watch face XML
 */
export async function buildApk(template, { name, images, key, layout }) {
  const label = cleanName(name);
  const packageName = await packageNameFor(label);
  const files = new Map(template);

  if (!images.preview) throw new Error('Missing image: preview');
  for (const layer of Object.keys(images)) {
    const path = [...files.keys()].find((p) => p.startsWith('res/drawable') && p.endsWith(`/${layer}.png`));
    if (!path || !images[layer]) throw new Error(`Missing image: ${layer}`);
    files.set(path, images[layer]);
  }

  if (layout) {
    const path = 'res/raw/watchface.xml';
    files.set(path, enc.encode(layout(new TextDecoder().decode(files.get(path)))));
  }

  let packageHits = 0;
  for (const path of ['AndroidManifest.xml', 'resources.arsc']) {
    const patched = replaceAll(files.get(path), utf16(PACKAGE_PLACEHOLDER), utf16(packageName));
    files.set(path, patched.out);
    packageHits += patched.count;
  }
  const named = replaceAll(files.get('resources.arsc'),
    enc.encode(NAME_PLACEHOLDER), enc.encode(label.padEnd(NAME_PLACEHOLDER.length, ' ')));
  files.set('resources.arsc', named.out);
  if (packageHits < 2 || named.count !== 1) throw new Error('Template placeholders not found');

  const apk = await sign(buildZip([...files].sort(([a], [b]) => (a < b ? -1 : 1))), key);
  return { apk, packageName, label };
}
