/**
 * 2006 Evangelion: Girlfriend of Steel Special Edition Script Virtual Machine.
 * Executes all 62 decrypted scripts faithfully with full variable/array state,
 * indented if/loop blocks, call/return stack, %cmnd exploration, %select choices,
 * %sprite / %film / %selSpeed visual commands, and save/load serialization.
 */

function normalizeLabel(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[#＊○☆@]/, '')
    .replace(/[ー－―‐]/g, '-')
    .replace(/\u3000/g, ' ')
    .trim();
}

/** Where a label is in a script, or -1. A move's `・往路` / `・復路` (the way out / back) may have no label of its own. */
export function findLabel(script, target) {
  const t = String(target || '').trim();
  if (t in script.labels) return script.labels[t];
  const norm = normalizeLabel(t);
  if (norm in script.normalizedLabels) return script.normalizedLabels[norm];
  const noWay = normalizeLabel(t.replace(/・(?:往路|復路)$/, ''));
  if (noWay in script.normalizedLabels) return script.normalizedLabels[noWay];
  return -1;
}

// Safe recursive-descent expression evaluator supporting Japanese identifiers and arrays
export function evalExpr(exprStr, vars, arrays) {
  const tokens = [];
  let i = 0;
  const s = String(exprStr || '').trim();
  if (!s) return 0;

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    const two = s.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      tokens.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/()[]<>!'.includes(ch)) {
      tokens.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(s[i + 1] || ''))) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      tokens.push({ t: 'num', v: Number.parseFloat(s.slice(i, j)) });
      i = j;
      continue;
    }
    // Identifier (ASCII or Japanese or dot-qualified like select02.number)
    let j = i;
    while (j < s.length && !/[\s+\-*/()\[\]<>=!&|]/.test(s[j])) j++;
    // a lone = & or |, which is no operator here and no name: passed over, where it would be read for ever
    if (j === i) { i++; continue; }
    tokens.push({ t: 'id', v: s.slice(i, j) });
    i = j;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek()?.v === '||') {
      next();
      const right = parseAnd();
      left = (left || right) ? 1 : 0;
    }
    return left;
  }

  function parseAnd() {
    let left = parseEq();
    while (peek()?.v === '&&') {
      next();
      const right = parseEq();
      left = (left && right) ? 1 : 0;
    }
    return left;
  }

  function parseEq() {
    let left = parseRel();
    while (peek()?.v === '==' || peek()?.v === '!=') {
      const op = next().v;
      const right = parseRel();
      left = (op === '==' ? left === right : left !== right) ? 1 : 0;
    }
    return left;
  }

  function parseRel() {
    let left = parseAdd();
    while (['<', '<=', '>', '>='].includes(peek()?.v)) {
      const op = next().v;
      const right = parseAdd();
      if (op === '<') left = left < right ? 1 : 0;
      else if (op === '<=') left = left <= right ? 1 : 0;
      else if (op === '>') left = left > right ? 1 : 0;
      else left = left >= right ? 1 : 0;
    }
    return left;
  }

  function parseAdd() {
    let left = parseMul();
    while (peek()?.v === '+' || peek()?.v === '-') {
      const op = next().v;
      const right = parseMul();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek()?.v === '*' || peek()?.v === '/') {
      const op = next().v;
      const right = parseUnary();
      left = op === '*' ? left * right : (right === 0 ? 0 : Math.trunc(left / right));
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.v === '-') { next(); return -parseUnary(); }
    if (peek()?.v === '+') { next(); return +parseUnary(); }
    if (peek()?.v === '!') { next(); return parseUnary() ? 0 : 1; }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = next();
    if (!tok) return 0;
    if (tok.t === 'num') return tok.v;
    if (tok.t === 'op' && tok.v === '(') {
      const v = parseOr();
      if (peek()?.v === ')') next();
      return v;
    }
    if (tok.t === 'id') {
      if (peek()?.v === '[') {
        next();
        const idx = Math.trunc(parseOr());
        if (peek()?.v === ']') next();
        return arrays[tok.v]?.[idx] ?? 0;
      }
      return vars[tok.v] ?? 0;
    }
    return 0;
  }

  return parseOr();
}

import { SAVE_PLACES } from './panel-data.js';
import { ROUTE, choiceKey } from './flow.js';
import { at } from './site.js';
import { isPatchLang } from './asset-paths.js';

// Click pacing: what may run in a gap between two lines for it to count as silence it can skip
const SILENT_GAP = /^(%face(2|X|close|closeAll|Formation)?|%timer\.(wait|delta))$/;
const TICK_MS = 10;         // one script timer tick

// The Face Size list of the settings screen (name table 0x4f0f2c).
const QUALITY = {
  faceScale: ['大', '中', '小', '極小'],
};
// The boxes of the settings row the port leaves out: it always shows the largest pictures, films and faces
// (PICTURE_SET in stage-core.js, and the server's faces), so there is no texture size to choose. A page with
// settings of its own (`systemSettings`) shows its row in place of the whole of this one.
const FIXED_SETTINGS = new Set(['Event Texture Size', 'Face Texture Size']);
const BACK_LABEL = '戻る'; // first item of each of those lists, fixed in the program (0x4efbe0)
// Where the System Settings screen's lists stand, as its script places its own (system01: select02.locate 0,-50
// and select02.style 2,0,0): a column from the bottom up, Return lowest.
const SETTINGS_LIST = { x: 0, y: -50, style: [2, 0, 0] };
// The select02 row shows these in the reader's language (ui-words.js), as it does the scripts' labels.
// The scenes the 2006 edition added. The translations of the 1997 edition (Russian, Spanish) have no lines
// for them, so in those languages the story goes round them: a load of one goes on to the scene it would have led to, and a choice that leads
// into one is not offered.
const SE_ONLY = new Set(['ja001', 'ja002', 'ja003']);
const TIMER_PERIOD_MS = 14;  // period of the engine's multimedia timer (timeSetEvent at 0x456837)

export class ScriptVM {
  constructor({ stage, audio, callbacks, clock = null, loadScript = null }) {
    this.stage = stage;
    this.lang = 'en';   // set by the page: the fixed labels of the settings lists follow it
    this.audio = audio;
    // Time source and timers; a headless run supplies its own so that it can run on a simulated clock.
    this.clock = clock || {
      now: () => performance.now(),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (id) => clearInterval(id),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id),
    };
    this.loadScript = loadScript;
    this.stage.pollLoopCut = () => this.pollLoopCut();
    this.cb = callbacks; // onDialogue, onClearDialogue, onLocation, onChoices, onCmndOpen, onCmndClose, onUnlockCg, onTitle, onMovie, onSaveModal, onWaiting

    this.scriptCache = new Map();
    this._scriptAsked = new Map(); // scripts being fetched: a second caller waits for the first one's fetch
    this.saveloadScript = null;

    this.running = false;
    this.runToken = 0; // incremented on stop/load to cancel stale async loops
    this.script = null;
    this.pc = 0;
    this.callStack = [];

    this.vars = {
      logicC007A: 1, logicC007B: 1, logicC009A: 1,
      logicC249: 2, logicC253: 2, logicC256: 2, logicC267: 1, logicC271: 2,
      logicCC07: 1, spriteLoadPAINTCount: 0,
    };
    this.arrays = {};
    this.location = '';
    this.sceneTitle = '';
    this.currentDialogue = null;

    // Timing & modes
    this.timingMode = 'click'; // 'sync' | 'click', as main.js sets it
    this.skipMode = false;
    this.paused = false;
    this._pauseStartedMs = 0;
    // Stopwatch of the original (0x5c2038): 10 ms ticks, counts only after %timer.start, and nothing but
    // %timer.start moves it.
    this.timerStartMs = this.clock.now();
    this.timerRunning = false;
    this._gapClean = false;   // Click pacing: a click ended the last line, and only faces have run since
    this.timerBase = 0;  // target of the last .start / .wait / .delta, in ticks (0x5c2044)
    this.loopCut = null;  // tick at which an armed %timer.loopcut.wait ends the running loop (0x5c2050)
    this.onKeyJumpTarget = null;

    // Interactive wait resolvers
    this._advanceResolve = null;
    this._choiceResolve = null;
    this._cmndResolve = null;

    // Pending command / choice accumulators
    this.pendingSelects = [];
    this.pendingCmnd = this._emptyCmnd();
    this.cmndMode = 1; // 1: the menu shows the talk button, 2: the think button (%cmnd.new / %cmnd.new2)

    // What a save made on the save screen records (sub_00431450): the last `☆` line that ran, with its
    // script, and the place it names as a row of the save screen's place table; and the music last asked
    // for by name. A load starts again from that line.
    this.savePoint = null;
    this.placeIndex = 0;
    this.musicName = '';
    this._albumC1 = -1;

    // The Face Size setting, as an index into its list (the game keeps it in its ini file as FACE_SCALE,
    // one more than the index).
    this.quality = { faceScale: 2 };
    // The System Settings screen as the port has it (_systemSettings): the group to come back into from the
    // script's own Face Size list, and the list of a setting while it is up.
    this._settingsBack = null;
    this._settingsOpen = null;
  }

  setQuality(q) {
    for (const k of Object.keys(this.quality)) {
      const v = Number(q?.[k]);
      if (Number.isInteger(v) && v >= 0 && v < QUALITY[k].length) this.quality[k] = v;
    }
    if (this.stage.setQuality) this.stage.setQuality(this.quality);
  }

  /** Targets of the command menu: one list per button; talk and think share one (sub_0041d6c0). */
  _emptyCmnd() {
    return { look: [], talk: [], move: [], system: [] };
  }

  /** Brings the lists of an older save (one slot plus one list per verb) into the current shape. */
  _importCmnd(saved) {
    const out = this._emptyCmnd();
    if (!saved || typeof saved !== 'object') return out;
    const entry = (e) => ({
      target: String(e.target ?? ''),
      labelEn: String(e.labelEn ?? e.target ?? ''),
      labelJp: String(e.labelJp ?? e.target ?? ''),
      isCall: !!e.isCall,
    });
    for (const verb of Object.keys(out)) {
      const list = [];
      if (Array.isArray(saved[verb])) list.push(...saved[verb]);
      else {
        if (Array.isArray(saved[`${verb}List`])) list.push(...saved[`${verb}List`]);
        if (saved[verb] && typeof saved[verb] === 'object') list.push(saved[verb]);
      }
      if (verb === 'talk' && saved.think && !Array.isArray(saved.think)) list.push(saved.think);
      out[verb] = list.filter((e) => e && e.target).map(entry);
    }
    return out;
  }

  async _fetchRaw(stem) {
    let data;
    if (this.loadScript) {
      data = await this.loadScript(stem);
      if (!data) throw new Error(`Failed to load script: ${stem}`);
    } else {
      const res = await fetch(at(`/api/script/${encodeURIComponent(stem)}`));
      if (!res.ok) throw new Error(`Failed to fetch script: ${stem}`);
      data = await res.json();
    }
    return data;
  }

  /**
   * A script as the original runs it: with saveload.txt joined on behind it ("merged automatically at the
   * end of every script", its header says), so the labels of the save screen and of the RESET question
   * can be called from anywhere. A script's own instructions keep their numbers, which saves rely on; an
   * `eof` instruction between the two parts stops a script that runs off its own end.
   */
  async fetchScript(name) {
    const stem = String(name || '').replace(/\.[^.]+$/, '').toLowerCase();
    if (this.scriptCache.has(stem)) return this.scriptCache.get(stem);
    // one fetch for all who ask while it is under way; a fetch that failed is not kept, so the next asks anew
    let asked = this._scriptAsked.get(stem);
    if (!asked) {
      asked = this._fetchMerged(stem).finally(() => {
        if (this._scriptAsked.get(stem) === asked) this._scriptAsked.delete(stem);
      });
      this._scriptAsked.set(stem, asked);
    }
    return asked;
  }

  async _fetchMerged(stem) {
    const data = await this._fetchRaw(stem);
    let merged = data;
    if (stem !== 'saveload') {
      if (!this.saveloadScript) this.saveloadScript = await this.fetchScript('saveload');
      const tail = this.saveloadScript;
      const off = data.instructions.length + 1;
      const shifted = tail.instructions.map((ins) => {
        // the save screen's `○` labels are plain labels, not the scene names the port reads from them
        if (ins.op === 'scene_marker' || ins.op === 'savepoint') return { op: 'nop', indent: ins.indent, lineNo: ins.lineNo, tail: true };
        const c = { ...ins, tail: true };
        if (c.op === 'if') c.endIdx += off;
        if (c.op === 'loop') c.startIdx += off;
        return c;
      });
      const add = (own, extra) => {
        const out = { ...own };
        for (const [k, v] of Object.entries(extra || {})) if (!(k in out)) out[k] = v + off;
        return out;
      };
      merged = {
        ...data,
        ownLength: data.instructions.length,
        instructions: [...data.instructions, { op: 'eof', indent: 0, lineNo: 0 }, ...shifted],
        labels: add(data.labels, tail.labels),
        normalizedLabels: add(data.normalizedLabels, tail.normalizedLabels),
      };
    }
    this.scriptCache.set(stem, merged);
    return merged;
  }

  resolveLabel(script, target) {
    return findLabel(script, target);
  }

  stop() {
    this.runToken++;
    this.running = false;
    this.paused = false;
    this._pauseStartedMs = 0; // the pause ends with the run; left set, it would hold the next script's stopwatch
    this._gapClean = false;
    this.skipMode = false;
    this.onKeyJumpTarget = null;
    this._settingsBack = null;
    this._settingsOpen = null;
    this._clearWaiters();
    this.stage.releaseWaits();
    if (this.stage.abortUi) this.stage.abortUi();
    if (this.stage.setPaused) this.stage.setPaused(false);
    this.cb.onWaiting(false);
    this.cb.onHideOverlays();
  }

  setPaused(isPaused) {
    if (this.paused === isPaused) return;
    this.paused = isPaused;
    this.audio.setPaused(isPaused);
    if (this.stage.setPaused) this.stage.setPaused(isPaused); // the frame clock stops with the script clock
    if (isPaused) {
      this._pauseStartedMs = this.clock.now();
    } else if (this._pauseStartedMs > 0) {
      // the stopwatch does not count while the pause menu is open
      this.timerStartMs += this.clock.now() - this._pauseStartedMs;
      this._pauseStartedMs = 0;
    }
  }

  _clearWaiters() {
    this._advanceResolve = null;
    this._choiceResolve = null;
    this._cmndResolve = null;
  }

  /**
   * Starts a script. `boot` is the program's own start (start.txt): nothing is prepared for it. Otherwise
   * it is this port entering a scene directly, which first puts the stage in the state the title script
   * leaves behind.
   */
  async startScript(scriptName, startLabel = '', resetVars = false, { boot = false } = {}) {
    this.stop();
    const token = this.runToken;
    if (resetVars) {
      this.vars = {
        logicC007A: 1, logicC007B: 1, logicC009A: 1,
        logicC249: 2, logicC253: 2, logicC256: 2, logicC267: 1, logicC271: 2,
        logicCC07: 1, spriteLoadPAINTCount: 0,
      };
      this.arrays = {};
      this.location = '';
      this.sceneTitle = '';
    }
    this.callStack = [];
    this.pendingSelects = [];
    this.pendingCmnd = this._emptyCmnd();
    this.cmndMode = 1;
    this.savePoint = null;
    if (resetVars) { this.placeIndex = 0; this.musicName = ''; }
    this.currentDialogue = null;
    this.cb.onClearDialogue();
    this.audio.stop('voice');
    this.audio.stop('se1');
    this.audio.stop('se2');
    if (boot) {
      if (this.stage.resetAll) this.stage.resetAll();
      this.audio.stop('music');
      this._setStopwatch(0);
      this.timerRunning = false;
    } else {
      this.stage.clearAllGameplayLayers();
      // The original reaches a scene from its title script, which has already started the stopwatch.
      this._setStopwatch(0);
      this.timerRunning = true;
    }
    this.timerBase = 0;
    this.loopCut = null;

    if (!this.saveloadScript) {
      this.saveloadScript = await this.fetchScript('saveload');
    }
    const sc = await this.fetchScript(scriptName);
    if (token !== this.runToken) return;

    this.script = sc;
    if (this.cb.onScript) this.cb.onScript(String(sc.stem || scriptName).replace(/\.[^.]+$/, '').toLowerCase());
    this.pc = 0;
    if (startLabel) {
      const idx = this.resolveLabel(sc, startLabel);
      if (idx >= 0) this.pc = idx;
    }
    this.running = true;
    this._loop(token);
  }

  /**
   * Mouse click / Space / Enter. A click ends the hold after a line (and voice.wait) early. While an
   * OnKeyJump target is set it jumps there instead, and the blocked script command lets go. It does not cut
   * a running pan, sprite or film short: those keep their own time, as in the original.
   */
  userAdvance() {
    if (!this.running) return;
    if (this.onKeyJumpTarget && this.script) {
      const idx = this.resolveLabel(this.script, this.onKeyJumpTarget);
      this.onKeyJumpTarget = null;
      if (idx >= 0) {
        this.pc = idx;
        this.stage.releaseWaits();
        if (this._advanceResolve) {
          const r = this._advanceResolve;
          this._advanceResolve = null;
          r('jump');
        }
        return;
      }
    }
    if (this._advanceResolve) {
      const r = this._advanceResolve;
      this._advanceResolve = null;
      this.cb.onWaiting(false);
      r('click');
    }
  }

  /**
   * Called where the script starts to wait. The original's render thread takes every script line that is
   * waiting in one frame (sub_00418480), so what the script sends before it waits shows up together.
   */
  _blocks() { this.stage.faceHold = false; }

  /** Awaits a blocking stage animation. Skip mode does not wait for it. */
  _stageWait(promise) {
    if (!promise || this.skipMode) return Promise.resolve();
    this._blocks();
    return promise;
  }

  selectChoice(index) {
    if (this._choiceResolve) {
      const r = this._choiceResolve;
      this._choiceResolve = null;
      r(index);
    }
  }

  selectCmnd(action) {
    if (this._cmndResolve) {
      const r = this._cmndResolve;
      this._cmndResolve = null;
      r(action);
    }
  }

  /** Ticks on the stopwatch (10 ms each); frozen while the pause menu is open. */
  _stopwatchTicks() {
    const now = this.clock.now();
    const held = this._pauseStartedMs > 0 ? now - this._pauseStartedMs : 0;
    return (now - this.timerStartMs - held) / TICK_MS;
  }

  _setStopwatch(ticks) {
    const now = this.clock.now();
    const held = this._pauseStartedMs > 0 ? now - this._pauseStartedMs : 0;
    this.timerStartMs = now - held - ticks * TICK_MS;
  }

  /** One-shot check used by the running sprite / film / shake loop (sub_00456b30). */
  pollLoopCut() {
    if (this.loopCut === null || !this.timerRunning) return false;
    if (this._stopwatchTicks() < this.loopCut) return false;
    this.loopCut = null;
    return true;
  }

  /**
   * Waits until `isDone()` holds. Polls at the original's 14 ms timer period.
   * A click ends the wait only when `clickEnds`; an OnKeyJump jump always does.
   */
  _waitFor(isDone, token, clickEnds = false) {
    this._blocks();
    if (isDone()) return Promise.resolve('time');
    return new Promise((resolve) => {
      let iv = null;
      const finish = (reason) => {
        if (iv === null) return;
        this.clock.clearInterval(iv);
        iv = null;
        if (this._advanceResolve === onAdvance) this._advanceResolve = null;
        resolve(reason);
      };
      const onAdvance = (reason) => {
        if (reason === 'click' && !clickEnds) {
          this._advanceResolve = onAdvance; // not a wait a click may shorten
          return;
        }
        finish(reason);
      };
      this._advanceResolve = onAdvance;
      iv = this.clock.setInterval(() => {
        if (token !== this.runToken) return finish('abort');
        if (this.paused) return;
        if (isDone()) finish('time');
      }, TIMER_PERIOD_MS);
    });
  }

  /**
   * Holds the script for `ms` of unpaused time, counted in whole 14 ms timer periods as the original counts
   * it. The original's periods come from one free-running timer, so a hold that follows another one starts
   * on the period the first ended on. Here every hold polls on its own, so the time a poll came late (or
   * early) is carried into the next hold; otherwise a run of holds would drift by a few ms each.
   */
  async _hold(ms, token, clickEnds = false, until = null) {
    if (ms <= 0) return 'time';
    const HALF = TIMER_PERIOD_MS / 2;
    let last = this.clock.now();
    let left = Math.ceil(ms / TIMER_PERIOD_MS) * TIMER_PERIOD_MS;
    const off = this._holdEnd === undefined ? NaN : last - this._holdEnd; // how late this hold starts
    if (Math.abs(off) < TIMER_PERIOD_MS) left -= off;
    this._holdEnd = undefined;
    let cut = false;
    const reason = await this._waitFor(() => {
      const now = this.clock.now();
      if (!this.paused) left -= now - last;
      last = now;
      if (left > HALF && until && until()) cut = true;
      return left <= HALF || cut;
    }, token, clickEnds);
    if (reason === 'time' && !cut) this._holdEnd = last + left; // the moment this hold was due to end
    return reason;
  }

  /** True in the opening script, while the maker logos can be on screen (see %timer). */
  _startTrim() {
    const stem = String(this.script?.stem || '').replace(/\.[^.]+$/, '').toLowerCase();
    return stem === 'start' && !!this.stage.logo && Array.isArray(this.stage.clearColor);
  }

  _screenBlack() {
    return this.stage.clearColor.every((c) => c === 0);
  }

  _waitVoiceEnd(token) {
    // voice.wait (0x41dbc3): ends when the voice channel runs out or on a click; the voice keeps playing
    return this._waitFor(() => !this.audio.isVoiceActive(), token, true);
  }

  _sleep(ms, token) {
    this._blocks();
    if (ms <= 0) return Promise.resolve('time');
    return new Promise((resolve) => {
      const t = this.clock.setTimeout(() => {
        if (this._advanceResolve === skipFn) this._advanceResolve = null;
        this.cb.onWaiting(false);
        resolve('time');
      }, ms);
      const skipFn = (reason) => {
        this.clock.clearTimeout(t);
        this.cb.onWaiting(false);
        resolve(reason);
      };
      this._advanceResolve = skipFn;
    });
  }

  /** Click pacing and Skip: moves the stopwatch on to `targetTicks`, and the scene's voice by as much. */
  _jumpClock(targetTicks) {
    const ahead = targetTicks - this._stopwatchTicks();
    if (ahead <= 0) return;
    this._setStopwatch(targetTicks);
    this.audio.skipVoice?.((ahead * TICK_MS) / 1000);
  }

  /** From here to the next line, nothing but faces and waits (a silent gap); at most a few commands. */
  _silentAhead() {
    const ins = this.script?.instructions || [];
    for (let i = this.pc; i < ins.length && i < this.pc + 24; i++) {
      const x = ins[i];
      if (x.op === 'dialogue') return true;
      if (x.op === 'nop') continue;
      if (x.op !== 'cmd' || !SILENT_GAP.test(x.cmd)) return false;
    }
    return false;
  }

  /** Blocks until the stopwatch reaches `targetTicks` (%timer.wait / %timer.delta). */
  async _waitUntilTimer(targetTicks, token, hadRecentDialogue) {
    if (!this.timerRunning) return; // no %timer.start yet: the original returns at once (0x456935)
    // Skip (the panel's key, or Ctrl held) moves the voice on with the stopwatch, so that the two are still
    // in step when it is switched off in the middle of a scene
    if (this.skipMode) {
      await this._sleep(35, token);
      if (token === this.runToken) this._jumpClock(targetTicks);
      return;
    }
    // Skip switched on while the line plays ends the wait at once
    const due = () => this.skipMode || this._stopwatchTicks() >= targetTicks;

    // The port's Click pacing. A scene's voice is one recording the lines are timed against (its street noise
    // and footsteps are in it too), so the line runs to its time as with Voice Sync and the scene plays on by
    // itself. A click before that time moves the stopwatch and the voice on to it together: the rest of the
    // line's voice is skipped.
    if (this.timingMode === 'click' && hadRecentDialogue) {
      const reason = await this._waitFor(due, token, true);
      if (token !== this.runToken) return;
      if (reason === 'click' || this.skipMode) {
        this._jumpClock(targetTicks);
        this._gapClean = reason === 'click';
      }
      return;
    }

    // Click pacing, after a click: a gap before the next line in which only faces open and close is
    // silence in the recording; the clock and the voice jump over it together, so the next line comes at once
    if (this._gapClean && this.timingMode === 'click' && this._silentAhead()) {
      this._jumpClock(targetTicks);
      return;
    }

    await this._waitFor(due, token, false);
    if (token === this.runToken && this.skipMode) this._jumpClock(targetTicks);
  }

  async _loop(token) {
    let hadRecentDialogue = false;
    let opsSinceYield = 0;
    let loadFails = 0; // times in a row the next script did not come

    while (this.running && token === this.runToken && this.script) {
      // A script that runs off its end would run on into the save screen's part; none does. Here it goes
      // back to the title.
      const past = this.pc < 0 || this.pc >= this.script.instructions.length;
      let ins = past ? { op: 'eof', lineNo: 0 } : this.script.instructions[this.pc];
      this.pc++;
      if (ins.op === 'nop') continue;
      // Click pacing skips a silent gap after a click only while nothing but faces happens in it
      if (this._gapClean && !(ins.op === 'cmd' && SILENT_GAP.test(ins.cmd))) this._gapClean = false;
      if (ins.op === 'eof') ins = { op: 'load', target: 'starmenu', lineNo: ins.lineNo };

      opsSinceYield++;
      if (opsSinceYield >= 80) {
        opsSinceYield = 0;
        await (this.clock.yield ? this.clock.yield() : new Promise((r) => setTimeout(r, 0)));
        if (token !== this.runToken) return;
      }

      try {
        if (ins.op === 'savepoint') {
          this.location = ins.location;
          // a place the table does not have leaves the place as it was
          const row = SAVE_PLACES.findIndex((r) => r[0] === String(ins.location || '').trim());
          if (row >= 0) this.placeIndex = row;
          this.savePoint = { stem: this.script.stem, pc: this.pc - 1, place: this.placeIndex };
          this.cb.onLocation(this.location, this.sceneTitle);
          continue;
        }
        if (ins.op === 'scene_marker') {
          this.sceneTitle = ins.title;
          this.cb.onLocation(this.location, this.sceneTitle);
          continue;
        }

        if (ins.op === 'dialogue') {
          this.currentDialogue = {
            id: ins.id,
            speaker: ins.speaker,
            jp: ins.jp,
            script: this.script.stem,
          };
          this.cb.onDialogue(this.currentDialogue);
          hadRecentDialogue = true;

          // With Click pacing a line that a %timer wait follows is held by that wait (_waitUntilTimer).
          const nextIns = this.script.instructions[this.pc];
          const timed = this.timingMode === 'click' && nextIns?.op === 'cmd' &&
            (nextIns.cmd === '%timer.wait' || nextIns.cmd === '%timer.delta' || nextIns.cmd === '%timer');
          if (!timed) {
            // A line holds the script for N x 10 timer periods, N being the number after the closing quote
            // (100 periods when there is none), then the script goes on by itself; a mouse click ends the
            // hold early (0x4273b6, sub_00456c40).
            const periods = ins.flag > 0 ? ins.flag * 10 : 100;
            await this._hold(this.skipMode ? 20 : periods * TIMER_PERIOD_MS, token, true);
            if (this.timingMode === 'click') hadRecentDialogue = false;
          }
          continue;
        }

        if (ins.op === 'assign') {
          this.vars[ins.name] = evalExpr(ins.valueExpr, this.vars, this.arrays);
          continue;
        }
        if (ins.op === 'assign_arr') {
          const idx = Math.trunc(evalExpr(ins.indexExpr, this.vars, this.arrays));
          if (!this.arrays[ins.name]) this.arrays[ins.name] = {};
          this.arrays[ins.name][idx] = evalExpr(ins.valueExpr, this.vars, this.arrays);
          continue;
        }

        if (ins.op === 'if') {
          const truth = evalExpr(ins.expr, this.vars, this.arrays);
          if (!truth) this.pc = ins.endIdx;
          continue;
        }
        if (ins.op === 'loop') {
          const truth = evalExpr(ins.expr, this.vars, this.arrays);
          if (truth) this.pc = ins.startIdx;
          continue;
        }

        if (ins.op === 'goto') {
          const idx = this.resolveLabel(this.script, ins.target);
          if (idx >= 0) this.pc = idx;
          continue;
        }

        if (ins.op === 'call') {
          const idx = this.resolveLabel(this.script, ins.target);
          if (idx >= 0) {
            this.callStack.push(this.pc);
            this.pc = idx;
          }
          continue;
        }

        if (ins.op === 'on.call') {
          const n = Math.trunc(evalExpr(ins.expr, this.vars, this.arrays));
          const tgt = ins.targets[n - 1];
          if (tgt) {
            const idx = this.resolveLabel(this.script, tgt);
            if (idx >= 0) {
              this.callStack.push(this.pc);
              this.pc = idx;
            }
          }
          continue;
        }

        if (ins.op === 'return') {
          if (this.callStack.length > 0) {
            this.pc = this.callStack.pop();
          }
          continue;
        }

        if (ins.op === 'load') {
          let targetStem = ins.target.replace(/\.[^.]+$/, '').toLowerCase();
          let nextSc;
          try {
            if (isPatchLang(this.lang)) targetStem = await this._pastSeOnly(targetStem);
            if (token !== this.runToken) return;
            nextSc = await this.fetchScript(targetStem);
          } catch (err) {
            if (token !== this.runToken) return;
            // The script did not come: the connection, most likely. The game stays on this instruction (a
            // save made meanwhile goes on from it) and asks again after a while, sooner at first; to run
            // on into the lines after the load, or back to the title, would lose the player's place.
            this.pc--;
            loadFails++;
            console.error(`[VM] Could not load ${targetStem} (try ${loadFails}):`, err);
            if (this.cb.onScriptWait) this.cb.onScriptWait(true, targetStem);
            const ms = Math.min(8000, 500 * 2 ** Math.min(loadFails - 1, 4));
            await new Promise((resolve) => { this.clock.setTimeout(resolve, ms); });
            if (token !== this.runToken) return;
            continue;
          }
          if (token !== this.runToken) return;
          if (loadFails) {
            loadFails = 0;
            if (this.cb.onScriptWait) this.cb.onScriptWait(false, targetStem);
          }
          this.script = nextSc;
          this.pc = 0;
          this.callStack = [];
          this.onKeyJumpTarget = null;
          this._settingsBack = null;
          hadRecentDialogue = false;
          if (this.cb.onScript) this.cb.onScript(targetStem);
          continue;
        }

        if (ins.op === 'end') {
          // `end` closes the program (0x41b9xx posts the quit message)
          this.running = false;
          if (this.cb.onExit) this.cb.onExit();
          return;
        }

        if (ins.op === 'OnKeyJump') {
          this.onKeyJumpTarget = ins.target;
          continue;
        }
        if (ins.op === 'ResetOnKeyJump') {
          this.onKeyJumpTarget = null;
          continue;
        }

        if (ins.op === 'select02' || ins.op === 'select02can') {
          // the row of boxes of the title and settings screens; the list ends at the first empty label
          const blank = ins.options.findIndex((label) => !String(label ?? '').length);
          const all = (blank >= 0 ? ins.options.slice(0, blank) : ins.options).slice(0, 40).map(String);
          if (this._isSettingsRow(all) && this.cb.systemSettings) {
            const n = await this._systemSettings(all, token);
            if (token !== this.runToken) return;
            this.vars['select02.number'] = n;
            continue;
          }
          // the boxes shown, each with the number the script gives it
          const boxes = all.map((label, i) => ({ label, n: i + 1 })).filter((b) => !FIXED_SETTINGS.has(b.label.trim()));
          let r = await this._select02(boxes.map((b) => b.label), { cancel: ins.op === 'select02can' });
          if (token !== this.runToken) return;
          if (r >= 1 && r <= boxes.length) r = boxes[r - 1].n;
          if (r === 1 && this._isTitleStart() && this.cb.onStartChoice) {
            // the port's own: Start asks New Game or Continue (the quick save) when there is a quick save
            const pick = await this.cb.onStartChoice();
            if (token !== this.runToken) return;
            if (pick === 1) {
              if (this.cb.onContinue) this.cb.onContinue(); // loads the quick save, which ends this run
              return;
            }
            if (pick !== null && pick !== undefined && pick !== 0) r = 0; // right click: back to the row
          }
          this.vars['select02.number'] = r;
          continue;
        }

        if (ins.op === 'select' || ins.op === 'selectCancel') {
          // the list ends at the first empty label, and at twelve (sub_00413360)
          const blank = ins.options.findIndex((label) => !String(label ?? '').length);
          const options = (blank > 0 ? ins.options.slice(0, blank) : ins.options).slice(0, 12);
          const items = options.map((label, i) => ({ index: i + 1, labelEn: label, labelJp: label }));
          const cancel = ins.op === 'selectCancel';
          const chosenIdx = await new Promise((resolve) => {
            this._blocks(); this._choiceResolve = resolve;
            this.cb.onChoices(items, { cancel });
          });
          if (token !== this.runToken) return;
          // a right-click cancel gives 999 (sub_00411f40)
          this.vars['select.number'] = chosenIdx < 0 ? 999 : chosenIdx + 1;
          continue;
        }

        if (ins.op === 'cmd') {
          hadRecentDialogue = await this._execCmd(ins, token, hadRecentDialogue);
        }
      } catch (err) {
        console.error(`[VM] Error at ${this.script?.stem}:${ins.lineNo}`, ins, err);
      }
    }
  }

  /** The running script's name, lower case and without its extension. */
  _stemNow() {
    return String(this.script?.stem || '').replace(/\.[^.]+$/, '').toLowerCase();
  }

  /** The title menu's row, whose first box starts a new game (starmenu: `if select02.number==1` then the goto). */
  _isTitleStart() {
    if (this._stemNow() !== 'starmenu') return false;
    const next = this.script.instructions[this.pc + 1];
    return next?.op === 'goto' && next.target === '通常のゲームを始める';
  }

  /** Where a load of `stem` goes in Russian and Spanish: past the 2006 scenes to the one they lead on to. */
  async _pastSeOnly(stem) {
    for (let n = 0; SE_ONLY.has(stem) && n < 4; n++) {
      const sc = await this.fetchScript(stem);
      const next = (sc?.instructions || []).filter((x) => x.op === 'load').map((x) => x.target.replace(/\.[^.]+$/, '').toLowerCase());
      const on = next.find((t) => t !== 'starmenu');
      if (!on) break;   // a scene that ends the game has nowhere to go on to
      stem = on;
    }
    return stem;
  }

  /** True when the choice `target` runs into a load of one of the 2006 scenes before any other load. */
  _leadsToSeOnly(target) {
    const at = this.resolveLabel(this.script, target);
    if (at < 0) return false;
    const ins = this.script.instructions;
    for (let i = at; i < ins.length; i++) {
      if (ins[i].op === 'load') return SE_ONLY.has(ins[i].target.replace(/\.[^.]+$/, '').toLowerCase());
    }
    return false;
  }

  /** Opens the select02 row and waits for its answer: the item's number from 1, or 999 for a cancel. */
  async _select02(labels, opts) {
    this._blocks();
    if (!this.stage.select02Open) return opts.cancel ? 999 : 1;
    const r = await this.stage.select02Open(labels, opts);
    return r === null || r === undefined ? 999 : r;
  }

  /** The Face Size list: "back" first, then the sizes with the current one starred (0x41c0f0 on). */
  async _qualityList(kind, token) {
    const names = QUALITY[kind];
    const current = this.quality[kind];
    const labels = [BACK_LABEL, ...names.map((n, i) => (i === current ? `${n} *` : n))];
    const r = await this._select02(labels, { cancel: true });
    if (token !== this.runToken) return;
    if (r === 1 || r === 999 || r - 2 >= names.length) { this.vars['select02.number'] = 999; return; }
    this.vars['select02.number'] = r - 1;
    this.quality[kind] = r - 2;
    if (this.stage.setQuality) this.stage.setQuality(this.quality);
    if (this.cb.onQuality) this.cb.onQuality({ ...this.quality });
  }

  /** True for the row of the System Settings screen (system01). */
  _isSettingsRow(labels) {
    return this._stemNow() === 'system01' && labels.some((s) => s.trim() === 'Face Size');
  }

  /**
   * The System Settings row as the port has it, from the page's `systemSettings`: a box for each group of
   * settings, then the script's Return. A group opens a list of its settings, and a setting a list of its
   * values (_settingsList), or the group is one list of gauges (Volume); Return or a right click goes back
   * one step. Answers with a number of the
   * script's own row: its Return's (or 999) to leave the screen, its Face Size's for the script's own list
   * with Asuka's face to judge it by (after which the group comes up again), and 0, which no box of the
   * script's has, for the row again (the script goes round to its top, which places the row anew).
   */
  async _systemSettings(row, token) {
    const scriptNo = (label) => row.findIndex((s) => s.trim() === label) + 1;
    const leave = (r) => (r === 999 ? 999 : scriptNo('Return') || 999);
    let g = this._settingsBack;
    this._settingsBack = null;
    if (g === null) {
      const groups = this.cb.systemSettings.groups();
      const r = await this._select02([...groups.map((x) => x.label), 'Return'], { cancel: true });
      if (token !== this.runToken) return 999;
      if (r < 1 || r > groups.length) return leave(r);
      g = r - 1;
    }
    const group = this.cb.systemSettings.groups()[g];
    if (!group) return 0;
    if (group.gauges) {
      // each box a gauge that sets its level as it moves; the list stays up until Return
      this._settingsPlace();
      const gauges = group.gauges.map((x) => ({ value: x.value(), set: x.set }));
      await this._select02([BACK_LABEL, ...group.gauges.map((x) => x.label)], { cancel: true, gauges: [null, ...gauges] });
      return 0;
    }
    if (!group.items) {
      await this._settingsList(g, null, token);
      return 0;
    }
    for (;;) {
      // asked for again each time round: the words follow the language
      const items = this.cb.systemSettings.groups()[g].items;
      this._settingsPlace();
      const r = await this._select02([BACK_LABEL, ...items.map((x) => x.label)], { cancel: true });
      if (token !== this.runToken) return 999;
      if (r < 2 || r - 2 >= items.length) return 0;
      const item = items[r - 2];
      if (item.script) {
        const n = scriptNo(item.script);
        if (n) {
          this._settingsBack = g;
          return n;
        }
        continue;
      }
      await this._settingsList(g, r - 2, token);
      if (token !== this.runToken) return 999;
    }
  }

  /** The setting `i` of group `g` (or the group itself when `i` is null), as the page gives it now. */
  _setting(g, i) {
    const group = this.cb.systemSettings.groups()[g];
    return i === null ? group : group?.items?.[i];
  }

  /** The labels of a setting's list: Return, then its values, the current one starred as the game marks it. */
  _settingLabels(setting) {
    return [BACK_LABEL, ...setting.values().map((v) => (v.on ? `${v.label} *` : v.label))];
  }

  /**
   * One setting's list. A pick sets the value and the list comes again with the star moved, as the script's
   * Face Size list does; Return or a right click closes it. A setting with `now` acts in the click itself
   * (full screen, which a browser allows only there) rather than when the list has closed.
   */
  async _settingsList(g, i, token) {
    for (;;) {
      const setting = this._setting(g, i);
      if (!setting) return;
      const count = setting.values().length;
      const now = setting.now ? (n) => { if (n >= 2 && n - 2 < count) setting.now(n - 2); } : null;
      this._settingsOpen = { g, i };
      this._settingsPlace();
      const r = await this._select02(this._settingLabels(setting), { cancel: true, now });
      this._settingsOpen = null;
      if (token !== this.runToken) return;
      if (r < 2 || r - 2 >= count) return;
      if (setting.pick) setting.pick(r - 2);
    }
  }

  /** A setting changed while its list is up (full screen left with the key): the star moves to it. */
  settingsChanged() {
    const at = this._settingsOpen;
    if (!at || !this.stage.select02Relabel) return;
    const setting = this._setting(at.g, at.i);
    if (setting) this.stage.select02Relabel(this._settingLabels(setting));
  }

  /** The settings lists stand where the screen's script places its own; a menu that closes forgets its place. */
  _settingsPlace() {
    if (this.stage.select02Locate) this.stage.select02Locate(SETTINGS_LIST.x, SETTINGS_LIST.y);
    if (this.stage.select02Style) this.stage.select02Style(...SETTINGS_LIST.style);
  }

  _numArg(arg) {
    const v = Number.parseFloat(String(arg ?? '').trim());
    if (Number.isFinite(v)) return v;
    const e = Number(evalExpr(arg, this.vars, this.arrays));
    return Number.isFinite(e) ? e : 0;
  }

  /**
   * Where the game is, as a save records it. A save is made from the save screen, whose lines are joined on
   * behind every script: the place to come back to is the line of the script itself that led there. That
   * is the command menu's wait, which shows the menu again after a load.
   */
  _gamePosition() {
    const own = this.script?.ownLength ?? Infinity;
    const pc = Math.max(0, this.pc - 1);
    if (pc <= own) return { pc, callStack: [...this.callStack] };
    let j = -1;
    for (let i = this.callStack.length - 1; i >= 0; i--) if (this.callStack[i] <= own) { j = i; break; }
    if (j < 0) return { pc: 0, callStack: [] };
    const back = this.callStack[j];
    const before = this.script.instructions[back - 1];
    return { pc: before && before.cmd === '%cmnd.wait' ? back - 1 : back, callStack: this.callStack.slice(0, j) };
  }

  _intArg(arg) {
    if (arg === undefined || arg === null || arg === '') return 0;
    const v = Number(evalExpr(arg, this.vars, this.arrays));
    return Number.isFinite(v) ? Math.trunc(v) : 0;
  }

  _intArgs(args) {
    return (args || []).map((a) => this._intArg(a));
  }

  async _execCmd(ins, token, hadRecentDialogue) {
    const { cmd, args, argStr } = ins;
    // the album has just slid away: see %timer.wait
    if (this._albumGone && cmd !== '%timer.start' && cmd !== '%timer.wait') this._albumGone = false;

    // ---- Pictures: background layer, ten bg02 layers, event inset, band cover ----
    // A picture command returns once the picture is loaded and its fade has started; nothing waits for a
    // fade to end, and nothing here touches the dialogue line (sub_0041a770, sub_00419a10).
    if (cmd === '%s' || cmd === 'bg.open' || cmd === 'bg.load') {
      // the background layer is the one loader that does not mark its picture as seen in the album
      if (args[0]) await this.stage.bgOpen(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === '%s.clear' || cmd === 'bg.close') {
      this.stage.bgClose();
      return hadRecentDialogue;
    }
    if (cmd === 'bg.overlap' || cmd === 'bg.overlapQuick' || cmd === 'bg.overlapTimeStep') {
      // the old picture fades out over the new one: 51 frames, 5 for Quick, or in steps of S (sub_0040ade0)
      const step = cmd === 'bg.overlapQuick' ? 60 : cmd === 'bg.overlapTimeStep' ? this._intArg(args[1]) : 5;
      if (args[0]) await this.stage.bgOverlap(args[0], step);
      return hadRecentDialogue;
    }
    if (cmd === 'bg.fadein') {
      if (args[0]) await this.stage.bgFadeIn(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === 'bg.fadeout') {
      this.stage.bgFadeOut();
      return hadRecentDialogue;
    }
    if (cmd === 'bg.black' || cmd === '%black' || cmd === '%qblack') {
      // %black and %qblack post the same message: a solid black background picture, at once (0x41b246)
      this.stage.bgSolid('black');
      return hadRecentDialogue;
    }
    if (cmd === 'bg.white' || cmd === '%white' || cmd === '%qwhite') {
      this.stage.bgSolid('white');
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.current') {
      this.stage.bg02Select(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.open' || cmd === 'bg02.load') {
      // marks the picture as seen in the album (0x40adad); bg02.load is the same without the spin reset
      if (args[0] && (await this.stage.bg02Open(args[0], { keepSpin: cmd === 'bg02.load' }))) this.cb.onUnlockCg(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.SetUserMatrix' || cmd === 'bg03.SetUserMatrix') {
      const v = [0, 1, 2, 3, 4, 5].map((i) => this._numArg(args[i]));
      if (this.stage.layerSetUserMatrix) this.stage.layerSetUserMatrix(cmd.slice(0, 4), v);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.ResetUserMatrix' || cmd === 'bg03.ResetUserMatrix') {
      if (this.stage.layerSetUserMatrix) this.stage.layerSetUserMatrix(cmd.slice(0, 4), null);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.SetRenzokuRotateZ' || cmd === 'bg02.ResetRenzokuRotateZ') {
      if (this.stage.layerSetSpin) this.stage.layerSetSpin(cmd === 'bg02.SetRenzokuRotateZ' ? this._numArg(args[0]) : null);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.SetRotateZ') {
      if (this.stage.layerSetRotateZ) this.stage.layerSetRotateZ(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.SetResize' || cmd === 'bg03.SetResize') {
      if (this.stage.layerSetResize) this.stage.layerSetResize(cmd.slice(0, 4), this._numArg(args[0]), this._numArg(args[1]));
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.SetPictureAnimeMode' || cmd === 'bg03.SetPictureAnimeMode') {
      if (this.stage.layerSetAnime) {
        this.stage.layerSetAnime(cmd.slice(0, 4), this._intArg(args[0]), this._intArg(args[1]), this._numArg(args[2]), this._numArg(args[3]));
      }
      return hadRecentDialogue;
    }
    if (cmd === 'bg03.open') {
      if (this.stage.bg03Open) await this.stage.bg03Open();
      return hadRecentDialogue;
    }
    if (cmd === 'bg03.close') {
      if (this.stage.bg03Close) this.stage.bg03Close();
      return hadRecentDialogue;
    }
    if (cmd === 'FSystem') {
      if (this.stage.fsystem) await this.stage.fsystem(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === 'dd.bg.color') {
      if (this.stage.setClearColor) this.stage.setClearColor(this._intArgs(args));
      return hadRecentDialogue;
    }
    if (cmd === 'framewait') {
      // N rendered frames (sub_0041bbc0 family); not a wait a click may shorten
      await this._hold(this.skipMode ? 0 : this._intArg(args[0]) * TIMER_PERIOD_MS, token, false);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.overlap' || cmd === 'bg02.overlapQuick' || cmd === 'bg02.overlapTimeStep') {
      const step = cmd === 'bg02.overlapQuick' ? 60 : cmd === 'bg02.overlapTimeStep' ? this._intArg(args[1]) : 5;
      if (args[0]) await this.stage.bg02Overlap(args[0], step);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.fadein') {
      if (args[0]) await this.stage.bg02FadeIn(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.fadeout') {
      this.stage.bg02FadeOut();
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.close') {
      this.stage.bg02Close();
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.black' || cmd === 'bg02.white') {
      this.stage.bg02Solid(cmd.slice(5));
      return hadRecentDialogue;
    }
    if (cmd === 'cover.adventure' || cmd === 'cover.opening') {
      this.stage.setCoverHidden(cmd === 'cover.opening');
      return hadRecentDialogue;
    }
    if (cmd === '%event') {
      if (args[0]) {
        await this.stage.eventOpen(args[0]);
        this.cb.onUnlockCg(args[0]);
      }
      return hadRecentDialogue;
    }
    if (cmd === '%eventclose') {
      this.stage.eventClose();
      return hadRecentDialogue;
    }

    // ---- Faces ----
    if (cmd === '%faceFormation') {
      this.stage.setFaceFormation(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%face' || cmd === '%face2') {
      // with no picture given the name is used as the picture name (0x40ecb9)
      await this.stage.faceShow(this._intArg(args[0]), args[2] || args[1] || '', cmd === '%face2' ? 2 : 1);
      // the face is placed once the script waits on something, with the subtitle of its line (see _blocks)
      this.stage.faceHold = true;
      return hadRecentDialogue;
    }
    if (cmd === '%faceX') {
      await this.stage.faceExpr(this._intArg(args[0]), args[1] || '');
      return hadRecentDialogue;
    }
    if (cmd === '%faceclose' || cmd === '%facecloseAll') {
      // closing a face also clears the line on screen (sub_00415eb0)
      if (cmd === '%faceclose') this.stage.faceClose(this._intArg(args[0]));
      else this.stage.faceCloseAll();
      this.currentDialogue = null;
      this.cb.onClearDialogue();
      return hadRecentDialogue;
    }

    // ---- Audio: four channels (voice / se1 / se2 / music) ----
    if (cmd === '%midi.play' || cmd === '%midi.playrepeat') {
      // %midi.play plays the track once, %midi.playrepeat loops it (0x41e32e / 0x41e3fd)
      this.audio.playMidi(args[0], cmd === '%midi.playrepeat');
      return hadRecentDialogue;
    }
    if (cmd === '%midi.stop' || cmd === 'music.stop') {
      this.audio.stop('music');
      return hadRecentDialogue;
    }
    if (cmd === 'music.play') {
      if (args[0]) {
        this.musicName = args[0];
        this.audio.play('music', args[0], this._intArg(args[1]) !== 0);
      }
      return hadRecentDialogue;
    }
    if (cmd === 'music.continue') {
      if (args[0]) {
        this.musicName = args[0];
        this.audio.continueMusic(args[0], this._intArg(args[1]) !== 0);
      }
      return hadRecentDialogue;
    }
    if (cmd === 'music.default') {
      this.musicName = '';
      return hadRecentDialogue;
    }
    if (cmd === '%sound.play' || cmd === 'voice.play') {
      // The original has the buffer playing before the command returns (0x459f32), so the %timer.start on
      // the next script line starts with the sound. A browser starts later; wait for it.
      if (args[0]) {
        const started = this.audio.play('voice', args[0], false);
        if (!this.skipMode) await started;
      }
      return hadRecentDialogue;
    }
    if (cmd === '%sound.playrepeat' || cmd === 'voice.repeat') {
      // a looping ambient sits on the voice channel (0x41da24)
      if (args[0]) this.audio.play('voice', args[0], true, 'se');
      return hadRecentDialogue;
    }
    if (cmd === '%sound.stop' || cmd === 'voice.stop') {
      this.audio.stop('voice');
      return hadRecentDialogue;
    }
    if (cmd === 'se1.play' || cmd === 'se2.play') {
      if (args[0]) this.audio.play(cmd.slice(0, 3), args[0], this._intArg(args[1]) !== 0);
      return hadRecentDialogue;
    }
    if (cmd === 'voice.wait') {
      if (!this.skipMode) await this._waitVoiceEnd(token);
      return hadRecentDialogue;
    }
    {
      const m = /^(music|voice|se1|se2)\.(stop|fadeout|fadein|volume|default)$/.exec(cmd);
      if (m) {
        const ch = m[1];
        if (m[2] === 'stop') this.audio.stop(ch);
        else if (m[2] === 'fadeout') this.audio.fadeOut(ch);
        else if (m[2] === 'fadein') this.audio.fadeIn(ch);
        else if (m[2] === 'volume') this.audio.setVolume(ch, this._intArg(args[0]));
        else this.audio.setDefault(ch);
        return hadRecentDialogue;
      }
    }
    if (cmd === 'sound.StopAndDefault') {
      this.audio.stopAndDefault();
      return hadRecentDialogue;
    }

    // ---- Timers (sub_0041bbc0) ----
    if (cmd === '%timer.start') {
      const n = this._intArg(args[0]);
      this._setStopwatch(n);
      this.timerRunning = true;
      this.timerBase = n;
      this.loopCut = null;
      return hadRecentDialogue;
    }
    if (cmd === '%timer.wait') {
      const n = this._intArg(args[0]);
      if (this.timerRunning) this.timerBase = n;
      if (this._albumGone) {
        // The port's own trim, not the original's: leaving the album, testalbum2 waits 1.5 s on a black
        // screen after the album has slid away before the title comes back. Here the title comes at once.
        this._albumGone = false;
        if (this.timerRunning && this._stopwatchTicks() < n) this._setStopwatch(n);
        return false;
      }
      await this._waitUntilTimer(n, token, hadRecentDialogue);
      return false;
    }
    if (cmd === '%timer.delta') {
      // waits N ticks past the previous target, which then moves up to it (sub_004569b0)
      if (this.timerRunning) {
        this.timerBase += this._intArg(args[0]);
        await this._waitUntilTimer(this.timerBase, token, hadRecentDialogue);
      }
      return false;
    }
    if (cmd === '%timer.loopcut.wait') {
      // does not wait: arms a cut that ends the loop started next when the stopwatch reaches N, and sets
      // the sprite loop count to 999 (sub_00456a90, 0x41bce5)
      this.loopCut = this._intArg(args[0]);
      this.stage.spriteLoopCount(999);
      return hadRecentDialogue;
    }
    if (cmd === '%timer.loopcut.wait.off') {
      this.loopCut = null;
      return hadRecentDialogue;
    }
    if (cmd === '%timer') {
      // N ticks from now, independent of the stopwatch (sub_00456cd0)
      const n = this._intArg(args[0]);
      if (this._startTrim()) {
        // The port's own trim, not the original's: the opening script holds 11 s for the maker logos,
        // which are gone after about 8 s, and then 1 s more on black before the movie. Here the hold ends
        // when the logos have faded to black, and the hold on black after them is left out.
        const logo = this.stage.logo;
        if (!logo.on && this._screenBlack()) return false;
        if (logo.on) {
          await this._hold(this.skipMode ? 20 : n * TICK_MS, token, false, () => !logo.on);
          return false;
        }
      }
      await this._hold(this.skipMode ? 20 : n * TICK_MS, token, false);
      return false;
    }

    // ---- %selSpeed: pan, shake and flip of the created pictures (sub_004258a0) ----
    if (cmd === '%selSpeed.Create' || cmd === '%selCreate') {
      if (args[0]) {
        await this.stage.selCreate(args[0]);
        this.cb.onUnlockCg(args[0]); // sub_00435060
      }
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.DeleteAll') {
      this.stage.selDeleteAll();
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Draw') {
      this.stage.selDraw(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Loop') {
      await this._stageWait(this.stage.selLoop(this._intArg(args[0])));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Timer') {
      this.stage.selTimer(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.Number') {
      this.stage.selScrollNumber(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.Timer' || cmd === '%selSpeed.ThreadScrollTimer') {
      this.stage.selScrollTimer(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.Set') {
      this.stage.selScrollSet(this._intArgs(args));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.SetE100mode') {
      this.stage.selScrollSetE100(this._intArgs(args));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll' || cmd === '%selSpeed.ThreadScrollON') {
      await this._stageWait(this.stage.selScrollStart(this._intArg(args[0]), cmd === '%selSpeed.Scroll'));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Number') {
      this.stage.selBureNumber(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Set') {
      this.stage.selBureSet(this._intArgs(args));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Mode') {
      this.stage.selBureMode(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Count') {
      this.stage.selBureCount(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Timer') {
      this.stage.selBureTimer(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure' || cmd === '%selSpeed.ThreadBureON' || cmd === '%selSpeed.BureThread') {
      await this._stageWait(this.stage.selBureStart(cmd === '%selSpeed.Bure'));
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.ThreadBureOFF') {
      this.stage.selBureOff();
      return hadRecentDialogue;
    }
    // %selSpeed.ThreadScrollSet, ThreadScrollOFF, ThreadBureSet, ThreadBureTimer and "selete" do nothing in
    // the original and fall through to the end.

    // ---- %sprite: layered cel animation (sub_00426400) ----
    if (cmd === '%sprite.new') {
      this.stage.spriteNew();
      this.vars.spriteLoadPAINTCount = 0;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.delete') {
      this.stage.spriteDelete();
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.DeleteDDB') {
      this.stage.spriteHide();
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.DISABLE' || cmd === '%sprite.ENABLE') {
      this.stage.spriteDisable(cmd === '%sprite.DISABLE');
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadCOPY' || cmd === '%sprite.loadCOPY2') {
      await this.stage.spriteLoad('COPY', args[0]);
      if (args[0]) this.cb.onUnlockCg(args[0]); // sub_00436390
      this.vars.spriteLoadPAINTCount = (this.vars.spriteLoadPAINTCount || 0) + 1;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadAND') {
      await this.stage.spriteLoad('AND', args[0]);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadPAINT' || cmd === '%sprite.loadPAINT2') {
      await this.stage.spriteLoad('PAINT', args[0]);
      if (args[0]) this.cb.onUnlockCg(args[0]);
      this.vars.spriteLoadPAINTCount = (this.vars.spriteLoadPAINTCount || 0) + 1;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadPaintAndMask' || cmd === '%sprite.loadPaintAndMask2') {
      await this.stage.spriteLoad('PAINT_MASK', args[0], args[1]);
      if (args[0]) this.cb.onUnlockCg(args[0]); // sub_004365d0
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.SetRenderStateModeBlendOneAll') {
      this.stage.spriteBlendOneAll();
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.Timer') {
      this.stage.spriteTimer(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.loopcount') {
      this.stage.spriteLoopCount(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    {
      const m = /^%sprite\.draw01\.setCell(x1894|[2345])?(Rec)?$/.exec(cmd);
      if (m) {
        const vals = this._intArgs(args);
        const mode = m[1] && m[1] !== 'x1894' ? Number(m[1]) : 1;
        if (m[2]) this.stage.spriteSetCell(mode, vals.slice(1), { rec: vals[0] });
        else this.stage.spriteSetCell(mode, vals, { x1894: m[1] === 'x1894' });
        return hadRecentDialogue;
      }
    }
    if (cmd === '%sprite.draw01.setCell6Rec') {
      const vals = this._intArgs(args);
      this.stage.spriteOrbit(vals[0], vals.slice(1));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCellON' || cmd === '%sprite.draw01.setCellOFF') {
      this.stage.spriteCellOn(this._intArg(args[0]), cmd.endsWith('ON'));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setStepDownON' || cmd === '%sprite.draw01.setStepDownOFF') {
      const vals = this._intArgs(args);
      this.stage.spriteStepDown(vals[0], cmd.endsWith('ON'), vals[1], vals[2]);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.copyPosition') {
      this.stage.spriteCopyPosition(this._intArg(args[0]), this._intArg(args[1]));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.loop' || cmd === '%sprite.draw01.ContinueLoop' || cmd === '%sprite.draw01.CoutinueLoop') {
      await this._stageWait(this.stage.spriteLoop({ reset: cmd === '%sprite.draw01.loop', blocking: true }));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.ThreadLoop') {
      this.stage.spriteLoop({ reset: true, blocking: false });
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.DrawNow') {
      this.stage.spriteDrawNow();
      return hadRecentDialogue;
    }

    // ---- %film: frame animations (sub_00424d10) ----
    if (cmd === '%film.new') {
      this.stage.filmNew(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%film.delete') {
      this.stage.filmDelete(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%film.load' || cmd === '%film.load2' || cmd === '%film.addload') {
      // load2's two extra numbers (decoder choice, texture edges) change nothing here (sub_00405b90)
      await this.stage.filmLoad(args[0], { add: cmd === '%film.addload' });
      if (args[0]) this.cb.onUnlockCg(args[0]); // 0x405c5d, 0x405d2b
      return hadRecentDialogue;
    }
    if (cmd === '%film.ON' || cmd === '%film.OFF') {
      this.stage.filmSetOff(cmd === '%film.OFF');
      return hadRecentDialogue;
    }
    if (cmd === '%film.Timer' || cmd === '%film.SpeedThreadTimer') {
      this.stage.setFilmTimer(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedDraw') {
      this.stage.filmDrawFrame(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlay' || cmd === '%film.SpeedThreadPictuer') {
      const n = this._intArg(args[0]);
      await this._stageWait(this.stage.filmStart({ budget: n >= 1 ? n : null, blocking: cmd === '%film.SpeedPlay' }));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlayEx') {
      const n = this._intArg(args[0]);
      await this._stageWait(this.stage.filmStart({ budget: n >= 0 ? n : null, blocking: true }));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlayLoop') {
      const n = this._intArg(args[0]);
      await this._stageWait(this.stage.filmStart({ budget: n >= 1 ? n : null, loopAll: true, forceOn: true, blocking: true }));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlayRepart') {
      // the first layer loops from frame `a` (counted from 1) through `b` more, for b * c steps (0x425267)
      const [a, b, c] = this._intArgs(args);
      await this._stageWait(this.stage.filmStart({ range: [a, b], budget: (b | 0) * (c | 0), blocking: true }));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadPicON') {
      this.stage.filmStart({});
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadPicOFF') {
      this.stage.filmStop();
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadPicRepartON' || cmd === '%film.SpeedThreadPicRepBureON') {
      // with a name the picture is loaded as the background first (0x42538f)
      if (cmd === '%film.SpeedThreadPicRepartON' && args[0]) await this.stage.bgOpen(args[0]);
      this.stage.filmStart({ loopAll: true, bure: cmd === '%film.SpeedThreadPicRepBureON' });
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadInterval') {
      const [a, b, c] = this._intArgs(args);
      this.stage.filmInterval(a, b, c);
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlExSet') {
      const [a, b, c, d] = this._intArgs(args);
      this.stage.filmPlExSet(a, b, c, d);
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlExDelete') {
      this.stage.filmPlExDelete();
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlExDisable') {
      this.stage.filmPlExDisable(this._intArgs(args));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadKomaCutter') {
      this.stage.filmKomaCutter(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadKomaCutWait') {
      await this._stageWait(this.stage.filmKomaCutWait());
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlaySetDrawAndDel') {
      this.stage.filmSetDrawAndDel(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    // %film.BGEnable, SpeedPlayDataMaking, SpeedPlayDataDelete, SpeedPlayBureRepart and CopyToSel have no
    // code behind them in the original.

    // ---- %select Choices ----
    if (cmd === '%select.clear') {
      this.pendingSelects = [];
      return hadRecentDialogue;
    }
    if (cmd === '%select.set') {
      const target = (args[0] || '').trim();
      const labelEn = (args[1] || args[0] || '').replace(/\u3000/g, ' ').trim();
      this.pendingSelects.push({ target, labelEn, labelJp: target });
      return hadRecentDialogue;
    }
    if (cmd === '%select.wait') {
      // The list stays in place until an item is picked, so that a save made with the window open holds it.
      let items = this.pendingSelects.slice(0, 12); // the window holds twelve items (0x413422)
      const all = items;
      if (isPatchLang(this.lang)) {
        const kept = items.filter((it) => !this._leadsToSeOnly(it.target));
        if (kept.length) items = kept;
      }
      if (items.length > 0) {
        // the port's flowchart knows a choice by its script and the wait's place in it
        const key = choiceKey(this.script?.stem, this.pc - 1);
        const chosenIdx = await new Promise((resolve) => {
          this._blocks(); this._choiceResolve = resolve;
          this.cb.onChoices(items, { cancel: false, key });
        });
        if (token !== this.runToken) return false;
        this.pendingSelects = [];
        const chosen = items[chosenIdx];
        this.vars['select.number'] = all.indexOf(chosen) + 1; // set before the jump (0x41a60d)
        if (chosen) {
          // what was picked stays with the story's variables, so that saves carry it
          this.vars[ROUTE + key] = all.indexOf(chosen);
          if (this.cb.onChosen) this.cb.onChosen(key, all.indexOf(chosen));
          const idx = this.resolveLabel(this.script, chosen.target);
          if (idx >= 0) this.pc = idx;
        }
      }
      return false;
    }

    // ---- %cmnd: the exploration command menu (script side sub_0041d6c0, wait sub_0041d320) ----
    if (cmd === '%cmnd.new' || cmd === '%cmnd.new2' || cmd === '%cmnd.clear') {
      // new and new2 also pick which of the talk / think buttons the menu shows
      if (cmd === '%cmnd.new') this.cmndMode = 1;
      else if (cmd === '%cmnd.new2') this.cmndMode = 2;
      this.pendingCmnd = this._emptyCmnd();
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.wait') {
      const cfg = this.pendingCmnd;
      if (!cfg.look.length && !cfg.talk.length && !cfg.move.length && !cfg.system.length) {
        // No script waits with nothing to offer. A save made before the lists were stored resumes here:
        // go on to the next line, which jumps back to where the room builds its lists.
        return false;
      }
      // every wait opens the menu afresh, all buttons dark, and blocks until a button is clicked
      const verb = await new Promise((resolve) => {
        this._blocks(); this._cmndResolve = resolve;
        this.cb.onCmndOpen({ think: this.cmndMode === 2 });
      });
      if (token !== this.runToken) return false;

      let entry = null;
      if (verb === 'system') {
        entry = cfg.system[0] || null;
      } else if (verb === 'reset') {
        // the RESET button calls a fixed label, and only when the room has a system entry (0x41d5a2)
        if (cfg.system.length > 0) entry = cfg.system[0];
      } else {
        const list = cfg[verb] || [];
        if (list.length === 1) {
          entry = list[0];
        } else if (list.length > 1) {
          // several targets: the choice window lists them over the menu; a right-click goes back
          const items = list.slice(0, 12).map((e, i) => ({ index: i + 1, labelEn: e.labelEn, labelJp: e.labelJp }));
          const chosenIdx = await new Promise((resolve) => {
            this._blocks(); this._choiceResolve = resolve;
            this.cb.onChoices(items, { cancel: true, cmnd: true });
          });
          if (token !== this.runToken) return false;
          if (chosenIdx >= 0) entry = list[chosenIdx] || null;
        }
      }

      // RESET calls a fixed label of the save screen's script (0x41d5a2)
      const target = verb === 'reset' ? 'システムリセット' : entry ? entry.target : '';
      const idx = entry ? this.resolveLabel(this.script, target) : -1;
      if (!entry || idx < 0) {
        // nothing to do, cancelled, or no such label: the wait line runs again (0x41bb43)
        this.pc -= 1;
        return false;
      }

      // the menu goes away before the jump and comes back at the next wait
      this.cb.onCmndClose();
      if (entry.isCall || verb === 'reset') this.callStack.push(this.pc);
      this.pc = idx;
      return false;
    }
    if (cmd.startsWith('%cmnd.')) {
      // Commands are matched by their beginning, so `%cmnd.move`, `%cmnd.move.2` and `%cmnd.look.call.1` each
      // add one target to their verb's list. Think targets go to the talk list.
      const m = /^%cmnd\.(look|talk|move|think|system\.call)/.exec(cmd);
      if (m && args[0]) {
        const verb = m[1] === 'think' ? 'talk' : m[1] === 'system.call' ? 'system' : m[1];
        const text = (args[1] || args[0] || '').replace(/\u3000/g, ' ').trim();
        this.pendingCmnd[verb].push({
          target: args[0],
          labelEn: text,
          labelJp: args[0],
          isCall: verb === 'system' || cmd.startsWith(`%cmnd.${m[1]}.call`),
        });
        return hadRecentDialogue;
      }
      if (cmd === '%cmnd.delete') return hadRecentDialogue; // not a command of the original
    }

    // ---- CG Album Unlock ----
    if (cmd === 'albumpanel.set' && args[0]) {
      this.cb.onUnlockCg(args[0]);
      return hadRecentDialogue;
    }

    // ---- The album screen (script testalbum2.txt; sub_00408900 and after) ----
    if (cmd.startsWith('albumpanel.')) {
      const album = this.stage.album;
      const sub = cmd.slice(11);
      if (!album) {
        // nothing to show the album with (the headless walker): the screen is left at once
        if (sub === 'select') { this.vars.number = 999; return false; }
        return hadRecentDialogue;
      }
      if (sub === 'setJump') {
        if (args[0]) album.setJump(args[0], this._intArg(args[1]));
      } else if (sub === 'SetOpenPage') {
        album.setOpenPage(this._intArg(args[0]));
      } else if (sub === 'setComment') {
        if (args[0]) album.setComment(args[0], args[1] || '');
      } else if (sub === 'setCommentClear') {
        album.setCommentClear();
      } else if (sub === 'open') {
        this._albumC1 = -1;
        this.vars.c1 = -1;
        await album.open();
      } else if (sub === 'close') {
        this._albumC1 = -1;
        this.vars.c1 = -1;
        const wasOpen = album.visible !== false;
        await album.close();
        // leaving the album (not its first close on the way in, with nothing open): see %timer.wait
        this._albumGone = wasOpen && /^testalbum2$/i.test(String(this.script?.stem || '').replace(/\.[^.]+$/, ''));
      } else if (sub === 'select') {
        this._blocks();
        const r = await this.stage.albumSelect();
        if (token !== this.runToken) return false;
        // the picture's number is 501 and up, 999 leaves; c1 is its place in the setJump list (0x41c8d3)
        if (r && r.c1 !== null && r.c1 !== undefined) this._albumC1 = r.c1;
        this.vars.number = r ? r.number : 999;
        this.vars.c1 = this._albumC1;
        return false;
      }
      return hadRecentDialogue;
    }

    // ---- The row of boxes of the title and settings screens (sub_004432b0) ----
    if (cmd === 'select02.locate') {
      if (this.stage.select02Locate) this.stage.select02Locate(this._numArg(args[0]), this._numArg(args[1]));
      return hadRecentDialogue;
    }
    if (cmd === 'select02.style') {
      if (this.stage.select02Style) this.stage.select02Style(this._intArg(args[0]), this._numArg(args[1]), this._numArg(args[2]));
      return hadRecentDialogue;
    }
    if (cmd === 'select02.message') {
      if (this.stage.select02Message) await this.stage.select02Message(args[0] || '');
      return hadRecentDialogue;
    }
    if (cmd === 'select02.Resolution') {
      // the port draws at one size and its settings row has no Resolution box: the list closes at once
      this.vars['select02.number'] = 999;
      return false;
    }
    if (cmd === 'select02.FaceScale') {
      await this._qualityList('faceScale', token);
      return false;
    }

    // ---- The save screen (script saveload.txt, joined on behind every script) ----
    if (cmd === 'saveload.GetFileHeaderToPanel') {
      if (this.stage.savePanelHeaders) this.stage.savePanelHeaders(this.cb.onSaveHeaders ? this.cb.onSaveHeaders() : {});
      return hadRecentDialogue;
    }
    if (cmd === 'savepanel.open') {
      if (this.stage.savePanelOpen) await this.stage.savePanelOpen(this._intArg(args[0]) === 1);
      return hadRecentDialogue;
    }
    if (cmd === 'savepanel.close') {
      if (this.stage.savePanelClose) this.stage.savePanelClose();
      return hadRecentDialogue;
    }
    if (cmd === 'savepanel.select') {
      this._blocks();
      const r = this.stage.savePanelSelect ? await this.stage.savePanelSelect() : null;
      if (token !== this.runToken) return false;
      // the button's number; SAVE, LOAD and DELETE also give the chosen slot from 1 and whether it is
      // empty, RETURN and a right click leave those two as they were (0x41c050)
      this.vars.number = r ? r.number : 999;
      if (r && r.slot != null) this.vars.savedatanum = r.slot;
      if (r && r.empty != null) this.vars.savedataEmpty = r.empty ? 1 : 0;
      return false;
    }
    if (cmd === 'saveload.save') {
      if (this.cb.onSaveSlot) this.cb.onSaveSlot(this._intArg(args[0]), this.exportSavePoint());
      return hadRecentDialogue;
    }
    if (cmd === 'saveload.delete') {
      if (this.cb.onDeleteSlot) this.cb.onDeleteSlot(this._intArg(args[0]));
      return hadRecentDialogue;
    }
    if (cmd === 'saveload.load') {
      const data = this.cb.onLoadSlot ? this.cb.onLoadSlot(this._intArg(args[0])) : null;
      if (data) await this.importState(data); // ends this run; the loaded game starts its own
      return false;
    }
    // text.open, print, text.wait and text.close are sent to the renderer, which has no code for them: no
    // message box is ever drawn and nothing waits (0x41c960, dispatcher 0x4213d0).
    if (cmd === 'print' || cmd.startsWith('text.') || cmd === 'dump') return hadRecentDialogue;

    // ---- Opening movie in start.txt ----
    if (cmd === 'CheckMovieSkip') {
      // 1 when the opening movie is to be left out; this port has no such setting
      this.vars.c1 = this.cb.onMovieCheck && this.cb.onMovieCheck('skip') ? 1 : 0;
      return hadRecentDialogue;
    }
    if (cmd === 'movieplay.CheckFile') {
      this.vars.c1 = !this.cb.onMovieCheck || this.cb.onMovieCheck('file') ? 1 : 0;
      return hadRecentDialogue;
    }
    if (cmd === 'movieplay.load') {
      await this.cb.onMovie();
      return false;
    }
    if (cmd === 'movieplay.wait' || cmd === 'movieplay.volume') return hadRecentDialogue;

    // A line that is no command but names a label calls it (0x41b937 -> sub_00418ca0).
    {
      const idx = this.resolveLabel(this.script, cmd);
      if (idx >= 0 && !args.length) {
        this.callStack.push(this.pc);
        this.pc = idx;
        return hadRecentDialogue;
      }
    }

    // Everything else has no effect here: commands the original ignores too (%ColorTrueRGB, %HoldScreen,
    // %riz*, bg.fadout, the film and selSpeed names listed above) and the title-only families (bg03.*, dd.*,
    // bg02.Set*, FSystem, framewait).
    if (this.cb.onUnhandledCmd) this.cb.onUnhandledCmd(cmd, ins);
    return hadRecentDialogue;
  }

  /**
   * What the original writes into a save file: the save point (script, line and place), the music's name
   * and the script's variables. No pictures and no position inside a scene: a load starts the scene's
   * part again from its `☆` line.
   */
  exportSavePoint() {
    const sp = this.savePoint;
    return {
      kind: 'savepoint',
      scriptStem: sp ? sp.stem : (this.script?.stem || 'ava011'),
      pc: sp ? sp.pc : 0,
      place: sp ? sp.place : this.placeIndex,
      music: this.musicName,
      vars: { ...this.vars },
      arrays: structuredClone(this.arrays),
      location: this.location,
      sceneTitle: this.sceneTitle,
    };
  }

  /**
   * `saveload.load` (0x430a20 and after): the variables come back, the call stack and the choice lists are
   * emptied, the music starts again and the script goes on from the save point. The pictures are whatever
   * the save screen's script left, which is a cleared stage.
   */
  async _importSavePoint(d) {
    this.stop();
    const token = this.runToken;
    if (!this.saveloadScript) this.saveloadScript = await this.fetchScript('saveload');
    const sc = await this.fetchScript(d.scriptStem);
    if (token !== this.runToken) return;
    this.script = sc;
    this.pc = Math.max(0, d.pc | 0);
    this.callStack = [];
    this.vars = { ...(d.vars || {}) };
    this.arrays = structuredClone(d.arrays || {});
    this.location = d.location || '';
    this.sceneTitle = d.sceneTitle || '';
    this.currentDialogue = null;
    this.cb.onClearDialogue();
    this.pendingSelects = [];
    this.pendingCmnd = this._emptyCmnd();
    const stem = String(sc.stem || d.scriptStem || '').toLowerCase();
    this.cmndMode = ['game01', 'game02', 'game04'].includes(stem) ? 1 : 2;
    this.placeIndex = Number.isInteger(d.place) && d.place >= 0 ? d.place : 0;
    this.savePoint = { stem: sc.stem, pc: this.pc, place: this.placeIndex };
    this.musicName = d.music || '';
    if (this.musicName) {
      this.audio.play('music', this.musicName, true);
    } else {
      const midi = { game01: 5, game02: 5, game04: 5, game07: 6, game19b: 6, game19c: 6 }[stem];
      if (midi) this.audio.playMidi(midi, true);
    }
    this.cb.onLocation(this.location, this.sceneTitle);
    if (this.cb.onScript) this.cb.onScript(stem);
    this.running = true;
    this._loop(token);
  }

  /**
   * For a quick save made before saves kept the voice: the scene's voice recording and where in it the save
   * was, read from the script. A timed scene starts its recording on the line before its `%timer.start`.
   */
  _sceneVoiceAt(sc, pc, ticks) {
    const ins = sc?.instructions || [];
    for (let i = Math.min(pc, ins.length) - 1; i >= 1; i--) {
      const x = ins[i];
      if (x.op !== 'cmd') continue;
      if (x.cmd === '%sound.stop' || x.cmd === 'voice.stop' || x.cmd === 'voice.wait') return null;
      if (x.cmd !== '%timer.start') continue;
      const p = ins[i - 1];
      if (p.op !== 'cmd' || (p.cmd !== '%sound.play' && p.cmd !== 'voice.play') || !p.args?.[0]) return null;
      const at = (ticks - this._intArg(x.args?.[0])) / (1000 / TICK_MS);
      return at >= 0 ? { track: String(p.args[0]).trim().toLowerCase(), at } : null;
    }
    return null;
  }

  exportState() {
    const at = this._gamePosition();
    return {
      scriptStem: this.script?.stem || 'ava011',
      pc: at.pc,
      callStack: at.callStack,
      vars: { ...this.vars },
      arrays: structuredClone(this.arrays),
      location: this.location,
      sceneTitle: this.sceneTitle,
      currentDialogue: this.currentDialogue ? { ...this.currentDialogue } : null,
      // what a %select.wait / %cmnd.wait in progress is showing
      pendingSelects: this.pendingSelects.map((x) => ({ ...x })),
      pendingCmnd: structuredClone(this.pendingCmnd),
      cmndMode: this.cmndMode,
      savePoint: this.savePoint ? { ...this.savePoint } : null,
      placeIndex: this.placeIndex,
      musicName: this.musicName,
      // the save menu pauses the clock; time spent with it open is not scene time
      timer: {
        elapsedMs: Math.max(0, this._stopwatchTicks() * TICK_MS),
        running: this.timerRunning,
        base: this.timerBase,
        loopCut: this.loopCut,
      },
      stage: this.stage.exportState(),
      audio: this.audio.exportState(),
    };
  }

  async importState(saveData) {
    if (saveData && saveData.kind === 'savepoint') return this._importSavePoint(saveData);
    this.stop();
    const token = this.runToken;
    if (!this.saveloadScript) {
      this.saveloadScript = await this.fetchScript('saveload');
    }
    const sc = await this.fetchScript(saveData.scriptStem);
    if (token !== this.runToken) return;

    this.script = sc;
    this.pc = saveData.pc || 0;
    this.callStack = Array.isArray(saveData.callStack) ? [...saveData.callStack] : [];
    this.vars = { ...(saveData.vars || {}) };
    this.arrays = structuredClone(saveData.arrays || {});
    this.location = saveData.location || '';
    this.sceneTitle = saveData.sceneTitle || '';
    this.currentDialogue = saveData.currentDialogue || null;
    this.pendingSelects = Array.isArray(saveData.pendingSelects) ? saveData.pendingSelects.map((x) => ({ ...x })) : [];
    this.pendingCmnd = this._importCmnd(saveData.pendingCmnd);
    this.cmndMode = saveData.cmndMode === 2 ? 2 : 1;
    this.placeIndex = Number.isInteger(saveData.placeIndex) ? saveData.placeIndex : Math.max(0, SAVE_PLACES.findIndex((r) => r[0] === this.location));
    this.savePoint = saveData.savePoint ? { ...saveData.savePoint } : null;
    this.musicName = saveData.musicName || '';
    if (saveData.cmndMode === undefined && sc) {
      // an older save does not say which of talk / think the menu shows: the last %cmnd.new before it does
      for (let i = Math.min(this.pc, sc.instructions.length - 1); i >= 0; i--) {
        const c = sc.instructions[i].cmd;
        if (c === '%cmnd.new' || c === '%cmnd.new2') { this.cmndMode = c === '%cmnd.new2' ? 2 : 1; break; }
      }
    }
    // Older saves have no timer block: start the clock fresh, as a new scene would.
    const tm = saveData.timer || {};
    this.timerStartMs = this.clock.now() - (Number(tm.elapsedMs) || 0);
    this.timerRunning = tm.running !== undefined ? !!tm.running : true;
    this.timerBase = Number(tm.base) || 0;
    // the stage asks about the loop's cut as it steps: not while its pictures are coming in
    this.loopCut = null;

    const savedTicks = (Number(tm.elapsedMs) || 0) / TICK_MS;
    await this.stage.importState(saveData.stage);
    if (token !== this.runToken) return;
    const voiceReady = this.audio.importState(saveData.audio, saveData.scriptStem, this._sceneVoiceAt(sc, this.pc, savedTicks));
    this.cb.onLocation(this.location, this.sceneTitle);
    if (this.cb.onScript) this.cb.onScript(String(sc.stem || '').toLowerCase());
    if (this.currentDialogue) this.cb.onDialogue(this.currentDialogue);
    else this.cb.onClearDialogue();
    // the scene's voice recording plays on from where it was; the clock waits for it, so the lines that
    // follow come with their voice
    const moved = await voiceReady;
    if (token !== this.runToken) return;
    // the time the pictures and the voice took to come is not the scene's: the stopwatch goes on from where
    // the save left it, or from where the voice now is
    if (moved !== null && this.timerRunning) this._setStopwatch(savedTicks + moved * (1000 / TICK_MS));
    else this._setStopwatch(savedTicks);
    this.loopCut = Number.isFinite(tm.loopCut) ? tm.loopCut : null;

    this.running = true;
    this._loop(token);
  }
}
