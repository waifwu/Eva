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

export class ScriptVM {
  constructor({ stage, audio, callbacks }) {
    this.stage = stage;
    this.audio = audio;
    this.cb = callbacks; // onDialogue, onClearDialogue, onLocation, onChoices, onCmnd, onUnlockCg, onTitle, onMovie, onSaveModal, onWaiting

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
    this.timerStartMs = performance.now();
    this.timerVoiceSynced = false;
    this.timerDelta = 0;
    this.onKeyJumpTarget = null;

    // Interactive wait resolvers
    this._advanceResolve = null;
    this._choiceResolve = null;
    this._cmndResolve = null;

    // Pending command / choice accumulators
    this.pendingSelects = [];
    this.pendingCmnd = this._emptyCmnd();
    this.spriteLoopCount = 1;
    this.selSpeedCurScroll = 0;
    this.selSpeedCurBure = 0;
    this.filmPlayEx = null;
  }

  _emptyCmnd() {
    return {
      look: null, lookList: [],
      talk: null, talkList: [],
      think: null,
      move: null, moveList: [],
      system: null,
    };
  }

  async fetchScript(name) {
    const stem = String(name || '').replace(/\.[^.]+$/, '').toLowerCase();
    if (this.scriptCache.has(stem)) return this.scriptCache.get(stem);
    const res = await fetch(`/api/script/${encodeURIComponent(stem)}`);
    if (!res.ok) throw new Error(`Failed to fetch script: ${stem}`);
    const data = await res.json();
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
    this.stage.skipActiveBlockingAnimations();
    this.cb.onWaiting(false);
    this.cb.onHideOverlays();
  }

  setPaused(isPaused) {
    if (this.paused === isPaused) return;
    this.paused = isPaused;
    this.audio.setPaused(isPaused);
    if (isPaused) {
      this._pauseStartedMs = performance.now();
    } else if (this._pauseStartedMs > 0) {
      // Shift timer start forward by paused duration so voice-sync stays exact
      this.timerStartMs += performance.now() - this._pauseStartedMs;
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
    this.currentDialogue = null;
    this.cb.onClearDialogue();
    this.stage.enterGameMode();
    this.stage.clearAllGameplayLayers();
    this.audio.stopVoice();
    this.audio.stopSe();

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
   * User pressed click / Space / Enter to advance or skip wait.
   */
  userAdvance() {
    if (!this.running) return;
    if (this.onKeyJumpTarget && this.script) {
      const idx = this.resolveLabel(this.script, this.onKeyJumpTarget);
      this.onKeyJumpTarget = null;
      if (idx >= 0) {
        this.pc = idx;
        this.stage.skipActiveBlockingAnimations();
        if (this._advanceResolve) {
          const r = this._advanceResolve;
          this._advanceResolve = null;
          r('jump');
        }
        return;
      }
    }
    this.stage.skipActiveBlockingAnimations();
    if (this._advanceResolve) {
      const r = this._advanceResolve;
      this._advanceResolve = null;
      this.cb.onWaiting(false);
      r('click');
    }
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
    if (this.skipMode) return this._sleep(45, token);
    this.cb.onWaiting(true);
    return new Promise((resolve) => {
      let autoTimer = null;
      const done = (reason) => {
        if (autoTimer) clearTimeout(autoTimer);
        this.cb.onWaiting(false);
        resolve(reason);
      };
      this._advanceResolve = done;
      if (this.autoMode) {
        autoTimer = setTimeout(() => {
          if (this._advanceResolve === done) {
            this._advanceResolve = null;
            done('auto');
          }
        }, 2400);
      }
    });
  }

  _waitVoiceEnd(token) {
    if (!this.audio.isVoiceActive()) return Promise.resolve('time');
    return new Promise((resolve) => {
      let iv = null;
      const finish = (reason) => {
        if (iv === null) return;
        clearInterval(iv);
        iv = null;
        if (this._advanceResolve === skipFn) this._advanceResolve = null;
        resolve(reason);
      };
      const skipFn = (reason) => finish(reason);
      this._advanceResolve = skipFn;
      iv = setInterval(() => {
        if (token !== this.runToken) return finish('abort');
        if (this.paused) return;
        if (!this.audio.isVoiceActive()) finish('time');
      }, 30);
    });
  }

  _sleep(ms, token) {
    if (ms <= 0) return Promise.resolve('time');
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        if (this._advanceResolve === skipFn) this._advanceResolve = null;
        this.cb.onWaiting(false);
        resolve('time');
      }, ms);
      const skipFn = (reason) => {
        clearTimeout(t);
        this.cb.onWaiting(false);
        resolve(reason);
      };
      this._advanceResolve = skipFn;
    });
  }

  async _waitUntilTimer(targetTicks, token, hadRecentDialogue) {
    const targetMs = Math.max(0, (targetTicks + this.timerDelta) * 10);
    if (this.skipMode) {
      await this._sleep(35, token);
      this.timerStartMs = performance.now() - targetMs;
      return;
    }

    // In click-to-advance mode, pause after a dialogue line until user clicks (unless Auto is on)
    if (this.timingMode === 'click' && hadRecentDialogue) {
      await this._waitClick(token);
      if (token !== this.runToken) return;
      this.timerStartMs = performance.now() - targetMs;
      return;
    }

    // In authentic Anime Voice-Sync mode, sync to voice track when playing, else stopwatch
    this.cb.onWaiting(hadRecentDialogue);
    const result = await new Promise((resolve) => {
      let done = false;
      let iv = null;
      const finish = (reason) => {
        if (done) return;
        done = true;
        if (iv !== null) {
          clearInterval(iv);
          iv = null;
        }
        if (this._advanceResolve === skipFn) this._advanceResolve = null;
        this.cb.onWaiting(false);
        resolve(reason);
      };
      const skipFn = (reason) => finish(reason);
      this._advanceResolve = skipFn;

      const check = () => {
        if (token !== this.runToken) return finish('abort');
        if (this.paused) return;
        let elapsed = performance.now() - this.timerStartMs;
        if (this.timerVoiceSynced) {
          const vt = this.audio.getVoiceTimeMs();
          if (vt !== null) elapsed = vt;
        }
        if (elapsed >= targetMs) {
          finish('time');
        }
      };
      check();
      if (!done) {
        iv = setInterval(check, 25);
      }
    });

    if (result === 'click') {
      // Shift stopwatch forward so subsequent lines in the same scene don't stall
      this.timerStartMs = performance.now() - targetMs;
      this.timerVoiceSynced = false;
    }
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
        await new Promise((r) => setTimeout(r, 0));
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

          // If unvoiced (no trailing `1`) AND next instruction is NOT a %timer.wait, wait for click!
          const nextIns = this.script.instructions[this.pc];
          const nextIsTimerWait =
            nextIns?.op === 'cmd' &&
            (nextIns.cmd === '%timer.wait' || nextIns.cmd === '%timer.loopcut.wait' || nextIns.cmd === '%timer');
          if (ins.flag === 0 && !nextIsTimerWait) {
            await this._waitClick(token);
            hadRecentDialogue = false;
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
            this.cb.onTitle();
            return;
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
          const items = ins.options.map((label, i) => ({ index: i + 1, labelEn: label, labelJp: label }));
          const chosenIdx = await new Promise((resolve) => {
            this._choiceResolve = resolve;
            this.cb.onChoices(items);
          });
          if (token !== this.runToken) return;
          this.vars['select.number'] = chosenIdx + 1;
          this.vars['select02.number'] = chosenIdx + 1;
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

  async _execCmd(ins, token, hadRecentDialogue) {
    const { cmd, args, argStr } = ins;

    // ---- Background & Fades ----
    if (cmd === '%s') {
      const name = args[0];
      if (name) {
        this.stage.setFade(0, false, 150);
        await this.stage.setBackground(name, 0);
        this.cb.onUnlockCg(name.toLowerCase());
      }
      return hadRecentDialogue;
    }
    if (cmd === '%s.clear') {
      this.stage.clearBackground();
      return hadRecentDialogue;
    }
    if (cmd === '%event') {
      const name = args[0];
      if (name) {
        this.stage.setFade(0, false, 150);
        await this.stage.setEvent(name);
        this.cb.onUnlockCg(name.toLowerCase());
      }
      return hadRecentDialogue;
    }
    if (cmd === '%eventclose') {
      this.stage.clearEvent();
      return hadRecentDialogue;
    }
    if (cmd === 'bg.open' || cmd === 'bg.load') {
      if (args[0]) {
        this.stage.setFade(0, false, 200);
        await this.stage.setBackground(args[0], 0);
      }
      return hadRecentDialogue;
    }
    if (cmd === 'bg.overlap' || cmd === 'bg.overlapTimeStep') {
      if (args[0]) {
        this.stage.setFade(0, false, 200);
        await this.stage.setBackground(args[0], 550);
      }
      return hadRecentDialogue;
    }
    if (cmd === 'bg.fadeout' || cmd === 'bg.fadout' || cmd === 'bg02.fadeout') {
      this.stage.setFade(1, false, 400);
      if (!this.skipMode) await this._sleep(350, token);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.fadein' || cmd === 'bg02.open') {
      const a0 = (args[0] || '').toLowerCase();
      if (a0 === 'black') this.stage.setFade(1, false, 350);
      else if (a0 === 'white') this.stage.setFade(1, true, 350);
      return hadRecentDialogue;
    }
    if (cmd === 'bg02.black' || cmd === '%black') {
      this.stage.setFade(1, false, 450);
      this.cb.onClearDialogue();
      if (!this.skipMode) await this._sleep(350, token);
      return false;
    }
    if (cmd === '%qblack') {
      this.stage.setFade(1, false, 60);
      return hadRecentDialogue;
    }
    if (cmd === '%qwhite' || cmd === 'bg02.white') {
      this.stage.setFade(1, true, 60);
      return hadRecentDialogue;
    }
    if (cmd === 'bg.close' || cmd === 'bg02.close' || cmd === 'bg03.close') {
      this.stage.setFade(0, false, 250);
      return hadRecentDialogue;
    }

    // ---- Faces / Portraits ----
    if (cmd === '%faceFormation') {
      this.stage.setFaceFormation(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === '%face' || cmd === '%face2') {
      const slot = Number(args[0]);
      const speaker = args[1] || '';
      const portrait = args[2] || '';
      if (slot <= 3 && portrait) {
        await this.stage.showFace(slot, speaker, portrait, cmd === '%face2');
      }
      return hadRecentDialogue;
    }
    if (cmd === '%faceX') {
      const slot = Number(args[0]);
      const portrait = args[1] || '';
      if (slot <= 3 && portrait) {
        await this.stage.changeFaceExpression(slot, portrait);
      }
      return hadRecentDialogue;
    }
    if (cmd === '%faceclose') {
      const slot = Number(args[0]);
      if (slot <= 3) this.stage.closeFace(slot);
      if (slot === 4 || Object.values(this.stage.faces).every((f) => !f)) {
        // Keep subtitle visible during short beats, cleared on next scene/black
      }
      return hadRecentDialogue;
    }
    if (cmd === '%facecloseAll') {
      this.stage.closeAllFaces();
      return hadRecentDialogue;
    }

    // ---- Audio (BGM, Voice, SE) ----
    if (cmd === '%midi.play' || cmd === '%midi.playrepeat') {
      this.audio.playMidi(args[0], true);
      return hadRecentDialogue;
    }
    if (cmd === '%midi.stop' || cmd === 'music.stop') {
      this.audio.stopBgm();
      return hadRecentDialogue;
    }
    if (cmd === 'music.fadeout') {
      this.audio.fadeOutBgm(900);
      return hadRecentDialogue;
    }
    if (cmd === 'music.volume') {
      this.audio.setBgmScale(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === 'music.play' || cmd === 'music.continue') {
      this.audio.playBgm(args[0], args[1] !== '0', cmd === 'music.continue');
      return hadRecentDialogue;
    }
    if (cmd === '%sound.play' || cmd === 'voice.play') {
      if (args[0]) {
        this.audio.playVoice(args[0]);
        this.timerStartMs = performance.now();
        this.timerVoiceSynced = true;
      }
      return hadRecentDialogue;
    }
    if (cmd === '%sound.playrepeat') {
      if (args[0]) this.audio.playSe(args[0], true);
      return hadRecentDialogue;
    }
    if (cmd === 'se1.play' || cmd === 'se2.play') {
      if (args[0]) this.audio.playSe(args[0], Number(args[1]) === 1);
      return hadRecentDialogue;
    }
    if (cmd === 'voice.wait') {
      // Hold until the voice line has finished (a click or skip moves on, pause holds).
      if (!this.skipMode) await this._waitVoiceEnd(token);
      return hadRecentDialogue;
    }
    if (cmd === '%sound.stop' || cmd === 'se1.stop' || cmd === 'se2.stop') {
      this.audio.stopSe();
      return hadRecentDialogue;
    }
    if (cmd === 'se1.fadeout') {
      this.audio.stopSe();
      return hadRecentDialogue;
    }
    if (cmd === 'voice.stop') {
      this.audio.stopVoice();
      this.timerVoiceSynced = false;
      return hadRecentDialogue;
    }
    if (cmd === 'voice.fadeout') {
      this.audio.fadeOutVoice(500);
      this.timerVoiceSynced = false;
      return hadRecentDialogue;
    }
    if (cmd === 'sound.StopAndDefault') {
      this.audio.stopAll();
      return hadRecentDialogue;
    }

    // ---- Timers ----
    if (cmd === '%timer.start') {
      const offTicks = args[0] ? evalExpr(args[0], this.vars, this.arrays) : 0;
      this.timerStartMs = performance.now() - offTicks * 10;
      return hadRecentDialogue;
    }
    if (cmd === '%timer.delta') {
      this.timerDelta = args[0] ? evalExpr(args[0], this.vars, this.arrays) : 0;
      return hadRecentDialogue;
    }
    if (cmd === '%timer.wait' || cmd === '%timer.loopcut.wait') {
      const t = args[0] ? evalExpr(args[0], this.vars, this.arrays) : 0;
      await this._waitUntilTimer(t, token, hadRecentDialogue);
      return false;
    }
    if (cmd === '%timer') {
      const t = args[0] ? evalExpr(args[0], this.vars, this.arrays) : 0;
      const ms = this.skipMode ? 20 : Math.min(4000, t * 10);
      await this._sleep(ms, token);
      return false;
    }

    // ---- %selSpeed (Pan & Shake) ----
    if (cmd === '%selSpeed.Create' || cmd === '%selCreate') {
      if (args[0]) await this.stage.selSpeedCreate(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.DeleteAll' || cmd === '%selSpeed.selete') {
      this.stage.selSpeedDeleteAll();
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Draw') {
      this.stage.setFade(0, false, 150);
      this.stage.selSpeedDraw(args[0]);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.Number') {
      this.selSpeedCurScroll = Number(args[0]) || 0;
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.Timer' || cmd === '%selSpeed.ThreadScrollTimer') {
      this.stage._scrollTimerMs = Math.max(16, (Number(args[0]) || 1) * 16);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll.Set' || cmd === '%selSpeed.Scroll.SetE100mode') {
      this.stage.selSpeedScrollConfigure(this.selSpeedCurScroll, args);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Scroll') {
      this.stage.setFade(0, false, 100);
      if (!this.skipMode) await this.stage.selSpeedStartScroll(true);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.ThreadScrollON') {
      this.stage.setFade(0, false, 100);
      this.stage.selSpeedStartScroll(false);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.ThreadScrollOFF') {
      if (this.stage.scrollState) this.stage.scrollState.running = false;
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Number') {
      this.selSpeedCurBure = Number(args[0]) || 0;
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.Bure.Set') {
      this.stage.selSpeedSetBure(this.selSpeedCurBure, args[2], args[3]);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.ThreadBureON' || cmd === '%selSpeed.Bure' || cmd === '%selSpeed.BureThread') {
      this.stage.selSpeedStartBure(true);
      return hadRecentDialogue;
    }
    if (cmd === '%selSpeed.ThreadBureOFF') {
      this.stage.selSpeedStartBure(false);
      return hadRecentDialogue;
    }

    // ---- %sprite Layered Cel Animations & Staff Roll ----
    if (cmd === '%sprite.new') {
      this.stage.newSprites();
      this.vars.spriteLoadPAINTCount = 0;
      this.stage._seqCellIdx = 0;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.delete' || cmd === '%sprite.DeleteDDB') {
      this.stage.deleteSprites();
      return hadRecentDialogue;
    }
    if (cmd === '%ColorTrueRGB') {
      if (args[0] === '255' && args[1] === '0' && args[2] === '255') {
        this.stage.spriteColorKey = 'magenta';
      } else {
        this.stage.spriteColorKey = 'black';
      }
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.loadCOPY' || cmd === '%sprite.loadCOPY2') {
      await this.stage.spriteLoad('COPY', args[0]);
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
      this.vars.spriteLoadPAINTCount = (this.vars.spriteLoadPAINTCount || 0) + 1;
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.Timer') {
      this.stage.spriteTimerMs = Math.max(16, (Number(args[0]) || 4) * 10);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.loopcount') {
      this.spriteLoopCount = Math.max(1, evalExpr(args[0], this.vars, this.arrays));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCell' || cmd === '%sprite.draw01.setCell4' || cmd === '%sprite.draw01.setCell5' || cmd === '%sprite.draw01.setCellx1894') {
      const vals = args.map((a) => evalExpr(a, this.vars, this.arrays));
      this.stage.spriteSetCellSequential(vals, cmd === '%sprite.draw01.setCellx1894', 1);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCell2') {
      const vals = args.map((a) => evalExpr(a, this.vars, this.arrays));
      this.stage.spriteSetCellSequential(vals, false, 2);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCell3') {
      const vals = args.map((a) => evalExpr(a, this.vars, this.arrays));
      this.stage.spriteSetCellSequential(vals, false, 3);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCellRec' || cmd === '%sprite.draw01.setCell5Rec' || cmd === '%sprite.draw01.setCell6Rec') {
      const vals = args.map((a) => evalExpr(a, this.vars, this.arrays));
      this.stage.spriteSetCellByIndex(vals[0], vals.slice(1), 1);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCell2Rec') {
      const vals = args.map((a) => evalExpr(a, this.vars, this.arrays));
      this.stage.spriteSetCellByIndex(vals[0], vals.slice(1), 2);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCell3Rec') {
      const vals = args.map((a) => evalExpr(a, this.vars, this.arrays));
      this.stage.spriteSetCellByIndex(vals[0], vals.slice(1), 3);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCellON') {
      this.stage.spriteSetVisible(evalExpr(args[0], this.vars, this.arrays), true);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.setCellOFF') {
      this.stage.spriteSetVisible(evalExpr(args[0], this.vars, this.arrays), false);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.copyPosition') {
      this.stage.spriteCopyPosition(evalExpr(args[0], this.vars, this.arrays), evalExpr(args[1], this.vars, this.arrays));
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.loop' || cmd === '%sprite.draw01.ContinueLoop' || cmd === '%sprite.draw01.CoutinueLoop') {
      this.stage.setFade(0, false, 100);
      if (!this.skipMode) await this.stage.spriteStartLoop(this.spriteLoopCount, false);
      return hadRecentDialogue;
    }
    if (cmd === '%sprite.draw01.ThreadLoop') {
      this.stage.setFade(0, false, 100);
      this.stage.spriteStartLoop(this.spriteLoopCount, true);
      return hadRecentDialogue;
    }

    // ---- %film (.ZDF Animations) ----
    if (cmd === '%film.new') {
      this.stage.newFilm();
      return hadRecentDialogue;
    }
    if (cmd === '%film.delete' || cmd === '%film.SpeedPlayDataDelete') {
      this.stage.deleteFilm();
      return hadRecentDialogue;
    }
    if (cmd === '%film.load') {
      await this.stage.filmLoad(args[0], false);
      return hadRecentDialogue;
    }
    if (cmd === '%film.addload') {
      await this.stage.filmLoad(args[0], true);
      return hadRecentDialogue;
    }
    if (cmd === '%film.load2') {
      await this.stage.filmLoad(args[0], false, args[1], args[2]);
      return hadRecentDialogue;
    }
    if (cmd === '%film.BGEnable') {
      this.stage.filmBgEnable = true;
      return hadRecentDialogue;
    }
    if (cmd === '%film.ON') {
      this.stage.filmVisible = true;
      return hadRecentDialogue;
    }
    if (cmd === '%film.OFF') {
      this.stage.filmVisible = false;
      return hadRecentDialogue;
    }
    if (cmd === '%film.Timer' || cmd === '%film.SpeedThreadTimer') {
      this.stage.filmTimerMs = Math.max(25, (Number(args[0]) || 4) * 18);
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedDraw') {
      this.stage.setFade(0, false, 100);
      this.stage.filmFrameIdx = Number(args[0]) || 0;
      this.stage.filmVisible = true;
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlay' || cmd === '%film.SpeedPlayEx' || cmd === '%film.SpeedPlayRepart' || cmd === '%film.SpeedPlayBureRepart') {
      this.stage.setFade(0, false, 100);
      if (!this.skipMode) {
        const start = cmd.includes('Repart') ? (Number(args[0]) || 0) : 0;
        const count = cmd.includes('Repart') ? (Number(args[1]) || null) : null;
        await this.stage.filmPlay({
          start,
          end: count !== null ? start + count : null,
          loop: false,
          thread: false,
          bure: cmd.includes('Bure'),
        });
      }
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedPlayLoop') {
      this.stage.setFade(0, false, 100);
      this.stage.filmPlay({ loop: true, thread: true });
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadPictuer' || cmd === '%film.SpeedThreadPicRepartON' || cmd === '%film.SpeedThreadPicON' || cmd === '%film.SpeedThreadPicRepBureON') {
      this.stage.setFade(0, false, 100);
      this.stage.filmPlay({ loop: cmd.includes('Repart') || cmd.includes('RepBure'), thread: true, bure: cmd.includes('Bure') });
      return hadRecentDialogue;
    }
    if (cmd === '%film.SpeedThreadPicOFF') {
      this.stage.filmStopThread();
      return hadRecentDialogue;
    }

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
      const items = this.pendingSelects.slice();
      this.pendingSelects = [];
      if (items.length > 0) {
        const chosenIdx = await new Promise((resolve) => {
          this._choiceResolve = resolve;
          this.cb.onChoices(items);
        });
        if (token !== this.runToken) return false;
        const chosen = items[chosenIdx];
        if (chosen) {
          const idx = this.resolveLabel(this.script, chosen.target);
          if (idx >= 0) this.pc = idx;
        }
      }
      return false;
    }

    // ---- %cmnd Adventure Exploration HUD ----
    if (cmd === '%cmnd.clear' || cmd === '%cmnd.new' || cmd === '%cmnd.new2') {
      this.pendingCmnd = this._emptyCmnd();
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.delete') {
      this.pendingCmnd = this._emptyCmnd();
      this.cb.onHideOverlays();
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.look' || cmd === '%cmnd.look.call') {
      this.pendingCmnd.look = { target: args[0], isCall: cmd.endsWith('.call') };
      return hadRecentDialogue;
    }
    if (cmd.startsWith('%cmnd.look.')) {
      this.pendingCmnd.lookList.push({
        target: args[0],
        labelEn: (args[1] || args[0] || '').replace(/\u3000/g, ' ').trim(),
        isCall: cmd.includes('.call'),
      });
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.talk' || cmd === '%cmnd.talk.call') {
      this.pendingCmnd.talk = { target: args[0], isCall: cmd.endsWith('.call') };
      return hadRecentDialogue;
    }
    if (cmd.startsWith('%cmnd.talk.')) {
      this.pendingCmnd.talkList.push({
        target: args[0],
        labelEn: (args[1] || args[0] || '').replace(/\u3000/g, ' ').trim(),
        isCall: cmd.includes('.call'),
      });
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.think' || cmd === '%cmnd.think.call') {
      this.pendingCmnd.think = { target: args[0], isCall: cmd.endsWith('.call') };
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.move' || cmd === '%cmnd.move.call') {
      this.pendingCmnd.move = { target: args[0], isCall: cmd.endsWith('.call') };
      return hadRecentDialogue;
    }
    if (cmd.startsWith('%cmnd.move.')) {
      this.pendingCmnd.moveList.push({
        target: args[0],
        labelEn: (args[1] || args[0] || '').replace(/\u3000/g, ' ').trim(),
        isCall: cmd.includes('.call'),
      });
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.system' || cmd === '%cmnd.system.call') {
      this.pendingCmnd.system = { target: args[0], isCall: true };
      return hadRecentDialogue;
    }
    if (cmd === '%cmnd.wait') {
      const cfg = this.pendingCmnd;
      const action = await new Promise((resolve) => {
        this._cmndResolve = resolve;
        this.cb.onCmnd(cfg);
      });
      if (token !== this.runToken) return false;
      if (action?.type === 'system') {
        await this.cb.onSaveModal();
        // Return right after %cmnd.wait (which is `goto <room>・選択`)
        return false;
      }
      if (action?.target) {
        const idx = this.resolveLabel(this.script, action.target);
        if (idx >= 0) {
          if (action.isCall) this.callStack.push(this.pc);
          this.pc = idx;
        }
      }
      return false;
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

    // Other Win32 / DirectX housekeeping directives (dd.*, FSystem, framewait, cover.*, dump, etc.) are safe no-ops
    return hadRecentDialogue;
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
      // the save menu pauses the clock; time spent with it open is not scene time
      timer: {
        elapsedMs: Math.max(0, performance.now() - this.timerStartMs - (this._pauseStartedMs > 0 ? performance.now() - this._pauseStartedMs : 0)),
        delta: this.timerDelta || 0,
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
    // Older saves have no timer block: start the clock fresh, as a new scene would.
    this.timerStartMs = performance.now() - (Number(saveData.timer?.elapsedMs) || 0);
    this.timerDelta = Number(saveData.timer?.delta) || 0;
    this.timerVoiceSynced = false;

    await this.stage.importState(saveData.stage);
    this.audio.importState(saveData.audio);
    this.cb.onLocation(this.location, this.sceneTitle);
    if (this.currentDialogue) this.cb.onDialogue(this.currentDialogue);
    else this.cb.onClearDialogue();

    this.running = true;
    this._loop(token);
  }
}
