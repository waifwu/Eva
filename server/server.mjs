import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decodeBp2,
  decodeBp3,
  decodeDfs,
  decryptScript,
  encodePng,
  makeSubtitleRgba,
  readBinIndex,
  readLb5Index,
  readRuTextBmpIndex,
  readSlice,
} from './decoders.mjs';
import { parseScript } from './script-parser.mjs';
import { drawEnglishLine } from './en-lines.mjs';
import { filmOrder, pictureOrder, soundOrder, PATCH_LANGS } from '../public/js/asset-paths.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const RU_DIR = path.join(PROJECT_ROOT, 'data', 'ru');
const ES_DIR = path.join(PROJECT_ROOT, 'data', 'es');
const EN_DIR = path.join(PROJECT_ROOT, 'data', 'en');
const PT_DIR = path.join(PROJECT_ROOT, 'data', 'pt');
// The fan translations of the 1997 edition (PATCH_LANGS, asset-paths.js): each a TEXTBMP.DAT of line pictures.
// The text of every line: the English pictures are lettered from it (en-lines.mjs), and the page letters any
// language's line with it when a font other than the original is picked in Settings.
const LINES_PATH = path.join(PROJECT_ROOT, 'data', 'lines.json');

const LOCAL_GAME_DATA = path.join(PROJECT_ROOT, 'game-data');
const DEFAULT_SE_DIR = fs.existsSync(path.join(LOCAL_GAME_DATA, 'text.idx'))
  ? LOCAL_GAME_DATA
  : path.join(os.homedir(), 'Downloads', 'Neon Genesis Evangelion Girlfriend of Steel Special Edition');
export const SE_DIR = process.env.GOS_SE_DIR || DEFAULT_SE_DIR;
// The game's sound converted by scripts/convert-sound.mjs (voice and music in Opus, the effects in FLAC),
// played in place of the WAV archives: by default the `sound` folder in the game folder.
export const SOUND_INDEX = 'index.json';
export const SOUND_FORMATS = {
  voice: { codec: 'opus', bitrate: '96k', ext: '.webm', mime: 'audio/webm' },
  music: { codec: 'opus', bitrate: '160k', ext: '.webm', mime: 'audio/webm' },
  se: { codec: 'flac', ext: '.flac', mime: 'audio/flac' },
};
const soundDirOf = (seDir) => process.env.GOS_SOUND_DIR || path.join(seDir, 'sound');

// The picture sets the port reads from a trimmed copy when there is one (scripts/trim-pictures.mjs): the
// 1024- and 740-wide sets cut down to what the port still shows from them. index.json is written last.
export const TRIMMED_SETS = ['eve1024', 'event'];
export const PICTURE_INDEX = 'index.json';
const pictureDirOf = (seDir) => process.env.GOS_PICTURE_DIR || path.join(seDir, 'pictures');

// The picture sets as lossless WebP (scripts/convert-pictures.mjs), read in place of their archives: by
// default the `webp` folder in the game folder, one pack per set and index.json, which is written last.
export const WEBP_SETS = [
  'bg02', 'frame', 'face1024', 'eve1024', 'eve2048', 'event', 'film1024', 'film2048', 'stafroll',
];
export const WEBP_INDEX = 'index.json';
export const webpDirOf = (seDir) => process.env.GOS_WEBP_DIR || path.join(seDir, 'webp');
const LINE_BITMAP_H = 44; // height of one line of this game's own text pictures
// Lines a 1997 patch carries but never translated: their pictures still hold the Japanese text, so they are
// not shown. No script of the 2006 edition has one of these lines, and English has none of them either.
const RU_LEFT_IN_JAPANESE = [
  'a223059', 'a28043', 'a28209', 'a390102', 'g06012', 'g06015', 'g07005', 'g07007', 'g11039', 'g19b017',
  'g19c009',
];
// A slip in the game's own scripts, mended: a line that names another line's picture. In game02 and game11,
// looking at the escalator that goes up has the Japanese of g10018 ("the escalator to the surface") but names
// g10017, the line of the one that goes down ("through the atrium"), so every language but Japanese showed
// the wrong line there. game10 names the two rightly. A line's id is used for its picture and text only.
const LINE_ID_FIXES = [
  { scripts: ['game02', 'game11'], id: 'g10017', jp: '地上へ向かうエスカレーターだ。', to: 'g10018' },
];
const LEFT_IN_JAPANESE = {
  ru: new Set(RU_LEFT_IN_JAPANESE),
  // The Spanish patch was made over the Russian one's files: the same lines are still Japanese in it.
  es: new Set(RU_LEFT_IN_JAPANESE),
};
const PORT = Number.parseInt(process.env.PORT || '5173', 10);

class LruCache {
  constructor(maxEntries = 300) {
    this.max = maxEntries;
    this.map = new Map();
  }
  get(key) {
    if (!this.map.has(key)) return undefined;
    const val = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }
  set(key, val) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, val);
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }
}

/**
 * The converted sound in `dir` (scripts/convert-sound.mjs), by archive: stem -> { name, stem, archive, file,
 * size, mime }. Null when the folder has no complete conversion (its index is written last).
 */
function readSoundIndex(dir) {
  const indexPath = path.join(dir, SOUND_INDEX);
  if (!fs.existsSync(indexPath)) return null;
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
  const archives = {};
  for (const [arc, { entries }] of Object.entries(index.archives || {})) {
    const fmt = SOUND_FORMATS[arc];
    if (!fmt || !entries) continue;
    const map = new Map();
    for (const [stem, e] of Object.entries(entries)) {
      map.set(stem, { name: e.name, stem, archive: arc, file: path.join(dir, e.file), size: e.size, mime: fmt.mime });
    }
    archives[arc] = map;
  }
  return { dir, archives };
}

/**
 * The WebP copy in `dir` (scripts/convert-pictures.mjs) by set, each shaped as readLb5Index's: { map, list }
 * of { name, stem, archive, offset, size }, with the pack the entry is in (`file`), what it is (`kind`:
 * picture, film or line) and its size; a film's frames are each a WebP of their own ([offset, size]).
 * `index` is the copy's index.json already read, or null to read it. Null when there is no copy.
 */
function readWebpIndex(dir, index = null) {
  if (!index) {
    const indexPath = path.join(dir, WEBP_INDEX);
    if (!fs.existsSync(indexPath)) return null;
    index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
  }
  const sets = {};
  for (const [arc, { pack, entries }] of Object.entries(index.sets || {})) {
    const file = path.join(dir, pack);
    const map = new Map();
    const list = [];
    for (const e of entries) {
      const stem = e.name.replace(/\.[^.]+$/, '').toLowerCase();
      const entry = {
        name: e.name, stem, archive: arc, file, kind: e.kind, width: e.width, height: e.height,
        offset: e.offset, size: e.size, xo: e.xo, yo: e.yo, frames: e.frames,
      };
      map.set(stem, entry);
      map.set(e.name.toLowerCase(), entry);
      list.push(entry);
    }
    sets[arc] = { map, list, file };
  }
  return { dir, sets };
}

/**
 * `pictureDir` is where a trimmed copy of the TRIMMED_SETS may be, or null to read the game's own sets
 * whatever is there (scripts/trim-pictures.mjs makes the copy from those). The copy is read once its
 * index.json is written; `unchecked` reads it before that, for trim-pictures' own check of it.
 *
 * `webpDir` is where a WebP copy of the WEBP_SETS may be, or null not to read one; a set it holds is read
 * from it and not from the game's archives. `webpIndex` is that copy's index, for convert-pictures' own
 * check of it before the index is written.
 */
export function createAssetStore(seDir = SE_DIR, ruDir = RU_DIR, soundDir = soundDirOf(seDir), pictureDir = pictureDirOf(seDir), { unchecked = false, webpDir = webpDirOf(seDir), webpIndex = null, esDir = ES_DIR } = {}) {
  if (!fs.existsSync(path.join(seDir, 'text.idx'))) {
    throw new Error(`2006 SE directory not found or missing text.idx: ${seDir}`);
  }

  // The faces are only read from the 455 x 512 set (face1024): the 160 x 180 and 228 x 256 sets (face,
  // face512) are not needed.
  // By name, each set as it is read: its lb5 archive's index, or its WebP copy's (readWebpIndex).
  const setNames = [
    'text', 'bg02', 'frame', 'face1024',
    'eve1024', 'eve2048', 'event', 'film1024', 'film2048', 'stafroll',
  ];
  const sets = {};
  const fds = new Map();
  const webp = webpDir ? readWebpIndex(webpDir, webpIndex) : null;
  // a trimmed copy is not read for sets the WebP copy holds
  const pictures = pictureDir && !TRIMMED_SETS.every((b) => webp?.sets[b])
    && (unchecked || fs.existsSync(path.join(pictureDir, PICTURE_INDEX))) ? { dir: pictureDir } : null;

  for (const base of setNames) {
    const converted = webp?.sets[base];
    if (converted) {
      if (!fs.existsSync(converted.file)) throw new Error(`${converted.file} is in the index of ${webpDir} but not there`);
      sets[base] = converted;
      fds.set(converted.file, fs.openSync(converted.file, 'r'));
      continue;
    }
    const trimmed = pictures && TRIMMED_SETS.includes(base);
    const dir = trimmed ? pictureDir : seDir;
    if (!fs.existsSync(path.join(dir, `${base}.idx`)) || !fs.existsSync(path.join(dir, `${base}.lb5`))) {
      const none = [
        !trimmed && TRIMMED_SETS.includes(base) && `${pictureDir} has no trimmed copy of them`,
        webpDir && WEBP_SETS.includes(base) && `${webpDir} has no WebP copy of them`,
      ].filter(Boolean);
      throw new Error(`${base}.idx / ${base}.lb5 not found in ${trimmed ? `the trimmed copy ${pictureDir}` : seDir}`
        + (none.length ? `, and ${none.join(', and ')}` : ''));
    }
    sets[base] = readLb5Index(dir, base);
    fds.set(sets[base].lb5Path, fs.openSync(sets[base].lb5Path, 'r'));
  }

  // a sound archive may be gone once it has been converted
  const sound = readSoundIndex(soundDir);
  const binNames = ['music', 'se', 'voice'];
  const bins = {};
  for (const base of binNames) {
    const present = fs.existsSync(path.join(seDir, `${base}.idx`)) && fs.existsSync(path.join(seDir, `${base}.bin`));
    if (!present && sound?.archives[base]) continue;
    if (!present) {
      throw new Error(`${base}.idx / ${base}.bin not found in ${seDir}, and ${soundDir} has no converted copy of them`);
    }
    bins[base] = readBinIndex(seDir, base);
    fds.set(bins[base].binPath, fs.openSync(bins[base].binPath, 'r'));
  }

  // the line pictures of each 1997 patch (the index is the same for both: TEXTBMP.TXT beside TEXTBMP.DAT)
  const patchTextBmp = { ru: readRuTextBmpIndex(ruDir), es: readRuTextBmpIndex(esDir) };
  for (const ix of Object.values(patchTextBmp)) {
    if (fs.existsSync(ix.datPath)) fds.set(ix.datPath, fs.openSync(ix.datPath, 'r'));
  }
  const ruTextBmp = patchTextBmp.ru;

  const translationsPath = path.join(ruDir, 'se_translations.json');
  const translations = fs.existsSync(translationsPath)
    ? JSON.parse(fs.readFileSync(translationsPath, 'utf-8'))
    : { lines: {}, speakers: {}, cmnd: {}, select: {}, locations: {}, ui: {} };
  // Spanish has its words in a file of its own, joined to the table the page gets: the speakers', the places'
  // and the menus' beside the Russian ones, the commands' and choices' (by their English label) under `es`.
  const esPath = path.join(esDir, 'translations.json');
  if (fs.existsSync(esPath)) {
    const es = JSON.parse(fs.readFileSync(esPath, 'utf-8'));
    for (const kind of ['speakers', 'locations']) {
      for (const [jp, word] of Object.entries(es[kind] || {})) {
        translations[kind][jp] = { ...translations[kind][jp], es: word };
      }
    }
    if (es.ui) translations.ui = { ...translations.ui, es: es.ui };
    translations.es = { cmnd: es.cmnd || {}, select: es.select || {} };
  }
  // English words for the choices and the commands, where the port words them otherwise than the game's labels
  const en = JSON.parse(fs.readFileSync(path.join(EN_DIR, 'words.json'), 'utf-8'));
  translations.en = { cmnd: en.cmnd, select: en.select };
  // Brazilian Portuguese: speakers, commands, choices and menu words in a file of their own, as Spanish has.
  const ptPath = path.join(PT_DIR, 'translations.json');
  if (fs.existsSync(ptPath)) {
    const pt = JSON.parse(fs.readFileSync(ptPath, 'utf-8'));
    for (const kind of ['speakers', 'locations']) {
      for (const [jp, word] of Object.entries(pt[kind] || {})) {
        translations[kind][jp] = { ...translations[kind][jp], pt: word };
      }
    }
    if (pt.ui) translations.ui = { ...translations.ui, pt: pt.ui };
    translations.pt = { cmnd: pt.cmnd || {}, select: pt.select || {} };
  }

  const linesTextNow = readLinesText();
  const enLines = new Map(Object.entries(linesTextNow?.en || {}));
  const ptLines = new Map(Object.entries(linesTextNow?.pt || {}));

  // Parse all 62 scripts up front (~40ms total)
  const scripts = new Map();
  for (const entry of sets.text.list) {
    const fd = fds.get(entry.lb5Path);
    const raw = readSlice(fd, entry.offset, entry.size);
    const txt = decryptScript(raw);
    const parsed = parseScript(entry.name, txt);
    for (const fix of LINE_ID_FIXES) {
      if (!fix.scripts.includes(parsed.stem)) continue;
      for (const ins of parsed.instructions) {
        if (ins.op === 'dialogue' && ins.id === fix.id && ins.jp === fix.jp) ins.id = fix.to;
      }
    }
    scripts.set(parsed.stem, parsed);
  }

  // Extract album CG list from albumpanel.set across all scripts + testalbum2.txt
  // a picture or a film of the album: in any set, as the trimmed 740-wide set has only what the others lack
  const hasPicture = (cg) => ['eve2048', 'eve1024', 'event', 'film2048', 'film1024'].some((arc) => sets[arc].map.has(cg));
  const albumCgs = [];
  const albumSeen = new Set();
  for (const parsed of scripts.values()) {
    for (const ins of parsed.instructions) {
      if (ins.op === 'cmd' && (ins.cmd === 'albumpanel.set' || ins.cmd === 'albumpanel.setJump')) {
        const cg = (ins.args[0] || '').trim().toLowerCase();
        if (cg && !albumSeen.has(cg)) {
          if (hasPicture(cg)) {
            albumSeen.add(cg);
            albumCgs.push(cg);
          }
        }
      }
    }
  }
  // Ensure key iconic scenes & SE bonus scenes are included cleanly in CG gallery order
  for (const parsed of [scripts.get('ja001'), scripts.get('ja002'), scripts.get('ja003')]) {
    if (!parsed) continue;
    for (const ins of parsed.instructions) {
      if (ins.op === 'cmd' && ins.cmd === '%s' && ins.args[0]) {
        const cg = ins.args[0].trim().toLowerCase();
        if (!albumSeen.has(cg) && hasPicture(cg)) {
          albumSeen.add(cg);
          albumCgs.push(cg);
        }
      }
    }
  }

  const pngCache = new LruCache(450);
  const dfsCache = new LruCache(24);

  // what an entry is: a WebP copy's says, an archive's is told by its first bytes
  const head = (e) => readSlice(fds.get(e.lb5Path), e.offset, 4);
  const isPicture = (e) => (e.kind ? e.kind === 'picture' : [0x88888888, 0x88888899].includes(head(e).readUInt32LE(0)));
  const isFilm = (e) => (e.kind ? e.kind === 'film' : ['DFS1', 'DFS0'].includes(head(e).toString('ascii')));
  const readWebp = (e, [offset, size] = [e.offset, e.size]) => readSlice(fds.get(e.file), offset, size);

  /** A picture, looked for in the sets in pictureOrder's order (asset-paths.js). */
  function findImageEntry(name, preferredArc, set = null, only = false) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const bmpName = `${key}.bmp`;
    for (const arc of pictureOrder(preferredArc, set, only)) {
      const idx = sets[arc];
      if (!idx) continue;
      const hit = idx.map.get(bmpName) || idx.map.get(key);
      // the 740-wide set holds films too
      if (hit && isPicture(hit)) return hit;
    }
    return null;
  }

  /**
   * The largest set holding `name` as a picture or a film: 2 (eve2048 / film2048), 1 (eve1024 / film1024),
   * 0 (event), -1 none. The album's captions name a picture's size from it (0x406500 on).
   */
  function getImageTier(name) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const has = (arc, ext) => !!(sets[arc] && sets[arc].map.get(`${key}.${ext}`));
    if (has('eve2048', 'bmp') || has('film2048', 'zdf')) return 2;
    if (has('eve1024', 'bmp') || has('film1024', 'zdf')) return 1;
    if (has('event', 'bmp') || has('event', 'zdf')) return 0;
    return -1;
  }

  function decodeEntry(entry) {
    const fd = fds.get(entry.lb5Path);
    const buf = readSlice(fd, entry.offset, entry.size);
    return decodeBp3(buf);
  }

  /** What the page is sent for a picture: its WebP as it is stored, or the archive's picture as PNG. */
  function sendable(entry) {
    const { archive } = entry;
    if (entry.kind) return { data: readWebp(entry), mime: 'image/webp', width: entry.width, height: entry.height, archive };
    const cacheKey = `${entry.lb5Path}:${entry.offset}`;
    let hit = pngCache.get(cacheKey);
    if (!hit) {
      const img = decodeEntry(entry);
      hit = { data: encodePng(img.width, img.height, img.rgba, 4), mime: 'image/png', width: img.width, height: img.height, archive };
      pngCache.set(cacheKey, hit);
    }
    return hit;
  }

  /** A picture, as findImageEntry finds it. Its mask, if it has one, is laid over it in the page. */
  function getImage(name, opts = {}) {
    const set = [0, 1, 2].includes(opts.set) ? opts.set : null;
    const entry = findImageEntry(name, opts.arc || undefined, set, !!opts.only);
    return entry ? sendable(entry) : null;
  }

  /** A face from the 455 x 512 set, the largest of the three (sub_0042ff30 at FACE_TEXTURE_SIZE=3). */
  function getFace(name) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const entry = sets.face1024.map.get(key);
    return entry ? sendable(entry) : null;
  }

  /**
   * Where a film is: the sets the picture setting allows, largest first, as the original looks for one, then
   * the 740-wide set, which holds pictures too (filmOrder, asset-paths.js).
   */
  function findFilmEntry(name, set = 2) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const zdfName = `${key}.zdf`;
    for (const arc of filmOrder(set)) {
      const entry = sets[arc]?.map.get(zdfName) || sets[arc]?.map.get(key) || null;
      if (entry && (arc !== 'event' || isFilm(entry))) return entry;
    }
    return null;
  }

  function getZdf(name, set = 2) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const cacheKey = `${set}:${key}`;
    const cached = dfsCache.get(cacheKey);
    if (cached) return cached;

    const entry = findFilmEntry(name, set);
    if (!entry) return null;
    if (entry.kind) {
      const { archive, width, height, xo, yo, frames } = entry;
      return { archive, width, height, numFrames: frames.length, xo, yo, webp: entry };
    }

    const buf = readSlice(fds.get(entry.lb5Path), entry.offset, entry.size);
    const decoded = decodeDfs(buf);
    const record = {
      archive: entry.archive,
      width: decoded.width,
      height: decoded.height,
      numFrames: decoded.numFrames,
      xo: decoded.xo,
      yo: decoded.yo,
      frames: decoded.frames,
      framePngs: new Array(decoded.numFrames).fill(null),
    };
    dfsCache.set(cacheKey, record);
    return record;
  }

  /** A film's frame: its WebP as it is stored, or the archive's frame as PNG. */
  function getZdfFrame(name, idx, set = 2) {
    const zdf = getZdf(name, set);
    if (!zdf || !Number.isInteger(idx) || idx < 0 || idx >= zdf.numFrames) return null;
    if (zdf.webp) return { data: readWebp(zdf.webp, zdf.webp.frames[idx]), mime: 'image/webp' };
    if (!zdf.framePngs[idx]) {
      zdf.framePngs[idx] = encodePng(zdf.width, zdf.height, zdf.frames[idx], 4);
    }
    return { data: zdf.framePngs[idx], mime: 'image/png' };
  }

  /**
   * A line's picture as PNG, for lang='en', 'pt', or a patch's language ('ru', 'es'). English and Portuguese
   * are lettered from their text (en-lines.mjs). In a patch's language: the authentic 1997 BP2, black made
   * transparent, if its TEXTBMP.DAT has the line, and otherwise the English picture (the scenes new in 2006).
   * Portuguese uses its own lettered picture when the line is present, and otherwise the English picture.
   */
  function getSubtitle(lang, id) {
    const key = id.replace(/\.[^.]+$/, '').toLowerCase();
    const patch = PATCH_LANGS.includes(lang) ? patchTextBmp[lang] : null;
    const hasPatch = !!patch && patch.map.has(key) && !LEFT_IN_JAPANESE[lang].has(key);
    const hasPt = lang === 'pt' && ptLines.has(key);
    const effectiveLang = hasPatch ? lang : hasPt ? 'pt' : 'en';
    const source = (patch && !hasPatch) || (lang === 'pt' && !hasPt) ? 'en-fallback' : effectiveLang;
    const cacheKey = `sub:${effectiveLang}:${key}`;
    const hit = pngCache.get(cacheKey);
    if (hit) return { ...hit, source };

    let width;
    let height;
    let rgba;
    if (hasPatch) {
      const entry = patch.map.get(key);
      const decoded = decodeBp2(readSlice(fds.get(entry.datPath), entry.offset, entry.size));
      ({ width, height } = decoded);
      rgba = makeSubtitleRgba(width, height, decoded.rgba);
    } else if (hasPt) {
      ({ width, height, rgba } = drawEnglishLine(ptLines.get(key)));
    } else {
      if (!enLines.has(key)) return null;
      ({ width, height, rgba } = drawEnglishLine(enLines.get(key)));
    }
    // The 1997 pictures are 28 px high (a few 24 to 36), this game's own 44. The game places a line, and the
    // faces above it, by the height of its picture, so a patch's line is given the same 44 px, its text in
    // the middle; otherwise Russian and Spanish sit lower than English and the faces drop with them.
    if (hasPatch && height < LINE_BITMAP_H) {
      const padded = Buffer.alloc(width * LINE_BITMAP_H * 4);
      rgba.copy(padded, Math.floor((LINE_BITMAP_H - height) / 2) * width * 4);
      rgba = padded;
      height = LINE_BITMAP_H;
    }
    const result = { data: encodePng(width, height, rgba, 4), mime: 'image/png', width, height };
    pngCache.set(cacheKey, result);
    return { ...result, source };
  }

  function findAudio(name, preferredArc) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    for (const arc of soundOrder(preferredArc)) {
      // the converted copy when there is one: it is what plays once the WAV archives are gone
      const hit = sound?.archives[arc]?.get(key) || bins[arc]?.map.get(key);
      if (hit) return hit;
    }
    return null;
  }

  return {
    seDir,
    sets,
    bins,
    sound,
    pictures,
    webp,
    fds,
    scripts,
    ruTextBmp,
    patchTextBmp,
    enLines,
    ptLines,
    translations,
    albumCgs,
    findImageEntry,
    findFilmEntry,
    getImage,
    getImageTier,
    getFace,
    getZdf,
    getZdfFrame,
    getSubtitle,
    findAudio,
  };
}

/**
 * How long a browser may keep a picture (a picture, a face, a film's frame, a line) before it asks again.
 * A picture has one address for good, so a changed one reaches a player who has been before only after
 * this long. The static copy sends the same (scripts/build-pages.mjs).
 */
export const PICTURE_CACHE = `public, max-age=${30 * 24 * 60 * 60}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
};

function sendJson(res, obj, status = 200) {
  const body = Buffer.from(JSON.stringify(obj), 'utf-8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

/** Turn a matched "bytes=a-b" header into [start, end]; "bytes=-N" means the last N bytes. */
function resolveByteRange(m, totalSize) {
  if (!m[1] && m[2]) {
    return [Math.max(0, totalSize - Number.parseInt(m[2], 10)), totalSize - 1];
  }
  const start = m[1] ? Number.parseInt(m[1], 10) : 0;
  const end = m[2] ? Math.min(totalSize - 1, Number.parseInt(m[2], 10)) : totalSize - 1;
  return [start, end];
}

function sendBinarySlice(req, res, fd, baseOffset, totalSize, contentType) {
  const range = req.headers.range;
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const [start, end] = resolveByteRange(m, totalSize);
      if (start > end || start >= totalSize) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      const chunkLen = end - start + 1;
      const buf = readSlice(fd, baseOffset + start, chunkLen);
      res.writeHead(206, {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkLen,
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(buf);
      return;
    }
  }
  const buf = readSlice(fd, baseOffset, totalSize);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': totalSize,
    'Cache-Control': 'public, max-age=3600',
  });
  res.end(buf);
}

function serveStaticFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const range = req.headers.range;

  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const [start, end] = resolveByteRange(m, stat.size);
      if (start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      });
      pipeFile(fs.createReadStream(filePath, { start, end }), res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': stat.size,
    'Cache-Control': ext === '.mp4' ? 'public, max-age=86400' : 'no-cache',
  });
  pipeFile(fs.createReadStream(filePath), res);
}

/** Sends a file's stream. A file that cannot be read on the way ends the answer; left alone, it would end the server. */
function pipeFile(stream, res) {
  stream.on('error', (err) => {
    console.error('[gos-se-web] Read error:', err.message);
    res.destroy(err);
  });
  stream.pipe(res);
}

const CHAPTERS = [
  { id: 'ava011', label: '0,0', en: 'Prologue — Mysterious Moving Object', ru: 'Пролог — Загадочный объект в небе', es: 'Prólogo — Un misterioso objeto en movimiento', pt: 'Prólogo: objeto misterioso em movimento', ja: 'プロローグ・謎の移動物体', tag: 'story' },
  { id: 'ava021', label: '', en: 'Chapter 1 — Mana Kirishima Transfers In', ru: 'Глава 1 — Новенькая Мана Кирисима', es: 'Capítulo 1 — Llega Mana Kirishima, la alumna nueva', pt: 'Capítulo 1: a transferência de Mana Kirishima', ja: '第1章・霧島マナ転校', tag: 'story' },
  { id: 'game01', label: '', en: 'Chapter 2 — First Day at School (Exploration)', ru: 'Глава 2 — Первый день в школе (Исследование)', es: 'Capítulo 2 — Primer día en el instituto (Exploración)', pt: 'Capítulo 2: primeiro dia na escola (exploração)', ja: '第2章・初めての学校（探索）', tag: 'adventure' },
  { id: 'game02', label: '', en: 'Chapter 3 — Exploring NERV HQ', ru: 'Глава 3 — Исследование штаба NERV', es: 'Capítulo 3 — Explorando el cuartel de NERV', pt: 'Capítulo 3: explorando o QG da NERV', ja: '第3章・ネルフ本部探索', tag: 'adventure' },
  { id: 'ja001', label: '', en: '2006 SE Bonus — Asuka & Shinji Accidental Date', ru: 'Бонус 2006 — Случайное свидание Аски и Синдзи', es: 'Extra de 2006 — La cita accidental de Asuka y Shinji', pt: 'Extra 2006: o encontro acidental de Asuka e Shinji', ja: '特別編・アスカとシンジのお留守番・偶然デート編', tag: 'se' },
  { id: 'ava025b', label: '', en: 'Chapter 4 — Hakone Date Course Choice', ru: 'Глава 4 — Выбор маршрута свидания в Хаконэ', es: 'Capítulo 4 — La ruta de la cita en Hakone', pt: 'Capítulo 4: a escolha do passeio em Hakone', ja: '第4章・箱根デートコース選択', tag: 'choice' },
  { id: 'ava026', label: '', en: 'Chapter 5 — Date with Mana', ru: 'Глава 5 — Свидание с Маной', es: 'Capítulo 5 — La cita con Mana', pt: 'Capítulo 5: o encontro com a Mana', ja: '第5章・マナとのデート', tag: 'story' },
  { id: 'ja002', label: '', en: '2006 SE Bonus — Mana, Musashi & Keita Military Academy', ru: 'Бонус 2006 — Военная академия: Мана, Мусаси и Кейта', es: 'Extra de 2006 — Mana, Musashi y Keita en la academia militar', pt: 'Extra 2006: Mana, Musashi e Keita na academia militar', ja: '特別編・マナとムサシとケイタの兵学校', tag: 'se' },
  { id: 'ava036', label: '', en: 'Chapter 6 — Trident Out of Control', ru: 'Глава 6 — «Трайдент» выходит из-под контроля', es: 'Capítulo 6 — El Trident, fuera de control', pt: 'Capítulo 6: o Trident fora de controle', ja: '第6章・トライデント暴走', tag: 'story' },
  { id: 'ava039b', label: '何処園公園・ベンチ', en: 'Climax — Final Ending Choice (4 Endings)', ru: 'Кульминация — Выбор финала (4 концовки)', es: 'Clímax — La elección del final', pt: 'Clímax: a escolha do final (4 finais)', ja: 'クライマックス・エンディング分岐', tag: 'choice' },
  { id: 'ava041', label: '', en: 'Ending A — Asuka Route ("I Like Asuka")', ru: 'Концовка A — Ветка Аски', es: 'Final A — La ruta de Asuka', pt: 'Final A: rota da Asuka ("Eu gosto da Asuka")', ja: 'エンディングA・アスカのことが好きだ', tag: 'ending' },
  { id: 'ava042', label: '', en: 'Ending B — Mana Route ("Train to Bring Mana Back")', ru: 'Концовка B — Ветка Маны (Поезд)', es: 'Final B — La ruta de Mana (el tren)', pt: 'Final B: rota da Mana (o trem)', ja: 'エンディングB・列車でマナを連れ帰る', tag: 'ending' },
  { id: 'ava043', label: '', en: 'Ending C — Kaji Route ("Talk with Kaji")', ru: 'Концовка C — Ветка Кадзи', es: 'Final C — La ruta de Kaji', pt: 'Final C: rota do Kaji (conversar com o Kaji)', ja: 'エンディングC・加持さんに逢って相談', tag: 'ending' },
  { id: 'ja003', label: '', en: 'Ending D (2006 SE New Ending) — Mana & Shinji', ru: 'Концовка D (новый финал 2006) — Мана и Синдзи', es: 'Final D (el final nuevo de 2006) — Mana y Shinji', pt: 'Final D (final novo de 2006): Mana e Shinji', ja: '特別編新エンディング・霧島マナとシンジ', tag: 'se' },
];

/**
 * Each story script's place in the story: the scripts `load` one another from the prologue on, one after
 * another up to the climax, whose endings share the place after it. The chapter list uses it to know which
 * chapters a player has reached. Scripts off that path (title, album, tests) have none.
 */
export function storyOrder(store) {
  const stemOf = (s) => String(s || '').trim().replace(/\.[^.]+$/, '').toLowerCase();
  const loads = new Map();
  for (const [stem, s] of store.scripts) {
    const outs = new Set();
    for (const x of s.instructions || []) if (x.op === 'load' && x.target) outs.add(stemOf(x.target));
    outs.delete('starmenu');
    loads.set(stemOf(stem), [...outs]);
  }
  const order = {};
  let level = ['ava011'];
  for (let n = 0; level.length; n++) {
    const next = [];
    for (const stem of level) {
      if (stem in order) continue;
      order[stem] = n;
      next.push(...(loads.get(stem) || []));
    }
    level = next;
  }
  return order;
}

/** What the page is told of the game at /api/info (and a static copy's data/info.json). */
export function siteInfo(store) {
  return {
    scriptsCount: store.scripts.size,
    enSubtitlesCount: store.enLines.size,
    ptSubtitlesCount: store.ptLines.size,
    ruSubtitlesCount: store.ruTextBmp.map.size,
    esSubtitlesCount: store.patchTextBmp.es.map.size,
    albumCount: store.albumCgs.length,
    hasOpeningMovie: fs.existsSync(path.join(PUBLIC_DIR, 'movie', 'opening.mp4')),
    chapters: CHAPTERS,
    storyOrder: storyOrder(store),
  };
}

/** The text of every line (data/lines.json), or null when there is none: the lines stay pictures then. */
export function readLinesText() {
  try {
    const j = JSON.parse(fs.readFileSync(LINES_PATH, 'utf-8'));
    return { en: j.en || {}, ru: j.ru || {}, es: j.es || {}, pt: j.pt || {} };
  } catch {
    return null;
  }
}

export function startServer(port = PORT) {
  const store = createAssetStore();
  const ruIdList = Array.from(store.ruTextBmp.map.keys());
  const linesText = readLinesText();

  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let p;
      try {
        p = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad request');
        return;
      }

      // a static copy (scripts/build-pages.mjs) lists its files here; served from the server, the page asks it
      if (p === '/site.json') {
        return sendJson(res, null);
      }
      if (p === '/api/info') {
        return sendJson(res, siteInfo(store));
      }

      if (p === '/api/translations') {
        return sendJson(res, store.translations);
      }

      if (p === '/api/lines') {
        if (!linesText) {
          res.writeHead(404);
          res.end('No line text (data/lines.json)');
          return;
        }
        return sendJson(res, linesText);
      }

      if (p === '/api/sub-manifest') {
        return sendJson(res, { ruIds: ruIdList });
      }

      if (p === '/api/album') {
        return sendJson(res, { cgs: store.albumCgs });
      }

      if (p.startsWith('/api/script/')) {
        const stem = p.slice('/api/script/'.length).replace(/\.[^.]+$/, '').toLowerCase();
        const parsed = store.scripts.get(stem);
        if (!parsed) return sendJson(res, { error: `Script not found: ${stem}` }, 404);
        return sendJson(res, parsed);
      }

      if (p.startsWith('/api/imgtier/')) {
        return sendJson(res, { tier: store.getImageTier(p.slice('/api/imgtier/'.length)) });
      }

      if (p.startsWith('/api/img/')) {
        const name = p.slice('/api/img/'.length);
        const arc = url.searchParams.get('arc') || '';
        const set = url.searchParams.has('set') ? Number.parseInt(url.searchParams.get('set'), 10) : null;
        const img = store.getImage(name, { arc, set, only: url.searchParams.get('only') === '1' });
        if (!img) {
          res.writeHead(404);
          res.end(`Image not found: ${name}`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': img.mime,
          'Content-Length': img.data.length,
          'X-Image-Archive': img.archive,
          'X-Image-Width': String(img.width),
          'X-Image-Height': String(img.height),
          'Cache-Control': PICTURE_CACHE,
        });
        res.end(img.data);
        return;
      }

      if (p.startsWith('/api/face/')) {
        const name = p.slice('/api/face/'.length);
        const img = store.getFace(name);
        if (!img) {
          res.writeHead(404);
          res.end(`Face not found: ${name}`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': img.mime,
          'Content-Length': img.data.length,
          'X-Image-Archive': img.archive,
          'X-Image-Width': String(img.width),
          'X-Image-Height': String(img.height),
          'Cache-Control': PICTURE_CACHE,
        });
        res.end(img.data);
        return;
      }

      if (p.startsWith('/api/zdf/')) {
        const rest = p.slice('/api/zdf/'.length).split('/');
        const name = rest[0];
        const setArg = Number.parseInt(url.searchParams.get('set') ?? '2', 10);
        const set = [0, 1, 2].includes(setArg) ? setArg : 2;
        if (rest[1] === 'meta') {
          const zdf = store.getZdf(name, set);
          if (!zdf) return sendJson(res, { error: `ZDF not found: ${name}` }, 404);
          return sendJson(res, {
            name,
            archive: zdf.archive,
            width: zdf.width,
            height: zdf.height,
            numFrames: zdf.numFrames,
            xo: zdf.xo,
            yo: zdf.yo,
          });
        }
        if (rest[1] === 'frame' && rest[2] !== undefined) {
          const idx = Number.parseInt(rest[2], 10);
          const frame = store.getZdfFrame(name, idx, set);
          if (!frame) {
            res.writeHead(404);
            res.end(`ZDF frame not found: ${name}/${idx}`);
            return;
          }
          res.writeHead(200, {
            'Content-Type': frame.mime,
            'Content-Length': frame.data.length,
            'Cache-Control': PICTURE_CACHE,
          });
          res.end(frame.data);
          return;
        }
      }

      if (p.startsWith('/api/sub/')) {
        const [, , , lang, ...idParts] = p.split('/');
        const id = idParts.join('/');
        const sub = store.getSubtitle(lang, id);
        if (!sub) {
          res.writeHead(404);
          res.end(`Subtitle not found: ${lang}/${id}`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': sub.mime,
          'Content-Length': sub.data.length,
          'X-Sub-Source': sub.source,
          'X-Image-Width': String(sub.width),
          'X-Image-Height': String(sub.height),
          'Cache-Control': PICTURE_CACHE,
        });
        res.end(sub.data);
        return;
      }

      if (p.startsWith('/api/audio/')) {
        const name = p.slice('/api/audio/'.length);
        const arc = url.searchParams.get('arc') || undefined;
        const entry = store.findAudio(name, arc);
        if (!entry) {
          res.writeHead(404);
          res.end(`Audio not found: ${name}`);
          return;
        }
        if (entry.file) {
          const fd = fs.openSync(entry.file, 'r');
          try {
            return sendBinarySlice(req, res, fd, 0, entry.size, entry.mime);
          } finally {
            fs.closeSync(fd);
          }
        }
        const fd = store.fds.get(entry.binPath);
        return sendBinarySlice(req, res, fd, entry.offset, entry.size, 'audio/wav');
      }

      // Static files in public/
      const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      const safePath = path.resolve(PUBLIC_DIR, rel);
      // inside public/, not merely beginning with its name: a folder beside it named public-old would too
      if (safePath !== PUBLIC_DIR && !safePath.startsWith(PUBLIC_DIR + path.sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      serveStaticFile(req, res, safePath);
    } catch (err) {
      console.error('[gos-se-web] Request error:', req.url, err);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(String(err?.message || err));
    }
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`[gos-se-web] Listening at http://127.0.0.1:${port}`);
    console.log(`[gos-se-web] 2006 SE assets: ${store.seDir}`);
    console.log(`[gos-se-web] Loaded ${store.scripts.size} scripts, ${store.enLines.size} EN lines, ${ruIdList.length} 1997 RU bitmaps, ${store.patchTextBmp.es.map.size} 1997 ES bitmaps, ${store.albumCgs.length} CGs.`);
    if (store.sound) console.log(`[gos-se-web] Sound: the converted copy in ${store.sound.dir}.`);
    if (store.webp) console.log(`[gos-se-web] Pictures: the lossless WebP copy in ${store.webp.dir}.`);
    if (store.pictures) console.log(`[gos-se-web] Pictures: the trimmed copy in ${store.pictures.dir}.`);
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
