// Builds a sample APK in Node and checks it with the Android SDK tools.
// Usage: node tools/test-apk.mjs [folder with bg/hour/min/sec/preview.png]
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApk, createSigningKey } from '../js/apk.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const layers = process.argv[2] ?? join(root, '..', 'watchface-studio-app', 'gallery', 'luxury_diver');
const read = (path) => new Uint8Array(readFileSync(path));

const names = JSON.parse(readFileSync(join(root, 'template', 'files.json'), 'utf8'));
const template = new Map(names.map((n) => [n, read(join(root, 'template', n))]));
const images = Object.fromEntries(
  ['bg', 'hour', 'min', 'sec', 'preview'].map((n) => [n, read(join(layers, `${n}.png`))]));

const result = await buildApk(template, { name: 'Test Diver', images, key: await createSigningKey() });
const out = join(mkdtempSync(join(tmpdir(), 'wfs-')), 'test.apk');
writeFileSync(out, result.apk);

const tools = join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'build-tools', '36.0.0');
const java = join(process.env.JAVA_HOME ?? 'C:/Program Files/Android/Android Studio/jbr', 'bin', 'java.exe');
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' });

console.log(run(java, ['-jar', join(tools, 'lib', 'apksigner.jar'), 'verify', '--verbose', out]));
console.log(run(join(tools, 'zipalign.exe'), ['-c', '-v', '4', out]));
console.log(run(join(tools, 'aapt2.exe'), ['dump', 'badging', out]));
console.log(run(join(tools, 'aapt2.exe'), ['dump', 'xmltree', out, '--file', 'AndroidManifest.xml']));
console.log(`APK: ${out} (${result.apk.length} bytes, ${result.packageName})`);
