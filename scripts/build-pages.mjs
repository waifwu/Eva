// A static copy of the port for a host with no server of its own, such as Cloudflare Pages: the page as
// public/ has it, and every file the server would send it, each at an address of its own (asset-paths.js
// says where). The page finds site.json there and fetches from those addresses (site.js).
//
//   npm run build:pages [-- --out <folder>]      (default: dist)
//
// It reads the game as the server does (GOS_SE_DIR, or the game folder in Downloads), from the WebP copy
// of its pictures and the converted sound (npm run convert-pictures, npm run convert-sound), and writes
// nothing anywhere else. The folder is emptied first if an earlier build made it.
//
// Cloudflare Pages takes at most 20,000 files of at most 25 MiB each (Free plan); the build stops if the
// copy would not fit. See README.md for putting it up.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSlice } from '../server/decoders.mjs';
import { createAssetStore, PICTURE_CACHE, readLinesText, SE_DIR, siteInfo, WEBP_SETS } from '../server/server.mjs';
import { stemOf, PATCH_LANGS } from '../public/js/asset-paths.js';
import { withPreloads } from './page-preloads.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_FILES = 20000;
const MAX_BYTES = 25 * 1024 * 1024;
const SAFE = /^[a-z0-9_][a-z0-9_.-]*$/; // names that need no escaping in an address, on any host
const SOUND_ARCHIVES = ['voice', 'se', 'music'];

// The first line of the _headers file: what tells a folder an earlier build made from any other.
const MARK = '# Made by scripts/build-pages.mjs (npm run build:pages)';

// A rule that matches after another adds its value to the other's, so a narrower rule first takes the
// header off (the "!" line) and then sets it.
const HEADERS = `${MARK}
# The game's pictures, as the port's server sends them
/g/*
  Cache-Control: ${PICTURE_CACHE}
# What says where a film's frames go: a day, so that a corrected one is not waited for as long as a picture
/g/*.json
  ! Cache-Control
  Cache-Control: public, max-age=86400
# The sound
/s/*
  Cache-Control: public, max-age=86400
`;

// What the page fetches as it starts, at the addresses the copy has them: named in the page's head, so that
// they come along with its modules and not after the last of them.
const FIRST_FETCHES = ['/site.json', '/data/info.json', '/data/translations.json'];

// With a 404.html Pages answers an address it has no file for with a 404, as the server does; without
// one it would send the start page instead, and a missing picture would look like a broken one.
const NOT_FOUND = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Not found</title></head>
<body><p>Not found.</p><p><a href="/">Back to the start page</a></p></body>
</html>
`;

function outDir() {
  const i = process.argv.indexOf('--out');
  const out = path.resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : path.join(ROOT, 'dist'));
  const inside = (dir) => out === dir || out.startsWith(dir + path.sep);
  if (out === ROOT || inside(PUBLIC_DIR) || inside(path.join(ROOT, 'server')) || inside(path.resolve(SE_DIR))
    || ROOT.startsWith(out + path.sep)) {
    throw new Error(`Not a folder to build into: ${out}`);
  }
  return out;
}

/**
 * Empties `out` if an earlier build made it, which the first line of its _headers says (written first, so
 * even a build that stopped part way left it); refuses a folder with anything else in it.
 */
function prepare(out) {
  if (fs.existsSync(out)) {
    const names = fs.readdirSync(out);
    const ours = () => fs.readFileSync(path.join(out, '_headers'), 'utf-8').split('\n')[0] === MARK;
    if (names.length && !(names.includes('_headers') && ours())) {
      throw new Error(`${out} has files no build put there; give an empty or new folder with --out`);
    }
    fs.rmSync(out, { recursive: true, force: true });
  }
  fs.mkdirSync(out, { recursive: true });
}

class Output {
  constructor(dir) {
    this.dir = dir;
    this.paths = new Set();
    this.bytes = 0;
  }

  get count() { return this.paths.size; }

  /** Writes `data` at `rel`; two files at one address (in any case: a host may tell case apart or not) stop the build. */
  write(rel, data) {
    const key = rel.toLowerCase();
    if (this.paths.has(key)) throw new Error(`Two files at ${rel}`);
    const size = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
    if (size > MAX_BYTES) throw new Error(`${rel} is ${size} bytes, over the 25 MiB a file may have`);
    this.paths.add(key);
    this.bytes += size;
    const file = path.join(this.dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }

  json(rel, value) { this.write(rel, JSON.stringify(value)); }

  /** The page's own files, as public/ has them; `change(rel, data)` may give another content for one. */
  copyTree(from, rel = '', change = null) {
    for (const ent of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        this.copyTree(from, r, change);
      } else if (ent.isFile()) {
        const data = fs.readFileSync(path.join(from, r));
        this.write(r, (change && change(r, data)) || data);
      }
    }
  }
}

function main() {
  const out = outDir();
  const store = createAssetStore();
  const missing = [
    ...WEBP_SETS.filter((s) => !store.webp?.sets[s]).map((s) => `the WebP copy of ${s} (npm run convert-pictures)`),
    ...SOUND_ARCHIVES.filter((a) => !store.sound?.archives[a]).map((a) => `the converted ${a} sound (npm run convert-sound)`),
  ];
  if (missing.length) throw new Error(`The build reads the game's converted copies; it has no ${missing.join(', no ')}`);

  prepare(out);
  const o = new Output(out);
  o.write('_headers', HEADERS);
  const skipped = [];
  const safe = (where, stem) => {
    if (SAFE.test(stem)) return true;
    skipped.push(`${where}/${encodeURIComponent(stem)}`);
    return false;
  };

  // the page as public/ has it, with what it fetches first named in its head (page-preloads.mjs)
  o.copyTree(PUBLIC_DIR, '', (rel, data) => (rel === 'index.html' ? withPreloads(data.toString('utf-8'), PUBLIC_DIR, FIRST_FETCHES) : null));
  o.write('404.html', NOT_FOUND);

  // what the page asks first, and the scripts
  o.json('data/info.json', siteInfo(store));
  o.json('data/translations.json', store.translations);
  const lines = readLinesText();
  if (lines) o.json('data/lines.json', lines);
  for (const [name, parsed] of store.scripts) {
    const stem = stemOf(name);
    if (safe('script', stem)) o.json(`data/script/${stem}.json`, parsed);
  }

  // the pictures and films of every set, as the WebP copy holds them
  const site = { version: 1, sets: {}, lines: { en: [], pt: [], ...Object.fromEntries(PATCH_LANGS.map((l) => [l, []])) }, sounds: {} };
  const read = (e, [offset, size] = [e.offset, e.size]) => readSlice(store.fds.get(e.file), offset, size);
  for (const [arc, set] of Object.entries(store.sets)) {
    if (arc === 'text') continue;
    const s = { ext: 'webp', pictures: [], films: [] };
    for (const e of set.list) {
      const stem = stemOf(e.name);
      if (!safe(arc, stem)) continue;
      if (e.kind === 'picture') {
        o.write(`g/${arc}/${stem}.webp`, read(e));
        s.pictures.push(stem);
      } else if (e.kind === 'film') {
        e.frames.forEach((f, i) => o.write(`g/${arc}/${stem}/${i}.webp`, read(e, f)));
        o.json(`g/${arc}/${stem}/meta.json`, {
          name: stem, archive: arc, width: e.width, height: e.height, numFrames: e.frames.length, xo: e.xo, yo: e.yo,
        });
        s.films.push(stem);
      }
    }
    site.sets[arc] = s;
  }

  // the lines: the English ones as the port letters them, and the 1997 Russian and Spanish ones where the
  // translation has the line
  for (const stem of store.enLines.keys()) {
    if (!safe('en', stem)) continue;
    o.write(`g/en/${stem}.png`, store.getSubtitle('en', stem).data);
    site.lines.en.push(stem);
  }
  for (const stem of store.ptLines.keys()) {
    if (!safe('pt', stem)) continue;
    o.write(`g/pt/${stem}.png`, store.getSubtitle('pt', stem).data);
    site.lines.pt.push(stem);
  }
  for (const lang of PATCH_LANGS) {
    for (const id of store.patchTextBmp[lang].map.keys()) {
      const stem = stemOf(id);
      if (!safe(lang, stem)) continue;
      const sub = store.getSubtitle(lang, stem);
      if (!sub || sub.source !== lang) continue;
      o.write(`g/${lang}/${stem}.png`, sub.data);
      site.lines[lang].push(stem);
    }
  }

  // the sound, as converted
  for (const arc of SOUND_ARCHIVES) {
    const entries = [...store.sound.archives[arc].values()];
    const ext = path.extname(entries[0].file).slice(1);
    const stems = [];
    for (const e of entries) {
      if (path.extname(e.file).slice(1) !== ext) throw new Error(`${e.file}: the ${arc} sound is not all .${ext}`);
      if (!safe(arc, e.stem)) continue;
      o.write(`s/${arc}/${e.stem}.${ext}`, fs.readFileSync(e.file));
      stems.push(e.stem);
    }
    site.sounds[arc] = { ext, stems };
  }

  o.json('site.json', site);

  if (o.count > MAX_FILES) throw new Error(`${o.count} files: Cloudflare Pages takes ${MAX_FILES}`);
  console.log(`[build-pages] ${out}: ${o.count} files, ${(o.bytes / 1024 / 1024).toFixed(0)} MB`);
  if (skipped.length) console.log(`[build-pages] Left out, as no address can name them plainly: ${skipped.join(', ')}`);
}

try {
  main();
} catch (err) {
  console.error(`[build-pages] ${err.message}`);
  process.exitCode = 1;
}
