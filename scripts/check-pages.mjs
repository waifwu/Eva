// Checks a static copy made by build-pages.mjs against the port's server: every lookup the page can make
// of a picture, film, face, line, sound or script must find, at the copy's address for it (staticPath in
// asset-paths.js), the very file the server would send, or nothing where the server has nothing.
//
//   npm run check:pages [-- --out <folder>]      (default: dist)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAssetStore } from '../server/server.mjs';
import { readSite, staticPath, staticTier, staticArchive, stemOf } from '../public/js/asset-paths.js';
import { pictureNames, scriptMasks } from './picture-lookups.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--out');
const OUT = path.resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : path.join(ROOT, 'dist'));
const MISSING = '/g/missing';

const store = createAssetStore();
const site = readSite(JSON.parse(fs.readFileSync(path.join(OUT, 'site.json'), 'utf-8')));
// the copy's files by their exact names, as a host that tells case apart has them
const files = new Set();
(function walk(rel) {
  for (const ent of fs.readdirSync(path.join(OUT, rel), { withFileTypes: true })) {
    const r = `${rel}/${ent.name}`;
    if (ent.isDirectory()) walk(r);
    else files.add(r);
  }
})('');

const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const hashed = new Map(); // a copy's address -> what the server would send there, checked once
let lookups = 0;
const wrong = [];

/**
 * One lookup: the copy's address for `url` must hold what `bytes()` gives, read once an address, or have no
 * file when `bytes` is null (MISSING, or an address with nothing at it, which is a 404 all the same).
 */
function expect(url, bytes) {
  lookups++;
  const got = staticPath(url, site);
  if (!bytes) {
    if (got !== MISSING && files.has(got)) wrong.push(`${url}: the server has nothing, the copy has ${got}`);
    return;
  }
  if (got === MISSING || !files.has(got)) {
    wrong.push(`${url}: the copy has no file (${got})`);
    return;
  }
  if (!hashed.has(got)) {
    const same = hash(fs.readFileSync(path.join(OUT, got))) === hash(bytes());
    hashed.set(got, same);
    if (!same) wrong.push(`${url}: ${got} differs from what the server sends`);
  }
}

// the names lookups are made with: every picture and film, the masks the scripts name, a few that are not there
const names = [...new Set([
  ...pictureNames(store), ...scriptMasks(store),
  ...store.sets.face1024.list.map((e) => e.stem), ...store.sets.bg02.list.map((e) => e.stem),
  'nosuchpicture', 'BG02COPY', 'BG02wa', 'Select2', 'cmnd1.bmp',
])].filter((n) => /^[A-Za-z0-9_.-]+$/.test(n));

// pictures, from every set asked for or none, at every picture setting, kept to that set or not
const ARCS = [undefined, 'eve2048', 'eve1024', 'event', 'bg02', 'frame', 'stafroll', 'film1024', 'face1024'];
for (const n of names) {
  for (const arc of ARCS) {
    for (const set of [null, 0, 1, 2]) {
      for (const only of [false, true]) {
        const q = new URLSearchParams();
        if (arc) q.set('arc', arc);
        if (only) q.set('only', '1');
        if (set !== null) q.set('set', String(set));
        // found without reading it; read once for its address
        const entry = store.findImageEntry(n, arc, set, only);
        const url = `/api/img/${encodeURIComponent(n)}?${q}`;
        expect(url, entry && (() => store.getImage(n, { arc, set, only }).data));
        if (entry && staticArchive(staticPath(url, site)) !== entry.archive) {
          wrong.push(`${url}: from ${entry.archive}, the copy says ${staticArchive(staticPath(url, site))}`);
        }
      }
    }
  }
  const face = store.sets.face1024.map.get(stemOf(n));
  expect(`/api/face/${encodeURIComponent(n)}`, face && (() => store.getFace(n).data));
  if (staticTier(n, site) !== store.getImageTier(n)) wrong.push(`tier of ${n}: ${store.getImageTier(n)}, the copy says ${staticTier(n, site)}`);
  // films: the meta and every frame
  for (const set of [0, 1, 2]) {
    const zdf = store.getZdf(n, set);
    const metaUrl = `/api/zdf/${encodeURIComponent(n)}/meta?set=${set}`;
    if (!zdf) { expect(metaUrl, null); continue; }
    lookups++;
    const metaAt = staticPath(metaUrl, site);
    const meta = files.has(metaAt) ? JSON.parse(fs.readFileSync(path.join(OUT, metaAt), 'utf-8')) : null;
    // what the server answers, but for the name, which it gives as asked
    const want = { archive: zdf.archive, width: zdf.width, height: zdf.height, numFrames: zdf.numFrames, xo: zdf.xo, yo: zdf.yo };
    const same = !!meta && Object.entries(want).every(([k, v]) => meta[k] === v);
    if (!same) wrong.push(`${metaUrl}: ${metaAt} does not say ${JSON.stringify(want)}`);
    hashed.set(metaAt, same);
    for (let f = 0; f <= zdf.numFrames; f++) {
      expect(`/api/zdf/${encodeURIComponent(n)}/frame/${f}?set=${set}`, f < zdf.numFrames ? () => store.getZdfFrame(n, f, set).data : null);
    }
  }
}

// lines: every English one and every Russian and Spanish one, in every language, and one that is not there
const lineIds = new Set([
  ...store.sets.textbmp.list.map((e) => e.stem),
  ...Object.values(store.patchTextBmp).flatMap((ix) => [...ix.map.keys()]),
  'nosuchline',
]);
for (const id of lineIds) {
  for (const lang of ['en', 'ru', 'es', 'ja']) {
    const sub = store.getSubtitle(lang, id);
    expect(`/api/sub/${lang}/${encodeURIComponent(id)}`, sub && (() => sub.data));
  }
}

// sound: every one, asked for from every archive or none
const soundNames = new Set(['nosuchsound']);
for (const m of Object.values(store.sound.archives)) for (const stem of m.keys()) soundNames.add(stem);
for (const n of soundNames) {
  for (const arc of [undefined, 'voice', 'se', 'music']) {
    const e = store.findAudio(n, arc);
    expect(`/api/audio/${encodeURIComponent(n)}${arc ? `?arc=${arc}` : ''}`, e && (() => fs.readFileSync(e.file)));
  }
}

// scripts and the page's data
for (const [name, parsed] of store.scripts) expect(`/api/script/${encodeURIComponent(name)}`, () => Buffer.from(JSON.stringify(parsed)));
for (const kind of ['info', 'translations', 'lines']) {
  lookups++;
  if (!files.has(staticPath(`/api/${kind}`, site))) wrong.push(`/api/${kind}: the copy has no file`);
}
if (!files.has('/404.html')) wrong.push('no 404.html: Pages would answer a missing file with the start page');

const copied = [...files].filter((f) => f.startsWith('/g/') || f.startsWith('/s/'));
const unchecked = copied.filter((f) => !hashed.has(f));
console.log(`[check-pages] ${lookups} lookups, ${hashed.size} files compared, ${unchecked.length} files no lookup reaches`);
if (unchecked.length) console.log(`[check-pages] Not reached: ${unchecked.slice(0, 20).join(', ')}${unchecked.length > 20 ? ', ...' : ''}`);
if (wrong.length) {
  console.error(`[check-pages] ${wrong.length} wrong:\n  ${wrong.slice(0, 40).join('\n  ')}`);
  process.exitCode = 1;
} else {
  console.log('[check-pages] Every lookup finds what the server sends.');
}
