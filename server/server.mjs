import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyAndMask,
  applyColorKey,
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const RU_DIR = path.join(PROJECT_ROOT, 'data', 'ru');
// The text of every line, read from the subtitle pictures: the page letters a line with it when a font other
// than the original is picked in Settings.
const LINES_PATH = path.join(PROJECT_ROOT, 'data', 'lines.json');

const LOCAL_GAME_DATA = path.join(PROJECT_ROOT, 'game-data');
const DEFAULT_SE_DIR = fs.existsSync(path.join(LOCAL_GAME_DATA, 'text.idx'))
  ? LOCAL_GAME_DATA
  : path.join(os.homedir(), 'Downloads', 'Neon Genesis Evangelion Girlfriend of Steel Special Edition');
const SE_DIR = process.env.GOS_SE_DIR || DEFAULT_SE_DIR;
const LINE_BITMAP_H = 44; // height of one line of this game's own text pictures
// Lines the 1997 Russian patch carries but never translated: their pictures still hold the Japanese text.
// Russian mode shows the English line for them, as it does for the scenes the patch does not have at all.
const RU_LEFT_IN_JAPANESE = new Set([
  'a223059', 'a28043', 'a28209', 'a390102', 'g06012', 'g06015', 'g07005', 'g07007', 'g11039', 'g19b017',
  'g19c009',
]);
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

export function createAssetStore(seDir = SE_DIR, ruDir = RU_DIR) {
  if (!fs.existsSync(path.join(seDir, 'text.idx'))) {
    throw new Error(`2006 SE directory not found or missing text.idx: ${seDir}`);
  }

  const lb5Names = [
    'text', 'textbmp', 'bg02', 'frame', 'face1024', 'face512', 'face',
    'eve1024', 'eve2048', 'event', 'film1024', 'film2048', 'stafroll',
  ];
  const lb5 = {};
  const fds = new Map();

  for (const base of lb5Names) {
    lb5[base] = readLb5Index(seDir, base);
    fds.set(lb5[base].lb5Path, fs.openSync(lb5[base].lb5Path, 'r'));
  }

  const binNames = ['music', 'se', 'voice'];
  const bins = {};
  for (const base of binNames) {
    bins[base] = readBinIndex(seDir, base);
    fds.set(bins[base].binPath, fs.openSync(bins[base].binPath, 'r'));
  }

  const ruTextBmp = readRuTextBmpIndex(ruDir);
  if (fs.existsSync(ruTextBmp.datPath)) {
    fds.set(ruTextBmp.datPath, fs.openSync(ruTextBmp.datPath, 'r'));
  }

  const translationsPath = path.join(ruDir, 'se_translations.json');
  const translations = fs.existsSync(translationsPath)
    ? JSON.parse(fs.readFileSync(translationsPath, 'utf-8'))
    : { lines: {}, speakers: {}, cmnd: {}, select: {}, locations: {}, ui: {} };

  // Parse all 62 scripts up front (~40ms total)
  const scripts = new Map();
  for (const entry of lb5.text.list) {
    const fd = fds.get(entry.lb5Path);
    const raw = readSlice(fd, entry.offset, entry.size);
    const txt = decryptScript(raw);
    const parsed = parseScript(entry.name, txt);
    scripts.set(parsed.stem, parsed);
  }

  // Extract album CG list from albumpanel.set across all scripts + testalbum2.txt
  const albumCgs = [];
  const albumSeen = new Set();
  for (const parsed of scripts.values()) {
    for (const ins of parsed.instructions) {
      if (ins.op === 'cmd' && (ins.cmd === 'albumpanel.set' || ins.cmd === 'albumpanel.setJump')) {
        const cg = (ins.args[0] || '').trim().toLowerCase();
        if (cg && !albumSeen.has(cg)) {
          if (lb5.eve1024.map.has(cg) || lb5.event.map.has(cg) || lb5.eve2048.map.has(cg)) {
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
        if (!albumSeen.has(cg) && (lb5.eve1024.map.has(cg) || lb5.event.map.has(cg))) {
          albumSeen.add(cg);
          albumCgs.push(cg);
        }
      }
    }
  }

  const pngCache = new LruCache(450);
  const dfsCache = new LruCache(24);

  /**
   * Where a picture is looked for. `set` is the game's EVENT_TEXTURE_SIZE setting less one (0, 1 or 2): the
   * original tries the 1894-wide set only at 2, the 1024-wide set at 1 and 2, and the 740-wide set always
   * (sub_00432bf0); the sets it would not try come last here, so that a picture is still found. `only` keeps
   * the search to `preferredArc` (the title's picture is always the 740-wide one).
   */
  function findImageEntry(name, preferredArc, set = null, only = false) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const bmpName = `${key}.bmp`;
    const sets = set === 2 ? ['eve2048', 'eve1024', 'event']
      : set === 1 ? ['eve1024', 'event', 'eve2048']
        : set === 0 ? ['event', 'eve1024', 'eve2048']
          : ['eve1024', 'event', 'eve2048'];
    const rest = [...sets, 'bg02', 'frame', 'stafroll'];
    const order = only && preferredArc ? [preferredArc] : preferredArc ? [preferredArc, ...rest] : rest;
    for (const arc of order) {
      const idx = lb5[arc];
      if (!idx) continue;
      const hit = idx.map.get(bmpName) || idx.map.get(key);
      if (hit) {
        // Skip DFS inside event.lb5 when looking for a static image
        const fd = fds.get(hit.lb5Path);
        const hdr = readSlice(fd, hit.offset, 4);
        const m = hdr.readUInt32LE(0);
        if (m === 0x88888888 || m === 0x88888899) return hit;
      }
    }
    return null;
  }

  /**
   * The largest set holding `name` as a picture or a film: 2 (eve2048 / film2048), 1 (eve1024 / film1024),
   * 0 (event), -1 none. The album's captions name a picture's size from it (0x406500 on).
   */
  function getImageTier(name) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const has = (arc, ext) => !!(lb5[arc] && lb5[arc].map.get(`${key}.${ext}`));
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

  function getImagePng(name, opts = {}) {
    const arc = opts.arc || '';
    const keyMode = opts.key || 'none';
    const maskName = opts.mask || '';
    const set = [0, 1, 2].includes(opts.set) ? opts.set : null;
    const cacheKey = `img:${arc}:${set ?? ''}:${opts.only ? 1 : 0}:${name.toLowerCase()}:${keyMode}:${maskName.toLowerCase()}`;
    const hit = pngCache.get(cacheKey);
    if (hit) return hit;

    const entry = findImageEntry(name, arc || undefined, set, !!opts.only);
    if (!entry) return null;
    const img = decodeEntry(entry);
    let rgba = img.rgba;

    if (maskName) {
      const maskEntry = findImageEntry(maskName, entry.archive);
      if (maskEntry) {
        const maskImg = decodeEntry(maskEntry);
        rgba = applyAndMask(img, maskImg);
      }
    } else if (!img.hasAlpha && keyMode !== 'none') {
      rgba = applyColorKey(rgba, keyMode);
    }

    const png = encodePng(img.width, img.height, rgba, 4);
    const result = { png, width: img.width, height: img.height, archive: entry.archive };
    pngCache.set(cacheKey, result);
    return result;
  }

  /**
   * `set` names the face set the game's FACE_TEXTURE_SIZE setting selects ('face', 'face512' or 'face1024').
   * The original then tries that set and the smaller ones (sub_0042ff30); the larger ones come last here so
   * that a picture is still found. Without `set` the largest set that has the picture is used.
   */
  function getFacePng(name, set = '') {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const order = ['face1024', 'face512', 'face'];
    const first = order.includes(set) ? set : '';
    const cacheKey = `face:${first}:${key}`;
    const hit = pngCache.get(cacheKey);
    if (hit) return hit;

    let entry = null;
    const from = order.indexOf(first);
    for (const arc of first ? [...order.slice(from), ...order.slice(0, from).reverse()] : order) {
      entry = lb5[arc]?.map.get(key) || null;
      if (entry) break;
    }
    if (!entry) return null;
    const img = decodeEntry(entry);
    const png = encodePng(img.width, img.height, img.rgba, 4);
    const result = { png, width: img.width, height: img.height, archive: entry.archive };
    pngCache.set(cacheKey, result);
    return result;
  }

  function getZdf(name, set = 2) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const cacheKey = `${set}:${key}`;
    const cached = dfsCache.get(cacheKey);
    if (cached) return cached;

    const zdfName = `${key}.zdf`;
    // The sets the picture setting allows, largest first, as the original looks for a film; the 1894-wide
    // set only holds a few films.
    let entry = null;
    for (const arc of set >= 2 ? ['film2048', 'film1024'] : set === 1 ? ['film1024'] : []) {
      entry = lb5[arc]?.map.get(zdfName) || lb5[arc]?.map.get(key) || null;
      if (entry) break;
    }
    if (!entry) {
      const cand = lb5.event.map.get(zdfName) || lb5.event.map.get(key);
      if (cand) {
        const hdr = readSlice(fds.get(cand.lb5Path), cand.offset, 4).toString('ascii');
        if (hdr === 'DFS1' || hdr === 'DFS0') entry = cand;
      }
    }
    if (!entry) return null;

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

  function getZdfFramePng(name, idx, set = 2) {
    const zdf = getZdf(name, set);
    if (!zdf || idx < 0 || idx >= zdf.numFrames) return null;
    if (!zdf.framePngs[idx]) {
      zdf.framePngs[idx] = encodePng(zdf.width, zdf.height, zdf.frames[idx], 4);
    }
    return zdf.framePngs[idx];
  }

  /**
   * Serve subtitle PNG for lang='en' or lang='ru'.
   * In 'ru' mode: returns authentic 1997 Russian BP2 if present in TEXTBMP.DAT,
   * otherwise falls back to authentic 2006 SE English BP3 (for new 2006 SE scenes!).
   */
  function getSubtitlePng(lang, id) {
    const key = id.replace(/\.[^.]+$/, '').toLowerCase();
    const hasRu = ruTextBmp.map.has(key) && !RU_LEFT_IN_JAPANESE.has(key);
    const effectiveLang = (lang === 'ru' && hasRu) ? 'ru' : 'en';
    const source = (lang === 'ru' && !hasRu) ? 'en-fallback' : effectiveLang;
    const cacheKey = `sub:${effectiveLang}:${key}`;
    const hit = pngCache.get(cacheKey);
    if (hit) return { ...hit, source };

    let decoded = null;
    if (effectiveLang === 'ru') {
      const entry = ruTextBmp.map.get(key);
      if (!entry) return null;
      const buf = readSlice(fds.get(entry.datPath), entry.offset, entry.size);
      decoded = decodeBp2(buf);
    } else {
      const entry = lb5.textbmp.map.get(key);
      if (!entry) return null;
      decoded = decodeEntry(entry);
    }

    let rgba = makeSubtitleRgba(decoded.width, decoded.height, decoded.rgba);
    let height = decoded.height;
    // The 1997 pictures are 28 px high (a few 24 to 36), this game's own 44. The game places a line, and the
    // faces above it, by the height of its picture, so a Russian line is given the same 44 px, its text in
    // the middle; otherwise Russian sits lower than English and the faces drop with it.
    if (effectiveLang === 'ru' && height < LINE_BITMAP_H) {
      const padded = Buffer.alloc(decoded.width * LINE_BITMAP_H * 4);
      rgba.copy(padded, Math.floor((LINE_BITMAP_H - height) / 2) * decoded.width * 4);
      rgba = padded;
      height = LINE_BITMAP_H;
    }
    const png = encodePng(decoded.width, height, rgba, 4);
    const result = { png, width: decoded.width, height };
    pngCache.set(cacheKey, result);
    return { ...result, source };
  }

  function findAudio(name, preferredArc) {
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const order = preferredArc
      ? [preferredArc, 'voice', 'se', 'music']
      : ['voice', 'se', 'music'];
    for (const arc of order) {
      const hit = bins[arc]?.map.get(key);
      if (hit) return hit;
    }
    return null;
  }

  return {
    seDir,
    lb5,
    bins,
    fds,
    scripts,
    ruTextBmp,
    translations,
    albumCgs,
    getImagePng,
    getImageTier,
    getFacePng,
    getZdf,
    getZdfFramePng,
    getSubtitlePng,
    findAudio,
  };
}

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
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': stat.size,
    'Cache-Control': ext === '.mp4' ? 'public, max-age=86400' : 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

const CHAPTERS = [
  { id: 'ava011', label: '0,0', en: 'Prologue — Mysterious Moving Object', ru: 'Пролог — Загадочный объект в небе', ja: 'プロローグ・謎の移動物体', tag: 'story' },
  { id: 'ava021', label: '', en: 'Chapter 1 — Mana Kirishima Transfers In', ru: 'Глава 1 — Новенькая Мана Кирисима', ja: '第1章・霧島マナ転校', tag: 'story' },
  { id: 'game01', label: '', en: 'Chapter 2 — First Day at School (Exploration)', ru: 'Глава 2 — Первый день в школе (Исследование)', ja: '第2章・初めての学校（探索）', tag: 'adventure' },
  { id: 'game02', label: '', en: 'Chapter 3 — Exploring NERV HQ', ru: 'Глава 3 — Исследование штаба NERV', ja: '第3章・ネルフ本部探索', tag: 'adventure' },
  { id: 'ja001', label: '', en: '2006 SE Bonus — Asuka & Shinji Accidental Date (EN)', ru: 'Бонус 2006 — Случайное свидание Аски и Синдзи (EN)', ja: '特別編・アスカとシンジのお留守番・偶然デート編', tag: 'se' },
  { id: 'ava025b', label: '', en: 'Chapter 4 — Hakone Date Course Choice', ru: 'Глава 4 — Выбор маршрута свидания в Хаконэ', ja: '第4章・箱根デートコース選択', tag: 'choice' },
  { id: 'ava026', label: '', en: 'Chapter 5 — Date with Mana', ru: 'Глава 5 — Свидание с Маной', ja: '第5章・マナとのデート', tag: 'story' },
  { id: 'ja002', label: '', en: '2006 SE Bonus — Mana, Musashi & Keita Military Academy (EN)', ru: 'Бонус 2006 — Военная академия: Мана, Мусаси и Кейта (EN)', ja: '特別編・マナとムサシとケイタの兵学校', tag: 'se' },
  { id: 'ava036', label: '', en: 'Chapter 6 — Trident Out of Control', ru: 'Глава 6 — «Трайдент» выходит из-под контроля', ja: '第6章・トライデント暴走', tag: 'story' },
  { id: 'ava039b', label: '何処園公園・ベンチ', en: 'Climax — Final Ending Choice (4 Endings)', ru: 'Кульминация — Выбор финала (4 концовки)', ja: 'クライマックス・エンディング分岐', tag: 'choice' },
  { id: 'ava041', label: '', en: 'Ending A — Asuka Route ("I Like Asuka")', ru: 'Концовка A — Ветка Аски', ja: 'エンディングA・アスカのことが好きだ', tag: 'ending' },
  { id: 'ava042', label: '', en: 'Ending B — Mana Route ("Train to Bring Mana Back")', ru: 'Концовка B — Ветка Маны (Поезд)', ja: 'エンディングB・列車でマナを連れ帰る', tag: 'ending' },
  { id: 'ava043', label: '', en: 'Ending C — Kaji Route ("Talk with Kaji-san")', ru: 'Концовка C — Ветка Кадзи', ja: 'エンディングC・加持さんに逢って相談', tag: 'ending' },
  { id: 'ja003', label: '', en: 'Ending D (2006 SE New Ending) — Mana & Shinji (EN)', ru: 'Концовка D (новый финал 2006) — Мана и Синдзи (EN)', ja: '特別編新エンディング・霧島マナとシンジ', tag: 'se' },
];

/**
 * Each story script's place in the story: the scripts `load` one another from the prologue on, one after
 * another up to the climax, whose endings share the place after it. The chapter list uses it to know which
 * chapters a player has reached. Scripts off that path (title, album, tests) have none.
 */
function storyOrder(store) {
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

export function startServer(port = PORT) {
  const store = createAssetStore();
  const order = storyOrder(store);
  const ruIdList = Array.from(store.ruTextBmp.map.keys());
  let linesText = null;
  try {
    const j = JSON.parse(fs.readFileSync(LINES_PATH, 'utf-8'));
    linesText = { en: j.en || {}, ru: j.ru || {} };
  } catch { /* no file: the lines stay pictures whatever the font */ }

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

      if (p === '/api/info') {
        return sendJson(res, {
          scriptsCount: store.scripts.size,
          enSubtitlesCount: store.lb5.textbmp.list.length,
          ruSubtitlesCount: ruIdList.length,
          albumCount: store.albumCgs.length,
          hasOpeningMovie: fs.existsSync(path.join(PUBLIC_DIR, 'movie', 'opening.mp4')),
          chapters: CHAPTERS,
          storyOrder: order,
        });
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
        const key = url.searchParams.get('key') || 'none';
        const mask = url.searchParams.get('mask') || '';
        const set = url.searchParams.has('set') ? Number.parseInt(url.searchParams.get('set'), 10) : null;
        const img = store.getImagePng(name, { arc, key, mask, set, only: url.searchParams.get('only') === '1' });
        if (!img) {
          res.writeHead(404);
          res.end(`Image not found: ${name}`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': img.png.length,
          'X-Image-Archive': img.archive,
          'X-Image-Width': String(img.width),
          'X-Image-Height': String(img.height),
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(img.png);
        return;
      }

      if (p.startsWith('/api/face/')) {
        const name = p.slice('/api/face/'.length);
        const img = store.getFacePng(name, url.searchParams.get('arc') || '');
        if (!img) {
          res.writeHead(404);
          res.end(`Face not found: ${name}`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': img.png.length,
          'X-Image-Archive': img.archive,
          'X-Image-Width': String(img.width),
          'X-Image-Height': String(img.height),
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(img.png);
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
          const png = store.getZdfFramePng(name, idx, set);
          if (!png) {
            res.writeHead(404);
            res.end(`ZDF frame not found: ${name}/${idx}`);
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': png.length,
            'Cache-Control': 'public, max-age=86400',
          });
          res.end(png);
          return;
        }
      }

      if (p.startsWith('/api/sub/')) {
        const [, , , lang, ...idParts] = p.split('/');
        const id = idParts.join('/');
        const sub = store.getSubtitlePng(lang, id);
        if (!sub) {
          res.writeHead(404);
          res.end(`Subtitle not found: ${lang}/${id}`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': sub.png.length,
          'X-Sub-Source': sub.source,
          'X-Image-Width': String(sub.width),
          'X-Image-Height': String(sub.height),
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(sub.png);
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
        const fd = store.fds.get(entry.binPath);
        return sendBinarySlice(req, res, fd, entry.offset, entry.size, 'audio/wav');
      }

      // Static files in public/
      const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      const safePath = path.resolve(PUBLIC_DIR, rel);
      if (!safePath.startsWith(PUBLIC_DIR)) {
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
    console.log(`[gos-se-web] Loaded ${store.scripts.size} scripts, ${store.lb5.textbmp.list.length} EN bitmaps, ${ruIdList.length} 1997 RU bitmaps, ${store.albumCgs.length} CGs.`);
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
