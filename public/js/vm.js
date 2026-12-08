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

// Safe recursive-descent expression evaluator supporting Japanese identifiers and arrays
function evalExpr(exprStr, vars, arrays) {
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

const TICK_MS = 10;          // one script timer tick
const TIMER_PERIOD_MS = 14;  // period of the engine's multimedia timer (timeSetEvent at 0x456837)

export class ScriptVM {
  constructor({ stage, audio, callbacks, clock = null, loadScript = null }) {
    this.stage = stage;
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
    this.timingMode = 'sync'; // 'sync' | 'click'
    this.autoMode = false;
    this.skipMode = false;
    this.paused = false;
    this._pauseStartedMs = 0;
    // Stopwatch of the original (0x5c2038): 10 ms ticks, counts only after %timer.start, and nothing but
    // %timer.start moves it.
    this.timerStartMs = this.clock.now();
    this.timerRunning = false;
    this.timerBase = 0;   // target of the last .start / .wait / .delta, in ticks (0x5c2044)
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

  async fetchScript(name) {
    const stem = String(name || '').replace(/\.[^.]+$/, '').toLowerCase();
    if (this.scriptCache.has(stem)) return this.scriptCache.get(stem);
    let data;
    if (this.loadScript) {
      data = await this.loadScript(stem);
      if (!data) throw new Error(`Failed to load script: ${stem}`);
    } else {
      const res = await fetch(`/api/script/${encodeURIComponent(stem)}`);
      if (!res.ok) throw new Error(`Failed to fetch script: ${stem}`);
      data = await res.json();
    }
    this.scriptCache.set(stem, data);
    return data;
  }

  resolveLabel(script, target) {
    const t = String(target || '').trim();
    if (t in script.labels) return script.labels[t];
    const norm = normalizeLabel(t);
    if (norm in script.normalizedLabels) return script.normalizedLabels[norm];
    const noWay = normalizeLabel(t.replace(/・(?:往路|復路)$/, ''));
    if (noWay in script.normalizedLabels) return script.normalizedLabels[noWay];
    return -1;
  }

  stop() {
    this.runToken++;
    this.running = false;
    this.paused = false;
    this.autoMode = false;
    this.skipMode = false;
    this.onKeyJumpTarget = null;
    this._clearWaiters();
    this.stage.releaseWaits();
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

  async startScript(scriptName, startLabel = '', resetVars = false) {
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
    this.currentDialogue = null;
    this.cb.onClearDialogue();
    this.stage.enterGameMode();
    this.stage.clearAllGameplayLayers();
    this.audio.stop('voice');
    this.audio.stop('se1');
    this.audio.stop('se2');
    // The original reaches a scene from its title script, which has already started the stopwatch.
    this._setStopwatch(0);
    this.timerRunning = true;
    this.timerBase = 0;
    this.loopCut = null;

    if (!this.saveloadScript) {
      this.saveloadScript = await this.fetchScript('saveload');
    }
    const sc = await this.fetchScript(scriptName);
    if (token !== this.runToken) return;

    this.script = sc;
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

  _waitClick(token) {
    this._blocks();
    if (this.skipMode) return this._sleep(45, token);
    this.cb.onWaiting(true);
    return new Promise((resolve) => {
      let autoTimer = null;
      const done = (reason) => {
        if (autoTimer) this.clock.clearTimeout(autoTimer);
        this.cb.onWaiting(false);
        resolve(reason);
      };
      this._advanceResolve = done;
      if (this.autoMode) {
        autoTimer = this.clock.setTimeout(() => {
          if (this._advanceResolve === done) {
            this._advanceResolve = null;
            done('auto');
          }
        }, 2400);
      }
    });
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

  /** Holds the script for `ms` of unpaused time. */
  _hold(ms, token, clickEnds = false) {
    if (ms <= 0) return Promise.resolve('time');
    let last = this.clock.now();
    let left = ms;
    return this._waitFor(() => {
      const now = this.clock.now();
      if (!this.paused) left -= now - last;
      last = now;
      return left <= 0;
    }, token, clickEnds);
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

  /** Blocks until the stopwatch reaches `targetTicks` (%timer.wait / %timer.delta). */
  async _waitUntilTimer(targetTicks, token, hadRecentDialogue) {
    if (!this.timerRunning) return; // no %timer.start yet: the original returns at once (0x456935)
    if (this.skipMode) {
      await this._sleep(35, token);
      if (token === this.runToken && this._stopwatchTicks() < targetTicks) this._setStopwatch(targetTicks);
      return;
    }

    // The port's optional click-to-advance mode: pause after a dialogue line until the user clicks.
    if (this.timingMode === 'click' && hadRecentDialogue) {
      await this._waitClick(token);
      if (token === this.runToken && this._stopwatchTicks() < targetTicks) this._setStopwatch(targetTicks);
      return;
    }

    await this._waitFor(() => this._stopwatchTicks() >= targetTicks, token, false);
  }

  async _loop(token) {
    let hadRecentDialogue = false;
    let opsSinceYield = 0;

    while (this.running && token === this.runToken && this.script) {
      if (this.pc < 0 || this.pc >= this.script.instructions.length) {
        // End of script reached cleanly -> return to Title
        this.running = false;
        this.cb.onTitle();
        return;
      }

      const ins = this.script.instructions[this.pc];
      this.pc++;

      opsSinceYield++;
      if (opsSinceYield >= 80) {
        opsSinceYield = 0;
        await (this.clock.yield ? this.clock.yield() : new Promise((r) => setTimeout(r, 0)));
        if (token !== this.runToken) return;
      }

      try {
        if (ins.op === 'savepoint') {
          this.location = ins.location;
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

          if (this.timingMode === 'click') {
            // The port's optional click-to-advance mode.
            const nextIns = this.script.instructions[this.pc];
            const nextIsTimerWait =
              nextIns?.op === 'cmd' && (nextIns.cmd === '%timer.wait' || nextIns.cmd === '%timer.delta' || nextIns.cmd === '%timer');
            if (ins.flag === 0 && !nextIsTimerWait) {
              await this._waitClick(token);
              hadRecentDialogue = false;
            }
          } else {
            // A line holds the script for N x 10 timer periods, N being the number after the closing quote
            // (100 periods when there is none), then the script goes on by itself; a mouse click ends the
            // hold early (0x4273b6, sub_00456c40).
            const periods = ins.flag > 0 ? ins.flag * 10 : 100;
            await this._hold(this.skipMode ? 20 : periods * TIMER_PERIOD_MS, token, true);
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
          // Intercept saveload system calls cleanly via our native UI modal!
          const norm = normalizeLabel(ins.target);
          if (norm === 'システム' || norm === normalizeLabel('システムオープニング') || norm === 'SaveLoadMain') {
            await this.cb.onSaveModal();
            continue;
          }
          if (norm === 'システムリセット') {
            if ((await this._systemReset(token)) !== 'resume') return;
            continue;
          }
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
          const targetStem = ins.target.replace(/\.[^.]+$/, '').toLowerCase();
          if (targetStem === 'starmenu' || targetStem === 'start') {
            this.running = false;
            this.cb.onTitle();
            return;
          }
          if (targetStem === 'testalbum2') {
            this.running = false;
            this.cb.onOpenAlbum();
            return;
          }
          if (targetStem === 'system01') {
            this.running = false;
            this.cb.onOpenSettings();
            return;
          }
          const nextSc = await this.fetchScript(targetStem);
          if (token !== this.runToken) return;
          this.script = nextSc;
          this.pc = 0;
          this.callStack = [];
          this.onKeyJumpTarget = null;
          hadRecentDialogue = false;
          continue;
        }

        if (ins.op === 'end') {
          this.running = false;
          this.cb.onTitle();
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

        if (ins.op === 'select' || ins.op === 'selectCancel' || ins.op === 'select02' || ins.op === 'select02can') {
          // the list ends at the first empty label, and at twelve (sub_00413360)
          const blank = ins.options.findIndex((label) => !String(label ?? '').length);
          const options = (blank > 0 ? ins.options.slice(0, blank) : ins.options).slice(0, 12);
          const items = options.map((label, i) => ({ index: i + 1, labelEn: label, labelJp: label }));
          const cancel = ins.op === 'selectCancel' || ins.op === 'select02can';
          const chosenIdx = await new Promise((resolve) => {
            this._blocks(); this._choiceResolve = resolve;
            this.cb.onChoices(items, { cancel });
          });
          if (token !== this.runToken) return;
          // a right-click cancel gives 999 (sub_00411f40)
          const number = chosenIdx < 0 ? 999 : chosenIdx + 1;
          this.vars['select.number'] = number;
          this.vars['select02.number'] = number;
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

    // ---- Pictures: background layer, ten bg02 layers, event inset, band cover ----
    // A picture command returns once the picture is loaded and its fade has started; nothing waits for a
    // fade to end, and nothing here touches the dialogue line (sub_0041a770, sub_00419a10).
    if (cmd === '%s' || cmd === 'bg.open' || cmd === 'bg.load') {
      if (args[0] && (await this.stage.bgOpen(args[0]))) this.cb.onUnlockCg(args[0].toLowerCase());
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
      if (args[0]) await this.stage.bg02Open(args[0]);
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
        this.cb.onUnlockCg(args[0].toLowerCase());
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
      if (args[0]) this.audio.play('music', args[0], this._intArg(args[1]) !== 0);
      return hadRecentDialogue;
    }
    if (cmd === 'music.continue') {
      if (args[0]) this.audio.continueMusic(args[0], this._intArg(args[1]) !== 0);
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
      await this._hold(this.skipMode ? 20 : n * TICK_MS, token, false);
      return false;
    }

    // ---- %selSpeed: pan, shake and flip of the created pictures (sub_004258a0) ----
    if (cmd === '%selSpeed.Create' || cmd === '%selCreate') {
      if (args[0]) await this.stage.selCreate(args[0]);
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
      this.vars.spriteLoadPAINTCount = (this.vars.spriteLoadPAINTCount || 0) + 1;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadAND') {
      await this.stage.spriteLoad('AND', args[0]);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadPAINT' || cmd === '%sprite.loadPAINT2') {
      await this.stage.spriteLoad('PAINT', args[0]);
      this.vars.spriteLoadPAINTCount = (this.vars.spriteLoadPAINTCount || 0) + 1;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadPaintAndMask' || cmd === '%sprite.loadPaintAndMask2') {
      await this.stage.spriteLoad('PAINT_MASK', args[0], args[1]);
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
      const items = this.pendingSelects.slice(0, 12); // the window holds twelve items (0x413422)
      if (items.length > 0) {
        const chosenIdx = await new Promise((resolve) => {
          this._blocks(); this._choiceResolve = resolve;
          this.cb.onChoices(items, { cancel: false });
        });
        if (token !== this.runToken) return false;
        this.pendingSelects = [];
        this.vars['select.number'] = chosenIdx + 1; // set before the jump (0x41a60d)
        const chosen = items[chosenIdx];
        if (chosen) {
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

      // a jump needs its label; the system entry and RESET do not go through the script here
      const jumps = !!entry && verb !== 'system' && verb !== 'reset';
      const idx = jumps ? this.resolveLabel(this.script, entry.target) : -1;
      if (!entry || (jumps && idx < 0)) {
        // nothing to do, cancelled, or no such label: the wait line runs again (0x41bb43)
        this.pc -= 1;
        return false;
      }

      // the menu goes away before the jump and comes back at the next wait
      this.cb.onCmndClose();
      if (verb === 'reset') {
        await this._systemReset(token);
        return false;
      }
      if (verb === 'system') {
        // The system entry calls the save / load screen, which here is the port's own dialog; the script
        // then goes on with the line after the wait, as it does after the original's `return`.
        await this.cb.onSaveModal();
        return false;
      }
      if (entry.isCall) this.callStack.push(this.pc);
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
      this.cb.onUnlockCg(args[0].toLowerCase());
      return hadRecentDialogue;
    }

    // ---- Opening Movie inside start.txt ----
    if (cmd === 'movieplay.load') {
      await this.cb.onMovie();
      return false;
    }

    // Everything else has no effect here: commands the original ignores too (%ColorTrueRGB, %HoldScreen,
    // %riz*, bg.fadout, the film and selSpeed names listed above) and the title-only families (bg03.*, dd.*,
    // bg02.Set*, FSystem, framewait).
    if (this.cb.onUnhandledCmd) this.cb.onUnhandledCmd(cmd, ins);
    return hadRecentDialogue;
  }

  /**
   * The RESET button of the command menu: the label `システムリセット` of saveload.txt. Asks to exit, return to
   * the title or resume; exit and return both clear the scene and end at the title here.
   * Returns 'resume', 'title' or 'stopped'.
   */
  async _systemReset(token) {
    const items = ['Exit Game', 'Return to Title', 'Resume Game'].map((label, i) => ({ index: i + 1, labelEn: label, labelJp: label }));
    const chosenIdx = await new Promise((resolve) => {
      this._blocks(); this._choiceResolve = resolve;
      this.cb.onChoices(items, { cancel: true });
    });
    if (token !== this.runToken) return 'stopped';
    const number = chosenIdx < 0 ? 999 : chosenIdx + 1;
    this.vars['select.number'] = number;
    this.vars['select02.number'] = number;
    if (number !== 1 && number !== 2) return 'resume';

    // #ClearSystemReset
    const lines = [
      ['%eventclose'], ['%facecloseAll'], ['bg02.fadein', 'black'], ['music.fadeout'], ['se1.fadeout'], ['voice.stop'],
      ['%timer.start'], ['%timer.wait', '200'],
      ['%film.SpeedPlayDataDelete'], ['%film.delete'], ['%sprite.DeleteDDB'], ['%sprite.delete'], ['%selSpeed.DeleteAll'],
      ['%s.clear'], ['bg02.close'],
    ];
    for (const [cmd, ...args] of lines) {
      await this._execCmd({ op: 'cmd', cmd, args, argStr: args.join(','), lineNo: 0 }, token, false);
      if (token !== this.runToken) return 'stopped';
    }
    this.running = false;
    this.cb.onTitle();
    return 'title';
  }

  exportState() {
    return {
      scriptStem: this.script?.stem || 'ava011',
      pc: Math.max(0, this.pc - 1),
      callStack: [...this.callStack],
      vars: { ...this.vars },
      arrays: structuredClone(this.arrays),
      location: this.location,
      sceneTitle: this.sceneTitle,
      currentDialogue: this.currentDialogue ? { ...this.currentDialogue } : null,
      // what a %select.wait / %cmnd.wait in progress is showing
      pendingSelects: this.pendingSelects.map((x) => ({ ...x })),
      pendingCmnd: structuredClone(this.pendingCmnd),
      cmndMode: this.cmndMode,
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
    this.loopCut = Number.isFinite(tm.loopCut) ? tm.loopCut : null;

    this.stage.enterGameMode(); // a save can be loaded straight from the title screen
    await this.stage.importState(saveData.stage);
    this.audio.importState(saveData.audio, saveData.scriptStem);
    this.cb.onLocation(this.location, this.sceneTitle);
    if (this.currentDialogue) this.cb.onDialogue(this.currentDialogue);
    else this.cb.onClearDialogue();

    this.running = true;
    this._loop(token);
  }
}
