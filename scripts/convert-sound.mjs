// Converts the game's sound into a folder of compressed files that the port plays in place of the
// originals: about 2.2 GB of plain WAV (voice, music, se: .idx + .bin) become about 0.2 GB.
//
//   npm run convert-sound                      writes <game folder>/sound
//   npm run convert-sound -- --out <folder>    writes <folder>; start the port with GOS_SOUND_DIR=<folder>
//
// Voice and music become Opus in WebM. The sound effects become FLAC, which is lossless: the looping
// ambients (school, birds, cicadas, the road) are among them, and a lossy codec would leave a seam where a
// loop starts over. Lines are timed against the voice by the clock, so each file starts and ends where its
// WAV does; every file is checked for that once it is written.
//
// Needs ffmpeg built with libopus on the PATH, or named by FFMPEG. Nothing
// is ever deleted: once it has finished, the six files music/se/voice .idx/.bin may be removed by hand.
// A run that is stopped can be started again: files already written and checked are kept.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { readBinIndex } from '../server/decoders.mjs';
import { SE_DIR, SOUND_FORMATS, SOUND_INDEX } from '../server/server.mjs';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const ARCHIVES = ['voice', 'music', 'se'];
// how far a file's length may be from its WAV's: under a tick of the script's 10 ms stopwatch
const LENGTH_SLACK_S = 0.005;

function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: npm run convert-sound [-- --out <folder>] [--force]');
  process.exit(1);
}

const args = process.argv.slice(2);
let outDir = null;
let force = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') outDir = args[++i] || usage('--out needs a folder');
  else if (args[i] === '--force') force = true;
  else usage(`unknown option ${args[i]}`);
}
outDir = path.resolve(outDir || path.join(SE_DIR, 'sound'));

/** Null when ffmpeg can do the work, else a message saying what is missing. */
function checkTools() {
  const enc = spawnSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf-8' });
  if (enc.error || enc.status !== 0) return `ffmpeg was not found (${FFMPEG}). Install it, or name it with FFMPEG=/path/to/ffmpeg.`;
  // ffmpeg's own Opus encoder is experimental; libopus is the reference one
  if (!/^\s*A\S*\s+libopus\b/m.test(enc.stdout)) return 'this ffmpeg has no libopus encoder. Install an ffmpeg built with libopus.';
  if (!/^\s*A\S*\s+flac\b/m.test(enc.stdout)) return 'this ffmpeg has no FLAC encoder.';
  return null;
}

/** A WAV's length in seconds, from its header (its data chunk over its byte rate). */
function wavSeconds(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  let byteRate = 0;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('latin1', p, p + 4);
    const len = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') byteRate = buf.readUInt32LE(p + 16);
    if (id === 'data') return byteRate ? Math.min(len, buf.length - p - 8) / byteRate : null;
    p += 8 + len + (len & 1);
  }
  return null;
}

/**
 * A written file's length in seconds as it plays: decoded, so with the encoder's delay at the start and its
 * padding at the end taken off (a WebM's own duration counts whole milliseconds and overstates it). Null
 * when it cannot be decoded.
 */
function decodedSeconds(file) {
  const r = spawnSync(FFMPEG, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '44100', '-f', 's16le', 'pipe:1'], { maxBuffer: 1 << 28 });
  return r.status === 0 && r.stdout ? r.stdout.length / 2 / 44100 : null;
}

/** Encodes one WAV (bytes) into `file`: written under a temporary name, then renamed into place. */
function encode(wav, fmt, file) {
  const tmp = `${file}.tmp`;
  const codec = fmt.codec === 'flac'
    ? ['-c:a', 'flac', '-compression_level', '8', '-f', 'flac']
    : ['-c:a', 'libopus', '-b:a', fmt.bitrate, '-vbr', 'on', '-application', 'audio', '-ar', '48000', '-f', 'webm'];
  const argv = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'wav', '-i', 'pipe:0', '-map_metadata', '-1', ...codec, tmp];
  return new Promise((resolve, reject) => {
    const ff = spawn(FFMPEG, argv, { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', (d) => { err += d; });
    ff.on('error', reject);
    ff.on('close', (code) => {
      if (code !== 0) {
        fs.rmSync(tmp, { force: true });
        reject(new Error(err.trim() || `ffmpeg stopped with code ${code}`));
        return;
      }
      fs.renameSync(tmp, file);
      resolve();
    });
    ff.stdin.on('error', () => { /* ffmpeg stopped early: its own error says why */ });
    ff.stdin.end(wav);
  });
}

async function main() {
  const missing = checkTools();
  if (missing) usage(`convert-sound: ${missing}`);

  const jobs = [];
  let before = 0;
  for (const arc of ARCHIVES) {
    if (!fs.existsSync(path.join(SE_DIR, `${arc}.idx`)) || !fs.existsSync(path.join(SE_DIR, `${arc}.bin`))) {
      usage(`convert-sound: ${arc}.idx and ${arc}.bin are not in ${SE_DIR}. Name the game folder with GOS_SE_DIR=<folder>.`);
    }
    const idx = readBinIndex(SE_DIR, arc);
    fs.mkdirSync(path.join(outDir, arc), { recursive: true });
    for (const e of idx.list) {
      jobs.push({ arc, entry: e, binPath: idx.binPath });
      before += e.size;
    }
  }
  for (const arc of ARCHIVES) {
    for (const f of fs.readdirSync(path.join(outDir, arc))) if (f.endsWith('.tmp')) fs.rmSync(path.join(outDir, arc, f));
  }
  // an index from an earlier run goes until this one is complete, so a half-made folder is never used
  fs.rmSync(path.join(outDir, SOUND_INDEX), { force: true });

  console.log(`Converting ${jobs.length} sounds from ${SE_DIR}`);
  console.log(`into ${outDir}`);

  const index = { version: 1, archives: {} };
  for (const arc of ARCHIVES) index.archives[arc] = { ...SOUND_FORMATS[arc], entries: {} };
  const fds = new Map();
  const fdOf = (p) => { if (!fds.has(p)) fds.set(p, fs.openSync(p, 'r')); return fds.get(p); };
  const failures = [];
  let done = 0;
  let reused = 0;
  let after = 0;

  async function run(job) {
    const { arc, entry } = job;
    const fmt = SOUND_FORMATS[arc];
    const rel = `${arc}/${entry.stem}${fmt.ext}`;
    const file = path.join(outDir, rel);
    const wav = Buffer.alloc(entry.size);
    fs.readSync(fdOf(job.binPath), wav, 0, entry.size, entry.offset);
    const want = wavSeconds(wav);
    if (want == null) throw new Error('not a WAV this script can read');
    let got = !force && fs.existsSync(file) ? decodedSeconds(file) : null;
    if (got != null && Math.abs(got - want) <= LENGTH_SLACK_S) {
      reused++;
    } else {
      await encode(wav, fmt, file);
      got = decodedSeconds(file);
      if (got == null || Math.abs(got - want) > LENGTH_SLACK_S) {
        throw new Error(`length ${got?.toFixed(4)} s, its WAV is ${want.toFixed(4)} s`);
      }
    }
    const size = fs.statSync(file).size;
    after += size;
    index.archives[arc].entries[entry.stem] = { name: entry.name, file: rel, size, seconds: Number(want.toFixed(4)) };
  }

  const workers = Math.max(1, Math.min(8, (os.availableParallelism?.() ?? os.cpus().length) - 1));
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try {
        await run(job);
      } catch (e) {
        failures.push(`${job.arc}/${job.entry.name}: ${e.message}`);
      }
      done++;
      if (done % 25 === 0 || done === jobs.length) process.stdout.write(`  ${done}/${jobs.length}\r`);
    }
  }));
  for (const fd of fds.values()) fs.closeSync(fd);
  process.stdout.write('\n');

  if (failures.length) {
    console.error(`${failures.length} sounds could not be converted, so the folder is not used yet:`);
    for (const f of failures) console.error(`  ${f}`);
    console.error('Run it again to retry them.');
    process.exit(1);
  }
  fs.writeFileSync(path.join(outDir, SOUND_INDEX), `${JSON.stringify(index, null, 1)}\n`);
  const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;
  console.log(`Done: ${jobs.length} sounds (${reused} kept from an earlier run), ${mb(before)} -> ${mb(after)}.`);
  // the folder the port reads its sound from, as the server works it out
  const portDir = path.resolve(process.env.GOS_SOUND_DIR || path.join(SE_DIR, 'sound'));
  const originals = `${ARCHIVES.map((a) => `${a}.idx, ${a}.bin`).join(', ')} in ${SE_DIR}`;
  if (portDir === outDir) {
    console.log(`The port now plays these, so ${originals} are no longer needed. Nothing has been deleted.`);
  } else {
    console.log(`The port plays these once it is started with GOS_SOUND_DIR="${outDir}"; from then on`);
    console.log(`${originals} are no longer needed. Nothing has been deleted.`);
  }
}

main().catch((e) => {
  console.error(`convert-sound: ${e.message}`);
  process.exit(1);
});
