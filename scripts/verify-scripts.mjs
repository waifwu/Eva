import assert from 'node:assert/strict';
import { createAssetStore } from '../server/server.mjs';
import { normalizeLabel } from '../server/script-parser.mjs';
import { buildChoices, FLOW_CHOICES } from '../public/js/flow.js';
import { wayOn } from '../public/js/hint.js';
import { findLabel } from '../public/js/vm.js';

const store = createAssetStore();

console.log(`Loaded ${store.scripts.size} scripts.`);
assert.equal(store.scripts.size, 62, 'Expected 62 decrypted 2006 SE scripts');

// 1. Verify decoders produce valid PNGs across every single archive format!
const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// BP3 24-bit (eve1024)
const c001 = store.getImagePng('c001');
assert(c001 && c001.png.subarray(0, 8).equals(pngSig), 'c001 PNG invalid');
assert.equal(c001.width, 1024);
assert.equal(c001.height, 554);

// BP3 32-bit RGBA (bg02 + frame)
const titleLogo = store.getImagePng('BG02tl02', { arc: 'bg02' });
assert(titleLogo && titleLogo.png.subarray(0, 8).equals(pngSig), 'BG02tl02 PNG invalid');
const album17 = store.getImagePng('album17', { arc: 'frame' });
assert(album17 && album17.png.subarray(0, 8).equals(pngSig), 'album17 (bfOffBits=58 edge case) PNG invalid');

// BP3 AND-mask composite (C003B1 + C003B1M)
const masked = store.getImagePng('C003B1', { mask: 'C003B1M' });
assert(masked && masked.png.subarray(0, 8).equals(pngSig), 'Masked C003B1 PNG invalid');

// Face1024
const face = store.getFacePng('asuka6a');
assert(face && face.width === 455 && face.height === 512, 'asuka6a face invalid');

// DFS1 (film1024) & DFS0 (event/C210)
const zdf1 = store.getZdf('c195');
assert(zdf1 && zdf1.numFrames > 1, 'c195 DFS1 invalid');
const zdf1f = store.getZdfFramePng('c195', zdf1.numFrames - 1);
assert(zdf1f && zdf1f.subarray(0, 8).equals(pngSig), 'c195 last frame PNG invalid');

const zdf0 = store.getZdf('C210');
assert(zdf0 && zdf0.numFrames > 1, 'C210 DFS0 invalid');
const zdf0f = store.getZdfFramePng('C210', 1);
assert(zdf0f && zdf0f.subarray(0, 8).equals(pngSig), 'C210 frame 1 PNG invalid');

// Subtitles: EN (2006 SE), RU shared (1997 BP2), RU new 2006 SE scene (MUST fall back to EN!)
const subEn = store.getSubtitlePng('en', 'g01001');
assert(subEn && subEn.source === 'en' && subEn.png.subarray(0, 8).equals(pngSig));

const subRuShared = store.getSubtitlePng('ru', 'g01001');
assert(subRuShared && subRuShared.source === 'ru' && subRuShared.png.subarray(0, 8).equals(pngSig));

const subRuNewSe = store.getSubtitlePng('ru', 'ja0100');
assert(subRuNewSe && subRuNewSe.source === 'en-fallback' && subRuNewSe.png.subarray(0, 8).equals(pngSig),
  'New 2006 SE scene line ja0100 must fall back to EN bitmap!');

// 2. Verify every non-test script's goto/call/cmnd targets and dialogue/asset references resolve!
const saveload = store.scripts.get('saveload');
let totalDialogue = 0;
let ruMatched = 0;
let seFallback = 0;
let missingAssets = 0;
let missingLabels = 0;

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
      assert(store.lb5.textbmp.map.has(ins.id), `Missing EN textbmp for ${stem}:${ins.lineNo} $${ins.id}`);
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
        if (!store.getImagePng(ins.args[0])) {
          console.error(`Missing ${ins.cmd} image ${ins.args[0]} in ${stem}:${ins.lineNo}`);
          missingAssets++;
        }
      } else if ((ins.cmd === '%face' || ins.cmd === '%face2') && ins.args[2]) {
        if (!store.getFacePng(ins.args[2])) {
          console.error(`Missing %face ${ins.args[2]} in ${stem}:${ins.lineNo}`);
          missingAssets++;
        }
      } else if (ins.cmd === '%faceX' && ins.args[1]) {
        if (!store.getFacePng(ins.args[1])) {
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

console.log(`Verified ${totalDialogue} dialogue occurrences: ${ruMatched} use 1997 RU bitmaps, ${seFallback} new 2006 SE lines stay in EN.`);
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
console.log('ALL VERIFICATION CHECKS PASSED!');
