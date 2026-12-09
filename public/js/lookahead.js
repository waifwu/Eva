/**
 * What the script will ask for next, found without running it: a dry run from where the script stands, on
 * copies of its variables. It follows jumps, calls and script loads, and plays and draws nothing. Where the
 * story waits on the player (a choice, the command menu) or reads a value only the player decides, the run
 * goes every way it can.
 *
 * Each need carries the arguments the stage's loader will be called with, so that fetching it ahead fills
 * the very cache entry the scene reads. The needs come nearest first.
 */
import { evalExpr, findLabel } from './vm.js';
import { ROUTE, choiceKey } from './flow.js';

const STEPS = 4000; // instructions run in all, over every way the run goes
const WAYS = 64;    // ways followed at once
const LOOPS = 6;    // times one way may jump back to the same place
const DEPTH = 32;   // calls one way may be inside

// commands whose first argument is a picture the stage loads with no options (stage-core: _pic and spriteLoad)
const PICTURE = new Set([
  '%s', 'bg.open', 'bg.load', 'bg.overlap', 'bg.overlapQuick', 'bg.overlapTimeStep', 'bg.fadein',
  'bg02.open', 'bg02.load', 'bg02.overlap', 'bg02.overlapQuick', 'bg02.overlapTimeStep', 'bg02.fadein',
  '%selSpeed.Create', '%selCreate', '%sprite.loadCOPY', '%sprite.loadCOPY2',
]);
const FILM = new Set(['%film.load', '%film.load2', '%film.addload']);
// sound commands: the archive each one plays from (audio.js: AudioEngine.play and continueMusic)
const SOUND = {
  '%sound.play': '', 'voice.play': '', '%sound.playrepeat': 'se', 'voice.repeat': 'se',
  'se1.play': 'se', 'se2.play': 'se', 'music.play': 'music', 'music.continue': 'music',
};
// variables the game sets from what the player does, and the commands that set them
const PLAYER_VARS = ['select.number', 'select02.number', 'number', 'c1', 'savedatanum', 'savedataEmpty'];
const ASKS_PLAYER = new Set([
  'savepanel.select', 'albumpanel.select', 'CheckMovieSkip', 'movieplay.CheckFile',
  'select02.Resolution', 'select02.FaceScale',
]);
const CMND = /^%cmnd\.(look|talk|move|think|system\.call)/;

/** A need's name in the list, case aside: what the scene's own load is matched by (see prefetch.js). */
export const needKey = (kind, name, extra = {}, arc = '') =>
  `${kind}|${String(name || '').trim()}|${extra.arc || ''}|${extra.mask || ''}|${extra.only ? 1 : ''}|${arc ?? ''}`.toLowerCase();

const stemOf = (target) => String(target || '').replace(/\.[^.]+$/, '').toLowerCase();

function copyCmnd(c) {
  const out = { look: [], talk: [], move: [], system: [] };
  for (const k of Object.keys(out)) out[k] = (c?.[k] || []).map((e) => ({ target: e.target, isCall: !!e.isCall }));
  return out;
}

/** One way the run goes. Arrays are copied when first written, since ways that split share them. */
class Way {
  static from(o) { return Object.assign(Object.create(Way.prototype), o); }

  fork(pc) {
    this.ownArrays = new Set(); // what was this way's own is now shared with the new one
    return Way.from({
      ...this,
      pc,
      stack: this.stack.slice(),
      vars: { ...this.vars },
      arrays: { ...this.arrays },
      ownArrays: new Set(),
      unknown: new Set(this.unknown),
      selects: this.selects.slice(),
      cmnd: copyCmnd(this.cmnd),
      backs: new Map(this.backs),
    });
  }

  /** A value, or undefined when it depends on what the player has yet to decide. */
  value(expr) {
    let unsure = false;
    const unknown = this.unknown;
    const vars = new Proxy(this.vars, { get(t, k) { if (unknown.has(k)) unsure = true; return t[k]; } });
    const arrays = new Proxy(this.arrays, { get(t, k) { if (unknown.has(`[]${String(k)}`)) unsure = true; return t[k]; } });
    const v = evalExpr(expr, vars, arrays);
    return unsure ? undefined : v;
  }

  int(arg) {
    if (arg === undefined || arg === null || arg === '') return 0;
    const v = Number(this.value(arg));
    return Number.isFinite(v) ? Math.trunc(v) : undefined;
  }

  set(name, v) {
    if (v === undefined) this.unknown.add(name);
    else { this.vars[name] = v; this.unknown.delete(name); }
  }

  /** Jumps to idx; false when this way has come back to the same place too often. */
  jump(idx) {
    if (idx < this.pc) {
      const k = `${this.sc.stem}:${idx}`;
      const n = (this.backs.get(k) || 0) + 1;
      if (n > LOOPS) return false;
      this.backs.set(k, n);
    }
    this.pc = idx;
    return true;
  }
}

/**
 * The needs ahead of where `vm` stands, nearest first: { kind, name, extra, key, lines, steps }, kind being
 * 'img', 'face' or 'film' (the loader's own), 'line' (with `line`, the dialogue it shows) or 'sound' (with
 * `arc`). `lines` counts the lines shown before it on its way.
 */
export async function lookAhead(vm, { fetchScript = (stem) => vm.fetchScript(stem), pendingAnd = null, steps = STEPS } = {}) {
  if (!vm?.script) return [];
  const needs = [];
  const seen = new Set();
  const started = new Set();
  const need = (w, kind, name, extra = {}, more = {}) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = needKey(kind, clean, extra, more.arc);
    if (seen.has(key)) return;
    seen.add(key);
    needs.push({ kind, name: clean, extra, key, lines: w.lines, steps: w.steps, ...more });
  };

  let ways = [Way.from({
    sc: vm.script,
    pc: vm.pc,
    stack: vm.callStack.slice(),
    vars: { ...vm.vars },
    arrays: { ...vm.arrays },
    ownArrays: new Set(),
    unknown: new Set(),
    selects: (vm.pendingSelects || []).map((s) => ({ target: s.target })),
    cmnd: copyCmnd(vm.pendingCmnd),
    pendingAnd,
    backs: new Map(),
    lines: 0,
    steps: 0,
  })];

  /** New ways that start at idx; one that another way has already started from is not followed again. */
  const split = (w, starts) => {
    const out = [];
    for (const s of starts) {
      if (s.idx < 0) continue;
      const k = `${w.sc.stem}:${s.idx}:${s.call ? w.pc : ''}:${s.tag ?? ''}`;
      if (started.has(k)) continue;
      started.add(k);
      const f = w.fork(s.idx);
      if (s.call) { if (f.stack.length >= DEPTH) continue; f.stack.push(w.pc); }
      if (s.set) for (const [name, v] of Object.entries(s.set)) f.set(name, v);
      out.push(f);
    }
    return out;
  };

  let budget = steps;
  while (ways.length && budget > 0) {
    const next = [];
    for (const w of ways) {
      if (budget-- <= 0) break;
      const r = await step(w);
      if (r === true) next.push(w);
      else if (Array.isArray(r)) next.push(...r);
    }
    ways = next.length > WAYS ? next.slice(0, WAYS) : next;
  }
  return needs;

  /** Runs one instruction of w: true to go on, false where it ends, or the ways it splits into. */
  async function step(w) {
    const ins = w.sc.instructions[w.pc];
    if (!ins) return false; // past the end the game goes back to the title
    w.pc++;
    w.steps++;
    switch (ins.op) {
      case 'nop': case 'savepoint': case 'scene_marker': case 'OnKeyJump': case 'ResetOnKeyJump':
        return true;
      case 'eof': case 'end':
        return false;
      case 'dialogue':
        need(w, 'line', ins.id, {}, { line: { id: ins.id, speaker: ins.speaker, jp: ins.jp, script: w.sc.stem } });
        w.lines++;
        return true;
      case 'assign':
        w.set(ins.name, w.value(ins.valueExpr));
        return true;
      case 'assign_arr': {
        const idx = w.value(ins.indexExpr);
        const v = w.value(ins.valueExpr);
        if (idx === undefined || v === undefined) { w.unknown.add(`[]${ins.name}`); return true; }
        if (!w.ownArrays.has(ins.name)) { w.arrays[ins.name] = { ...(w.arrays[ins.name] || {}) }; w.ownArrays.add(ins.name); }
        w.arrays[ins.name][Math.trunc(idx)] = v;
        return true;
      }
      case 'if': {
        const v = w.value(ins.expr);
        if (v === undefined) return [w, ...split(w, [{ idx: ins.endIdx }])];
        if (!v) w.pc = ins.endIdx;
        return true;
      }
      case 'loop': {
        const v = w.value(ins.expr);
        if (v === undefined) return [w, ...split(w, [{ idx: ins.startIdx }])];
        return v ? w.jump(ins.startIdx) || true : true; // round too often: as if the loop ended
      }
      case 'goto': {
        const idx = findLabel(w.sc, ins.target);
        return idx < 0 ? true : w.jump(idx);
      }
      case 'call': {
        const idx = findLabel(w.sc, ins.target);
        if (idx < 0) return true;
        if (w.stack.length >= DEPTH) return false;
        w.stack.push(w.pc);
        w.pc = idx;
        return true;
      }
      case 'on.call': {
        const n = w.int(ins.expr);
        if (n === undefined) return split(w, ins.targets.map((t) => ({ idx: findLabel(w.sc, t), call: true })));
        const t = ins.targets[n - 1];
        const idx = t ? findLabel(w.sc, t) : -1;
        if (idx < 0) return true;
        if (w.stack.length >= DEPTH) return false;
        w.stack.push(w.pc);
        w.pc = idx;
        return true;
      }
      case 'return':
        if (w.stack.length) w.pc = w.stack.pop();
        return true;
      case 'load': {
        let sc = null;
        try { sc = await fetchScript(stemOf(ins.target)); } catch { sc = null; }
        if (!sc) return false;
        Object.assign(w, { sc, pc: 0, stack: [], backs: new Map() });
        return true;
      }
      case 'select': case 'selectCancel': {
        const blank = ins.options.findIndex((label) => !String(label ?? '').length);
        const n = Math.min(12, blank > 0 ? blank : ins.options.length);
        const picks = Array.from({ length: n }, (_, i) => i + 1);
        if (ins.op === 'selectCancel') picks.push(999);
        return split(w, picks.map((k) => ({ idx: w.pc, tag: k, set: { 'select.number': k } })));
      }
      case 'select02': case 'select02can':
        w.unknown.add('select02.number');
        return true;
      case 'cmd':
        return command(w, ins);
      default:
        return true;
    }
  }

  function command(w, ins) {
    const { cmd } = ins;
    const args = ins.args || [];
    if (PICTURE.has(cmd)) { need(w, 'img', args[0]); return true; }
    if (cmd === '%event') {
      if (args[0]) { need(w, 'img', args[0]); need(w, 'img', 'frmeve1', { arc: 'frame' }); }
      return true;
    }
    if (cmd === '%face' || cmd === '%face2') {
      const slot = w.int(args[0]);
      if (slot === undefined || (slot >= 0 && slot <= 3)) {
        need(w, 'face', args[2] || args[1] || '');
        need(w, 'img', cmd === '%face2' ? 'frmface2' : 'frmface1', { arc: 'frame' });
      }
      return true;
    }
    if (cmd === '%faceX') {
      const slot = w.int(args[0]);
      if (slot === undefined || (slot >= 0 && slot <= 3)) need(w, 'face', args[1] || '');
      return true;
    }
    if (cmd === '%sprite.new' || cmd === '%sprite.delete') { w.pendingAnd = null; return true; }
    if (cmd === '%sprite.loadAND') { w.pendingAnd = String(args[0] || '').trim() || null; return true; }
    if (cmd === '%sprite.loadPAINT' || cmd === '%sprite.loadPAINT2') {
      need(w, 'img', args[0], w.pendingAnd ? { mask: w.pendingAnd } : {});
      w.pendingAnd = null;
      return true;
    }
    if (cmd === '%sprite.loadPaintAndMask' || cmd === '%sprite.loadPaintAndMask2') {
      need(w, 'img', args[0], { mask: String(args[1] || '').trim() });
      return true;
    }
    if (FILM.has(cmd)) { need(w, 'film', args[0]); return true; }
    if (cmd in SOUND) {
      if (args[0]) need(w, 'sound', args[0], {}, { arc: SOUND[cmd] });
      return true;
    }

    if (cmd === '%select.clear') { w.selects = []; return true; }
    if (cmd === '%select.set') { w.selects.push({ target: String(args[0] || '').trim() }); return true; }
    if (cmd === '%select.wait') {
      const items = w.selects.slice(0, 12);
      if (!items.length) return true;
      const key = choiceKey(w.sc.stem, w.pc - 1);
      w.selects = [];
      return split(w, items.map((it, i) => ({
        idx: findLabel(w.sc, it.target),
        tag: i,
        set: { 'select.number': i + 1, [ROUTE + key]: i },
      })));
    }
    if (cmd === '%cmnd.new' || cmd === '%cmnd.new2' || cmd === '%cmnd.clear') { w.cmnd = copyCmnd(null); return true; }
    if (cmd === '%cmnd.wait') {
      const c = w.cmnd;
      const entries = [...c.look, ...c.talk, ...c.move];
      if (!entries.length) return !c.system.length; // with only the save menu left, the run stops
      return split(w, entries.map((e) => ({ idx: findLabel(w.sc, e.target), call: e.isCall })));
    }
    if (cmd.startsWith('%cmnd.')) {
      const m = CMND.exec(cmd);
      if (m && args[0]) {
        const verb = m[1] === 'think' ? 'talk' : m[1] === 'system.call' ? 'system' : m[1];
        w.cmnd[verb].push({ target: args[0], isCall: verb === 'system' || cmd.startsWith(`%cmnd.${m[1]}.call`) });
      }
      return true;
    }
    if (ASKS_PLAYER.has(cmd)) {
      for (const v of PLAYER_VARS) w.unknown.add(v);
      return true;
    }
    if (cmd === 'saveload.load') return false;

    // a line that is no command but names a label calls it (vm.js, the end of _execCmd)
    if (!args.length) {
      const idx = findLabel(w.sc, cmd);
      if (idx >= 0) {
        if (w.stack.length >= DEPTH) return false;
        w.stack.push(w.pc);
        w.pc = idx;
      }
    }
    return true;
  }
}
