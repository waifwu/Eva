// Trims the game's 1024- and 740-wide picture sets (eve1024, event: .idx + .lb5) to what the port still
// shows from them, into a folder the port reads in their place.
//
//   npm run trim-pictures                      writes <game folder>/pictures
//   npm run trim-pictures -- --out <folder>    writes <folder>; start the port with GOS_PICTURE_DIR=<folder>
//
// The port always shows the largest pictures: from the 1894-wide set (eve2048) where it has them, so most
// of the two smaller sets are copies it never reads. What it still reads from them is kept, found with the
// server's own lookups:
//   - the pictures and films the larger sets lack;
//   - the title screen's pictures, which come from the 740-wide set with a soft-edged mask;
//   - the masks the scripts lay over pictures, each looked for next to its picture.
// Every lookup is then made again on the copy and must give the same picture, byte for byte, as on the
// game's own sets; only then is index.json written and the copy used.
//
// Nothing is ever deleted. Once it has finished, eve1024 and event (.idx, .lb5) may be removed by hand, and
// so may face and face512 (.idx, .lb5), which the port no longer reads: its faces come from face1024.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createAssetStore, SE_DIR, TRIMMED_SETS, PICTURE_INDEX } from '../server/server.mjs';
import { lookups, pictureNames, scriptMasks } from './picture-lookups.mjs';

// the face sets the port no longer reads
const UNREAD_FACE_SETS = ['face', 'face512'];

function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: npm run trim-pictures [-- --out <folder>]');
  process.exit(1);
}

const args = process.argv.slice(2);
let outDir = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') outDir = args[++i] || usage('--out needs a folder');
  else usage(`unknown option ${args[i]}`);
}
outDir = path.resolve(outDir || path.join(SE_DIR, 'pictures'));

function main() {
  for (const base of TRIMMED_SETS) {
    if (!fs.existsSync(path.join(SE_DIR, `${base}.idx`)) || !fs.existsSync(path.join(SE_DIR, `${base}.lb5`))) {
      usage(`trim-pictures: ${base}.idx and ${base}.lb5 are not in ${SE_DIR}. Name the game folder with GOS_SE_DIR=<folder>.`);
    }
  }
  fs.mkdirSync(outDir, { recursive: true });
  // the copy has the game's own file names, so it is never written over them
  if (fs.realpathSync(outDir) === fs.realpathSync(SE_DIR)) {
    usage(`trim-pictures: ${outDir} is the game folder itself; name another with --out.`);
  }
  // an index from an earlier run goes until this one is checked, so a half-made folder is never used
  fs.rmSync(path.join(outDir, PICTURE_INDEX), { force: true });

  const full = createAssetStore(SE_DIR, undefined, undefined, null, { webpDir: null });
  const names = pictureNames(full);
  const masks = scriptMasks(full);
  const fullLookups = lookups(full, names, masks);
  const used = new Set(fullLookups.map(([, hit]) => hit).filter((hit) => hit && typeof hit === 'object'));

  console.log(`Trimming ${TRIMMED_SETS.join(' and ')} from ${SE_DIR}`);
  console.log(`into ${outDir}`);
  const index = { version: 1, archives: {} };
  let before = 0;
  let after = 0;
  for (const base of TRIMMED_SETS) {
    const { list, lb5Path } = full.sets[base];
    const idx = fs.readFileSync(path.join(SE_DIR, `${base}.idx`));
    const src = full.fds.get(lb5Path);
    const kept = list.map((e, i) => ({ e, i })).filter(({ e }) => used.has(e));
    // the index's own records, in their order (a name's last entry is the one found by it), with new offsets
    const head = Buffer.alloc(4 + kept.length * 24);
    head.writeUInt32LE(kept.length, 0);
    const lb5Tmp = path.join(outDir, `${base}.lb5.tmp`);
    const out = fs.openSync(lb5Tmp, 'w');
    let offset = 0;
    try {
      kept.forEach(({ e, i }, k) => {
        idx.copy(head, 4 + k * 24, 4 + i * 24, 4 + i * 24 + 24);
        head.writeUInt32LE(offset, 4 + k * 24);
        const buf = Buffer.alloc(e.size);
        fs.readSync(src, buf, 0, e.size, e.offset);
        fs.writeSync(out, buf);
        offset += e.size;
      });
    } finally {
      fs.closeSync(out);
    }
    fs.renameSync(lb5Tmp, path.join(outDir, `${base}.lb5`));
    fs.writeFileSync(path.join(outDir, `${base}.idx.tmp`), head);
    fs.renameSync(path.join(outDir, `${base}.idx.tmp`), path.join(outDir, `${base}.idx`));
    const size = fs.statSync(lb5Path).size;
    before += size;
    after += offset;
    index.archives[base] = { entries: kept.length, of: list.length, bytes: offset, ofBytes: size };
    console.log(`  ${base}: ${kept.length} of ${list.length} kept`);
  }

  // The same lookups on the copy; its index.json is written only once they all agree.
  const differences = [];
  try {
    const trimmed = createAssetStore(SE_DIR, undefined, undefined, outDir, { unchecked: true, webpDir: null });
    const digests = new Map();
    const same = (store, hit) => {
      if (!hit || typeof hit !== 'object') return hit;
      const key = `${hit.lb5Path}:${hit.offset}`;
      if (!digests.has(key)) {
        const buf = Buffer.alloc(hit.size);
        fs.readSync(store.fds.get(hit.lb5Path), buf, 0, hit.size, hit.offset);
        digests.set(key, `${hit.archive}/${hit.name} ${crypto.createHash('sha256').update(buf).digest('hex')}`);
      }
      return digests.get(key);
    };
    const trimmedLookups = lookups(trimmed, names, masks);
    fullLookups.forEach(([what, hit], i) => {
      const a = same(full, hit);
      const b = same(trimmed, trimmedLookups[i][1]);
      if (a !== b) differences.push(`${what}: ${a} in the game's sets, ${b} in the copy`);
    });
    if (!differences.length) console.log(`Checked ${fullLookups.length} lookups: each finds the same picture in the copy.`);
  } catch (e) {
    differences.push(e.message);
  }
  if (differences.length) {
    console.error(`The copy does not match the game's sets, so it is not used (${differences.length} differences):`);
    for (const d of differences.slice(0, 20)) console.error(`  ${d}`);
    process.exit(1);
  }
  fs.writeFileSync(path.join(outDir, PICTURE_INDEX), `${JSON.stringify(index, null, 1)}\n`);

  const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;
  console.log(`Done: ${mb(before)} -> ${mb(after)}.`);
  const faces = UNREAD_FACE_SETS.filter((b) => fs.existsSync(path.join(SE_DIR, `${b}.lb5`)));
  const facesLine = faces.length
    ? `; ${faces.map((b) => `${b}.idx, ${b}.lb5`).join(', ')} are not read at all, as the faces come from face1024`
    : '';
  // the folder the port reads the trimmed sets from, as the server works it out
  const portDir = path.resolve(process.env.GOS_PICTURE_DIR || path.join(SE_DIR, 'pictures'));
  const originals = `${TRIMMED_SETS.map((b) => `${b}.idx, ${b}.lb5`).join(', ')} in ${SE_DIR}`;
  if (portDir === outDir) {
    console.log(`The port now reads these, so ${originals} are no longer needed${facesLine}. Nothing has been deleted.`);
  } else {
    console.log(`The port reads these once it is started with GOS_PICTURE_DIR="${outDir}"; from then on`);
    console.log(`${originals} are no longer needed${facesLine}. Nothing has been deleted.`);
  }
}

try {
  main();
} catch (e) {
  console.error(`trim-pictures: ${e.message}`);
  process.exit(1);
}
