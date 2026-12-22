import assert from 'node:assert/strict';
import { createAssetStore, readLinesText, siteInfo } from '../server/server.mjs';
import { normalizeLabel } from '../server/script-parser.mjs';
import { buildChoices, FLOW_CHOICES } from '../public/js/flow.js';
import { wayOn } from '../public/js/hint.js';
import { findLabel, ScriptVM } from '../public/js/vm.js';
import { lookAhead } from '../public/js/lookahead.js';
import { DecodedCache } from '../public/js/decoded-cache.js';
import { andMask } from '../public/js/and-mask.js';

const store = createAssetStore();

console.log(`Loaded ${store.scripts.size} scripts.`);
assert.equal(store.scripts.size, 62, 'Expected 62 decrypted 2006 SE scripts');

// 1. Every kind of picture is sent: from the WebP copy as it is stored (scripts/convert-pictures.mjs), or
// decoded from the game's archives as PNG.
console.log(`Pictures: ${store.webp ? `the WebP copy in ${store.webp.dir}` : 'the archives'}.`);
const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** The width and height a PNG or a lossless WebP says it has; it fails on anything else. */
function sizeOf(buf) {
  if (buf.subarray(0, 8).equals(pngSig)) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  assert.equal(buf.toString('latin1', 0, 4) + buf.toString('latin1', 8, 16), 'RIFFWEBPVP8L', 'neither a PNG nor a lossless WebP');
  const bits = buf.readUInt32LE(21); // after the VP8L signature byte: 14 bits width - 1, 14 bits height - 1
  return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
}
const sent = (img, what) => {
  assert(img, `${what} missing`);
  assert.deepEqual(sizeOf(img.data), [img.width, img.height], `${what} is not the size it is said to be`);
};

// BP3 24-bit, from the 1894-wide set the port shows pictures from (eve2048)
const c001 = store.getImage('c001', { set: 2 });
sent(c001, 'c001');
assert.equal(c001.archive, 'eve2048');
assert.deepEqual([c001.width, c001.height], [1894, 1024]);

// BP3 32-bit RGBA (bg02 + frame)
sent(store.getImage('BG02tl02', { arc: 'bg02' }), 'BG02tl02');
sent(store.getImage('album17', { arc: 'frame' }), 'album17 (bfOffBits=58 edge case)');

// AND masks are laid over pictures in the page (public/js/and-mask.js): the mask's darkness is the
// picture's alpha, a mask of another size stretched over it. Its mask is looked for next to the picture.
{
  const pic = [10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]; // 2 x 2
  const mask = [0, 0, 0, 255, 255, 255, 255, 255]; // 2 x 1: black, white
  assert.deepEqual([...andMask(pic, 2, 2, mask, 2, 1)], [10, 20, 30, 255, 40, 50, 60, 0, 70, 80, 90, 255, 100, 110, 120, 0]);
  const c003 = store.getImage('C003B1');
  sent(c003, 'C003B1');
  assert(store.findImageEntry('C003B1M', c003.archive), 'C003B1M (the mask of C003B1) missing');
}

// Face1024
const face = store.getFace('asuka6a');
sent(face, 'asuka6a face');
assert.deepEqual([face.width, face.height], [455, 512]);

// DFS1 (film1024) & DFS0 (event/C210)
const zdf1 = store.getZdf('c195');
assert(zdf1 && zdf1.numFrames > 1, 'c195 DFS1 invalid');
assert.deepEqual(sizeOf(store.getZdfFrame('c195', zdf1.numFrames - 1).data), [zdf1.width, zdf1.height], 'c195 last frame');

const zdf0 = store.getZdf('C210');
assert(zdf0 && zdf0.numFrames > 1, 'C210 DFS0 invalid');
assert.deepEqual(sizeOf(store.getZdfFrame('C210', 1).data), [zdf0.width, zdf0.height], 'C210 frame 1');

// Subtitles: EN (lettered by the port), RU shared (1997 BP2), RU new 2006 SE scene (MUST fall back to EN!)
const subEn = store.getSubtitle('en', 'g01001');
assert(subEn && subEn.source === 'en');
sent(subEn, 'EN line g01001');
assert.equal(subEn.height, 44, 'A line of one row is 44 px high');
assert.equal(store.getSubtitle('en', 'jb0315').height, 65, 'A line of two rows is 65 px high');
for (const id of store.enLines.keys()) {
  // every line can be lettered, and fits: the stage squeezes a picture wider than 756 px
  const line = store.getSubtitle('en', id);
  assert(line.width <= 800, `The English line ${id} is ${line.width} px wide`);
}

const subRuShared = store.getSubtitle('ru', 'g01001');
assert(subRuShared && subRuShared.source === 'ru');
sent(subRuShared, 'RU line g01001');

// Spanish (the 1997 patch's BP2 too): a shared line is its own, a 2006 line comes in English, and one the
// patch left in Japanese, which no script shows, not at all
const subEsShared = store.getSubtitle('es', 'g01001');
assert(subEsShared && subEsShared.source === 'es' && subEsShared.height === 44, 'ES line g01001');
sent(subEsShared, 'ES line g01001');
assert.notDeepEqual(subEsShared.data, subRuShared.data, 'The Spanish line g01001 must not be the Russian one');
{
  const sub = store.getSubtitle('es', 'ja0100');
  assert(sub && sub.source === 'en-fallback', 'The line ja0100 must fall back to EN in Spanish');
  assert.equal(store.getSubtitle('es', 'a223059'), null, 'The line a223059 is Japanese in the Spanish patch');
}
// Every line shown as a Spanish picture has its text too: with a font other than the original's, a line with
// no text in its language is lettered in English (main.js, lineText), which must only be the lines that
// are English pictures as well.
{
  const text = readLinesText();
  assert(text, 'data/lines.json');
  for (const id of store.patchTextBmp.es.map.keys()) {
    const own = store.getSubtitle('es', id)?.source === 'es';
    assert.equal(!!text.es[id], own, `The Spanish line ${id}: ${own ? 'a picture with no text' : 'text for a line shown in English'}`);
  }
}
// The Spanish words: a table for every command and choice label the Russian one has
for (const kind of ['cmnd', 'select']) {
  for (const label of Object.keys(store.translations[kind])) {
    assert(store.translations.es?.[kind]?.[label], `No Spanish ${kind} label for "${label}"`);
  }
}
for (const [jp, word] of Object.entries(store.translations.speakers)) assert(word.es, `No Spanish name for the speaker ${jp}`);
for (const key of Object.keys(store.translations.ui.ru)) {
  if (/^ruBitmap/.test(key)) continue;   // words about the Russian pictures alone
  assert(store.translations.ui.es?.[key], `No Spanish menu word for "${key}"`);
}

// Portuguese is a translation of the English lines, lettered as they are: it has every one, and each fits
assert.deepEqual([...store.ptLines.keys()].sort(), [...store.enLines.keys()].sort(), 'Portuguese must have the lines English has');
for (const id of store.ptLines.keys()) {
  const line = store.getSubtitle('pt', id);
  assert.equal(line.source, 'pt', `The Portuguese line ${id} is not its own`);
  assert(line.width <= 800, `The Portuguese line ${id} is ${line.width} px wide`);
}
sent(store.getSubtitle('pt', 'ja0100'), 'PT line ja0100');
// and its words: the tables and the names the Spanish ones are checked for
for (const kind of ['cmnd', 'select']) {
  for (const label of Object.keys(store.translations[kind])) {
    assert(store.translations.pt?.[kind]?.[label], `No Portuguese ${kind} label for "${label}"`);
  }
}
for (const [jp, word] of Object.entries(store.translations.speakers)) assert(word.pt, `No Portuguese name for the speaker ${jp}`);
for (const key of Object.keys(store.translations.ui.ru)) {
  if (/^ruBitmap/.test(key)) continue;
  assert(store.translations.ui.pt?.[key], `No Portuguese menu word for "${key}"`);
}
// The flowchart's boxes, chapters and choices, are named in every language: one with no name shows the English
for (const lang of ['en', 'ru', 'es', 'pt', 'ja']) {
  for (const ch of siteInfo(store).chapters) assert(ch[lang], `The chapter ${ch.id} has no name in ${lang}`);
  for (const c of FLOW_CHOICES) assert(c.title[lang], `The choice ${c.id} has no title in ${lang}`);
}

const subRuNewSe = store.getSubtitle('ru', 'ja0100');
assert(subRuNewSe && subRuNewSe.source === 'en-fallback', 'New 2006 SE scene line ja0100 must fall back to EN bitmap!');
sent(subRuNewSe, 'line ja0100');

// 2. Verify every non-test script's goto/call/cmnd targets and dialogue/asset references resolve!
const saveload = store.scripts.get('saveload');
let totalDialogue = 0;
let ruMatched = 0;
let esMatched = 0;
let seFallback = 0;
let missingAssets = 0;
let missingLabels = 0;

const lineJp = new Map(); // a line's id -> its Japanese, and the script it was first met in
for (const [stem, sc] of store.scripts.entries()) {
  if (stem === 'test026cmnd' || stem === 'debug') continue;

  const hasLabel = (tgt) => {
    const t = tgt.trim();
    const norm = normalizeLabel(t);
    const noWay = normalizeLabel(t.replace(/・(?:往路|復路)$/, ''));
    return (
      t in sc.labels || norm in sc.normalizedLabels || noWay in sc.normalizedLabels ||
      t in saveload.labels || norm in saveload.normalizedLabels
    );
  };

  for (const ins of sc.instructions) {
    if (ins.op === 'dialogue') {
      totalDialogue++;
      assert(store.getSubtitle('en', ins.id), `No English for ${stem}:${ins.lineNo} $${ins.id}`);
      // A line has one picture and one text, so its id must stand for one Japanese line: where the game's
      // scripts name a line that says something else, the port names the right one (LINE_ID_FIXES in
      // server.mjs). The debug script, which no game reaches, words one line its own way.
      if (stem !== 'debug') {
        const jp = ins.jp.replace(/[\s\u3000]/g, '');
        if (!lineJp.has(ins.id)) lineJp.set(ins.id, { jp, stem });
        else assert.equal(jp, lineJp.get(ins.id).jp, `The line ${ins.id} is one Japanese line in ${lineJp.get(ins.id).stem} and another in ${stem}`);
      }
      if (store.patchTextBmp.es.map.has(ins.id)) esMatched++;
      if (store.ruTextBmp.map.has(ins.id)) ruMatched++;
      else seFallback++;
    } else if (ins.op === 'goto' || ins.op === 'call' || ins.op === 'OnKeyJump') {
      if (!hasLabel(ins.target)) {
        console.error(`Unresolved ${ins.op} in ${stem}:${ins.lineNo} -> ${ins.target}`);
        missingLabels++;
      }
    } else if (ins.op === 'load') {
      const targetStem = ins.target.replace(/\.[^.]+$/, '').toLowerCase();
      assert(store.scripts.has(targetStem), `Missing load script ${targetStem} from ${stem}:${ins.lineNo}`);
    } else if (ins.op === 'cmd') {
      if ((ins.cmd === '%s' || ins.cmd === '%event' || ins.cmd === '%selCreate' || ins.cmd === '%selSpeed.Create') && ins.args[0]) {
        if (!store.getImage(ins.args[0])) {
          console.error(`Missing ${ins.cmd} image ${ins.args[0]} in ${stem}:${ins.lineNo}`);
          missingAssets++;
        }
      } else if ((ins.cmd === '%face' || ins.cmd === '%face2') && ins.args[2]) {
        if (!store.getFace(ins.args[2])) {
          console.error(`Missing %face ${ins.args[2]} in ${stem}:${ins.lineNo}`);
          missingAssets++;
        }
      } else if (ins.cmd === '%faceX' && ins.args[1]) {
        if (!store.getFace(ins.args[1])) {
          console.error(`Missing %faceX ${ins.args[1]} in ${stem}:${ins.lineNo}`);
          missingAssets++;
        }
      } else if ((ins.cmd === '%sound.play' || ins.cmd === '%sound.playrepeat' || ins.cmd === 'se1.play' || ins.cmd === 'se2.play') && ins.args[0]) {
        if (!store.findAudio(ins.args[0])) {
          console.error(`Missing audio ${ins.args[0]} in ${stem}:${ins.lineNo}`);
          missingAssets++;
        }
      }
    }
  }
}

console.log(`Verified ${totalDialogue} dialogue occurrences: ${ruMatched} use 1997 RU bitmaps, ${esMatched} 1997 ES bitmaps, ${seFallback} new 2006 SE lines have no 1997 picture (the English one; Russian letters its own text).`);
console.log(`Missing labels: ${missingLabels}, Missing assets: ${missingAssets}`);
assert.equal(missingLabels, 0, 'Found unresolved labels!');
assert.equal(missingAssets, 0, 'Found unresolved assets!');

// The flowchart's choices are read from the scripts: each is where the flowchart expects it.
{
  const resolve = (sc, target) => {
    const t = String(target || '').trim();
    if (t in sc.labels) return sc.labels[t];
    const norm = normalizeLabel(t);
    return norm in sc.normalizedLabels ? sc.normalizedLabels[norm] : -1;
  };
  const blocks = buildChoices(store.scripts, resolve);
  const byId = Object.fromEntries(blocks.map((b) => [b.id, b]));
  const counts = (b) => b.waits.map((w) => w.items.length).join(',');
  assert.equal(blocks.length, FLOW_CHOICES.length, 'a flowchart choice is missing');
  assert.equal(counts(byId.quiz), '3');
  assert.equal(counts(byId.date), '3,2,2,2,1,1,1,1,1,1');
  assert.equal(counts(byId.mana), '2');
  assert.equal(counts(byId.corridor), '3');
  assert.equal(byId.final.waits[0].items.map((it) => it.ending).join(','), 'ava041,ava042,ava043,ja003');
  // every item of the date plan is one of the three places, and each stop's places are the ones left
  for (const w of byId.date.waits) for (const it of w.items) assert(it.place >= 0, `date plan item with no place: ${it.en}`);
  assert.deepEqual(byId.date.places.map((p) => p.jp), ['駒ヶ岳山頂', 'おとぎの国の海賊船', '湯本温泉街']);
  for (const w of byId.date.waits) {
    const sc = store.scripts.get('ava025b');
    const n = w.key.split('.').pop() | 0;
    assert.equal(String(sc.instructions[n].cmd).trim(), '%select.wait', `${w.key} is not a wait`);
  }
  console.log(`Flowchart: ${blocks.length} choices, ${blocks.reduce((n, b) => n + b.waits.length, 0)} choice windows.`);
}
// The pause panel's hint finds the way on through every exploration: from its start, and from every place
// a move can take it to (with the numbers the script gives its places at the start).
{
  let starts = 0;
  let longest = 0;
  for (const [stem, sc] of store.scripts) {
    if (/^test/.test(stem) || !sc.instructions.some((x) => x.op === 'cmd' && String(x.cmd).trim() === '%cmnd.wait')) continue;
    const story = () => !/^game/.test(stem);
    const init = {};
    for (const x of sc.instructions.slice(0, 120)) if (x.op === 'assign' && /^\d+$/.test(String(x.valueExpr).trim())) init[x.name] = Number(x.valueExpr);
    const places = new Set(sc.instructions.filter((x) => x.op === 'cmd' && /^%cmnd\.move/.test(String(x.cmd).trim()) && x.args?.[0]).map((x) => x.args[0]));
    const from = [0, ...[...places].map((t) => findLabel(sc, t))];
    for (const pc of from) {
      assert(pc >= 0, `${stem}: a move goes to no label`);
      const r = wayOn(sc, { pc, vars: { ...init }, arrays: {}, callStack: [] }, { story });
      assert(r && r.end === 'load', `${stem}: no way on from line ${pc}`);
      starts++;
      longest = Math.max(longest, r.steps.length);
    }
  }
  console.log(`Hint: a way on from ${starts} places, the longest ${longest} picks.`);
}
// The prefetcher's lookahead (public/js/lookahead.js) names what the scripts load: from the start of every
// script, each picture, mask, face, film, sound and line it names is in the game's files, and the first
// scene's come in the order the scene asks for them.
{
  const vm = new ScriptVM({ stage: {}, audio: {}, callbacks: {}, loadScript: async (stem) => store.scripts.get(stem) || null });
  let named = 0;
  for (const stem of store.scripts.keys()) {
    if (/^test|^debug$|^saveload$/.test(stem)) continue;
    Object.assign(vm, { script: await vm.fetchScript(stem), pc: 0, callStack: [], vars: {}, arrays: {} });
    const needs = await lookAhead(vm);
    if (stem === 'ava011') {
      assert.deepEqual(needs.slice(0, 6).map((n) => `${n.kind} ${n.name}`), ['img C004', 'img C005', 'img C006', 'img c001', 'sound 001', 'img c002']);
    }
    for (const n of needs) {
      const what = `${stem}: the lookahead names ${n.kind} ${n.name}`;
      if (n.kind === 'img') {
        assert(store.getImage(n.name, n.extra.only ? { arc: n.extra.arc, only: true } : { arc: n.extra.arc || '', set: 2 }), `${what}, which is missing`);
        if (n.extra.mask) assert(store.getImage(n.extra.mask, {}), `${what} with a mask that is missing`);
      } else if (n.kind === 'face') assert(store.getFace(n.name), `${what}, which is missing`);
      else if (n.kind === 'film') assert(store.getZdf(n.name), `${what}, which is missing`);
      else if (n.kind === 'sound') assert(store.findAudio(n.name.toLowerCase(), n.arc || undefined), `${what}, which is missing`);
      else if (n.kind === 'line') assert(store.getSubtitle('en', n.name), `${what}, which is missing`);
      named++;
    }
  }
  console.log(`Lookahead: ${named} pictures, faces, films, sounds and lines named from the scripts' starts, all found.`);
}
// The stage keeps decoded pictures and films under one budget of bytes (public/js/decoded-cache.js): each is
// counted once it has loaded, the least recently used go first, and one still loading is not let go of.
{
  const settle = () => new Promise((r) => setTimeout(r));
  const size = (v) => v.n;
  const c = new DecodedCache(100);
  for (const k of ['a', 'b', 'c']) c.set(k, Promise.resolve({ n: 40 }), size);
  await settle();
  assert.deepEqual([c.peek('a'), c.bytes, c.size], [undefined, 80, 2], 'over the budget, the oldest goes');
  c.get('b');
  c.set('d', Promise.resolve({ n: 40 }), size);
  await settle();
  assert(!c.peek('c') && c.peek('b') && c.peek('d'), 'a picture used again is kept before one that was not');
  let finish;
  c.set('loading', new Promise((r) => { finish = r; }), size);
  c.set('none', Promise.resolve(null), size);
  c.set('huge', Promise.resolve({ n: 500 }), size);
  await settle();
  assert.deepEqual([c.bytes, !!c.peek('huge'), !!c.peek('loading'), !!c.peek('none')], [500, true, true, true],
    'one entry over the whole budget is kept; one still loading and one that found nothing are not counted');
  finish({ n: 30 });
  await settle();
  assert.deepEqual([c.bytes, !!c.peek('huge'), !!c.peek('loading')], [30, false, true], 'once it has loaded, the budget holds again');
  c.set('loading', Promise.resolve({ n: 10 }), size);
  await settle();
  assert.equal(c.bytes, 10, 'an entry set again is counted once');
  c.delete('loading');
  assert.deepEqual([c.bytes, c.size], [0, 1], 'letting go gives its bytes back');
  console.log('Decoded pictures and films: kept under a budget of bytes, least recently used first.');
}
console.log('ALL VERIFICATION CHECKS PASSED!');
