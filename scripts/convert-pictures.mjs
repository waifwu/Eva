// Converts the picture sets the port reads (pictures, films, faces, line pictures, menu art: WEBP_SETS in
// server/server.mjs) to lossless WebP, which keeps every pixel as it is in about a third of the space.
//
//   npm run convert-pictures                      writes <game folder>/webp
//   npm run convert-pictures -- --out <folder>    writes <folder>; start the port with GOS_WEBP_DIR=<folder>
//
// Each set becomes one pack of WebP files (<set>.pack), and index.json says where each one is; a film's
// frames are a WebP each. The line pictures are kept as the page is sent them, black made transparent. The
// sets are read from where the port reads them: the 1024- and 740-wide ones from the trimmed copy
// (trim-pictures) when there is one.
//
// Every WebP is decoded again (dwebp) and must give back its source's pixels byte for byte. Then the port's
// every lookup of a picture, film or mask must find the same in the copy, and the copy must give back each
// WebP as it was written. index.json is written last, only if all of that holds; the port reads the copy
// from then on. Needs cwebp and dwebp (libwebp) on the PATH. Nothing is ever deleted: once it has finished,
// the archives it replaces may be removed by hand.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createAssetStore, SE_DIR, WEBP_SETS, WEBP_INDEX, webpDirOf } from '../server/server.mjs';
import { decodeBp3, decodeDfs, makeSubtitleRgba, readSlice } from '../server/decoders.mjs';
import { lookups, pictureNames, scriptMasks } from './picture-lookups.mjs';

const PACK = '.pack';

function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: npm run convert-pictures [-- --out <folder>]');
  process.exit(1);
}

const args = process.argv.slice(2);
let outDir = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') outDir = args[++i] || usage('--out needs a folder');
  else usage(`unknown option ${args[i]}`);
}
outDir = path.resolve(outDir || webpDirOf(SE_DIR));

/** A tool's output for `input` on its stdin; it fails when the tool does. */
function run(cmd, cmdArgs, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, cmdArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out))
      : reject(new Error(`${cmd} failed (${code}): ${Buffer.concat(err).toString().trim()}`))));
    p.stdin.on('error', () => {}); // the close event says what went wrong
    p.stdin.end(input);
  });
}

// as many encodes at once as there are cores, a film's frames among them
const LIMIT = os.availableParallelism();
let encoding = 0;
const queued = [];
async function slot(fn) {
  while (encoding >= LIMIT) await new Promise((go) => queued.push(go));
  encoding++;
  try {
    return await fn();
  } finally {
    encoding--;
    queued.shift()?.();
  }
}

const pamHeader = (width, height) => Buffer.from(`P7\nWIDTH ${width}\nHEIGHT ${height}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`);

/** `rgba` as lossless WebP, once decoding it again has given back the same bytes. */
const toWebp = (width, height, rgba, what) => slot(async () => {
  const pixels = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  if (pixels.length !== width * height * 4) throw new Error(`${what}: ${pixels.length} bytes for ${width} x ${height}`);
  const header = pamHeader(width, height);
  // -exact keeps the colour under transparent pixels, which the page's straight alpha shows at the edges
  const webp = await run('cwebp', ['-quiet', '-lossless', '-exact', '-z', '6', '-o', '-', '--', '-'], Buffer.concat([header, pixels]));
  const back = await run('dwebp', ['-quiet', '-pam', '-o', '-', '--', '-'], webp);
  if (!back.subarray(0, header.length).equals(header) || !back.subarray(header.length).equals(pixels)) {
    throw new Error(`${what}: its WebP does not decode to the same pixels`);
  }
  return webp;
});

/** Runs `fn` for each item, `limit` at a time. */
async function each(items, limit, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

const mb = (n) => `${(n / 1e6).toFixed(0)} MB`;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function main() {
  for (const tool of ['cwebp', 'dwebp']) {
    if (spawnSync(tool, ['-version']).error) usage(`convert-pictures: ${tool} is not on the PATH; it comes with libwebp (brew install webp).`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  // only ever into a folder of its own: the game folder and the sound and trimmed copies have an index.json too
  const others = fs.readdirSync(outDir).filter((f) => f !== WEBP_INDEX && !f.endsWith(PACK) && !f.endsWith(`${PACK}.tmp`));
  if (others.length) usage(`convert-pictures: ${outDir} holds other files (${others.slice(0, 3).join(', ')}); name an empty folder with --out.`);
  // an index from an earlier run goes until this one is checked, so a half-made copy is never read
  fs.rmSync(path.join(outDir, WEBP_INDEX), { force: true });

  const source = createAssetStore(SE_DIR, undefined, undefined, undefined, { webpDir: null });
  const read = (e) => readSlice(source.fds.get(e.lb5Path), e.offset, e.size);
  const index = { version: 1, sets: {} };
  const written = new Map(); // `${set}/${name}#${frame}` -> sha256 of the WebP
  let inBytes = 0;
  let outBytes = 0;

  for (const set of WEBP_SETS) {
    const { list } = source.sets[set];
    const tmp = path.join(outDir, `${set}${PACK}.tmp`);
    const fd = fs.openSync(tmp, 'w');
    let at = 0;
    const put = (key, webp) => {
      fs.writeSync(fd, webp, 0, webp.length, at);
      written.set(key, sha(webp));
      at += webp.length;
      return [at - webp.length, webp.length];
    };
    const entries = new Array(list.length);
    let done = 0;
    let setIn = 0;
    const started = Date.now();
    // a few more pictures read than are encoded, so that no core waits for one
    await each(list, LIMIT + 2, async (e, i) => {
      const buf = read(e);
      const magic = buf.toString('latin1', 0, 4);
      const what = `${set}/${e.name}`;
      if (magic === 'DFS1' || magic === 'DFS0') {
        const film = decodeDfs(buf);
        const frames = await Promise.all(film.frames.map((f, n) => toWebp(film.width, film.height, f, `${what} frame ${n}`)));
        entries[i] = {
          name: e.name, kind: 'film', width: film.width, height: film.height, xo: film.xo, yo: film.yo,
          frames: frames.map((webp, n) => put(`${what}#${n}`, webp)),
        };
      } else if (buf.readUInt32LE(0) === 0x88888888 || buf.readUInt32LE(0) === 0x88888899) {
        const img = decodeBp3(buf);
        const line = set === 'textbmp';
        const rgba = line ? makeSubtitleRgba(img.width, img.height, img.rgba) : img.rgba;
        const [offset, size] = put(what, await toWebp(img.width, img.height, rgba, what));
        entries[i] = { name: e.name, kind: line ? 'line' : 'picture', width: img.width, height: img.height, offset, size };
      } else {
        throw new Error(`${what} is neither a picture nor a film`);
      }
      setIn += e.size;
      if (++done % 250 === 0) console.log(`  ${set}: ${done} of ${list.length}`);
    });
    fs.closeSync(fd);
    fs.renameSync(tmp, path.join(outDir, `${set}${PACK}`));
    index.sets[set] = { pack: `${set}${PACK}`, entries };
    inBytes += setIn;
    outBytes += at;
    console.log(`${set}: ${list.length} entries, ${mb(setIn)} -> ${mb(at)} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
  }

  // The copy as the port will read it, before its index is written.
  const copy = createAssetStore(SE_DIR, undefined, undefined, undefined, { webpDir: outDir, webpIndex: index });
  const problems = [];
  for (const set of WEBP_SETS) {
    for (const e of copy.sets[set].list) {
      const parts = e.kind === 'film' ? e.frames.map((part, n) => [`#${n}`, part]) : [['', [e.offset, e.size]]];
      for (const [suffix, [offset, size]] of parts) {
        const key = `${set}/${e.name}${suffix}`;
        if (sha(readSlice(copy.fds.get(e.file), offset, size)) !== written.get(key)) problems.push(`${key} is not read back as written`);
      }
    }
  }
  const names = pictureNames(source);
  const masks = scriptMasks(source);
  const what = (hit) => (hit && typeof hit === 'object' ? `${hit.archive}/${hit.name}` : String(hit));
  const before = lookups(source, names, masks);
  const after = lookups(copy, names, masks);
  before.forEach(([label, hit], i) => {
    if (what(hit) !== what(after[i][1])) problems.push(`${label}: ${what(hit)} in the archives, ${what(after[i][1])} in the copy`);
  });
  if (problems.length) {
    console.error(`convert-pictures: the copy in ${outDir} is not the same as the archives, so it is left unread:`);
    for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
    if (problems.length > 20) console.error(`  ... and ${problems.length - 20} more`);
    process.exit(1);
  }

  const indexTmp = path.join(outDir, `${WEBP_INDEX}.tmp`);
  fs.writeFileSync(indexTmp, JSON.stringify(index));
  fs.renameSync(indexTmp, path.join(outDir, WEBP_INDEX));

  console.log(`\nDone: ${mb(inBytes)} of pictures became ${mb(outBytes)} of lossless WebP in ${outDir},`);
  console.log(`every one checked pixel for pixel, and ${before.length} lookups find the same as in the archives.`);
  const replaced = WEBP_SETS.map((s) => source.sets[s].lb5Path);
  const portDir = webpDirOf(SE_DIR);
  console.log(outDir === path.resolve(portDir)
    ? 'The port reads the pictures from it from now on. These are no longer read, and may be removed by hand:'
    : `Start the port with GOS_WEBP_DIR=${outDir} to read the pictures from it. Then these are no longer read:`);
  for (const lb5Path of replaced) console.log(`  ${lb5Path.replace(/\.lb5$/, '.idx')}, ${path.basename(lb5Path)}`);
}

main().catch((err) => {
  console.error(`convert-pictures: ${err.message}`);
  process.exit(1);
});
