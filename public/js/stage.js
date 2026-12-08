const STAGE_W = 1024;
const STAGE_H = 554;
const LOGICAL_W = 740;
const LOGICAL_H = 400;
const SX = STAGE_W / LOGICAL_W;
const SY = STAGE_H / LOGICAL_H;

export class StageRenderer {
  constructor(canvas, portraitLayer, fadeOverlay) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.portraitLayer = portraitLayer;
    this.fadeOverlay = fadeOverlay;

    this.imgCache = new Map();
    this.zdfCache = new Map();

    // Scene state
    this.mode = 'title'; // 'title' | 'game'
    this.bgName = null;
    this.bgImg = null;
    this.bgPrevImg = null;
    this.bgFadeAlpha = 1;
    this.bgFadeStart = 0;
    this.bgFadeDur = 0;

    // %event picture (own layer, closed by %eventclose)
    this.eventName = null;
    this.eventImg = null;

    // Animated Title Screen (bg02 assets)
    this.titleAssets = null;
    this.titleAngle = 0;

    // %selSpeed camera scroll & shake
    this.selSpeedImgs = [];
    this.selSpeedActiveIdx = -1;
    this.scrollState = null; // { idx, x, y, dx, dy, stepMs, lastTick, doneResolve }
    this.bureState = { active: false, idx: 0, ampX: 0, ampY: 0, timerMs: 30, lastTick: 0, ox: 0, oy: 0 };

    // %sprite layered animation system
    this.spriteActive = false;
    this.spriteItems = []; // { type, name, mask, key, img, x, y, dx, dy, ox, oy, scale, visible, stepEvery, stepCount, maxSteps, is1894 }
    this.spritePendingMask = null;
    this.spriteTimerMs = 50; // %sprite.Timer * 10ms
    this.spriteLoop = null; // { remaining, lastTick, thread, resolve }
    this.spriteColorKey = 'black';

    // %film (.ZDF) player
    this.filmActive = false;
    this.filmVisible = true;
    this.filmBgEnable = false;
    this.filmList = []; // array of { name, meta, frames: Image[], xo, yo }
    this.filmFrameIdx = 0;
    this.filmTimerMs = 60;
    this.filmAnim = null; // { startFrame, endFrame, loop, bure, lastTick, resolve }

    // Portraits (slots 0..3)
    this.faceFormation = 2;
    this.faces = { 0: null, 1: null, 2: null, 3: null };
    this.speakerLocalizer = (s) => s;

    // Start 60fps render loop
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  setSpeakerLocalizer(fn) {
    this.speakerLocalizer = fn;
    this.refreshPortraitNames();
  }

  loadImage(url) {
    if (this.imgCache.has(url)) return this.imgCache.get(url);
    const promise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    this.imgCache.set(url, promise);
    return promise;
  }

  async ensureTitleAssets() {
    if (this.titleAssets) return this.titleAssets;
    const [bg, sky, ring, logo1, logo2, copy] = await Promise.all([
      this.loadImage('/api/img/BG02?arc=bg02'),
      this.loadImage('/api/img/BG02sky1?arc=bg02'),
      this.loadImage('/api/img/bg02wa?arc=bg02'),
      this.loadImage('/api/img/BG02tl01?arc=bg02'),
      this.loadImage('/api/img/BG02tl02?arc=bg02'),
      this.loadImage('/api/img/BG02COPY?arc=bg02'),
    ]);
    this.titleAssets = { bg, sky, ring, logo1, logo2, copy };
    return this.titleAssets;
  }

  async showTitleScreen() {
    this.clearAllGameplayLayers();
    this.mode = 'title';
    this.fadeOverlay.style.opacity = '0';
    this.fadeOverlay.classList.remove('white');
    await this.ensureTitleAssets();
  }

  enterGameMode() {
    this.mode = 'game';
  }

  clearAllGameplayLayers() {
    this.eventName = null;
    this.eventImg = null;
    this.bgName = null;
    this.bgImg = null;
    this.bgPrevImg = null;
    this.selSpeedImgs = [];
    this.selSpeedActiveIdx = -1;
    this.scrollState = null;
    this.bureState.active = false;
    this.deleteSprites();
    this.deleteFilm();
    this.closeAllFaces();
  }

  async setBackground(name, fadeMs = 0) {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (clean.toLowerCase() === 'black') {
      this.bgName = 'black';
      this.bgPrevImg = this.bgImg;
      this.bgImg = null;
      this.bgFadeAlpha = 1;
      return;
    }
    const url = `/api/img/${encodeURIComponent(clean)}`;
    const img = await this.loadImage(url);
    if (!img) return;
    this.selSpeedActiveIdx = -1;
    this.scrollState = null;
    this.bgPrevImg = fadeMs > 0 ? this.bgImg : null;
    this.bgName = clean;
    this.bgImg = img;
    if (fadeMs > 0 && this.bgPrevImg) {
      this.bgFadeAlpha = 0;
      this.bgFadeStart = performance.now();
      this.bgFadeDur = fadeMs;
    } else {
      this.bgFadeAlpha = 1;
      this.bgFadeDur = 0;
    }
  }

  async setEvent(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    const img = await this.loadImage(`/api/img/${encodeURIComponent(clean)}`);
    if (!img) return;
    this.eventName = clean;
    this.eventImg = img;
  }

  clearEvent() {
    this.eventName = null;
    this.eventImg = null;
  }

  clearBackground() {
    this.bgName = null;
    this.bgImg = null;
    this.bgPrevImg = null;
  }

  setFade(opacity, white = false, durationMs = 300) {
    this.fadeOpacity = Number(opacity) || 0;
    this.fadeWhite = !!white;
    this.fadeOverlay.style.transitionDuration = `${durationMs}ms`;
    this.fadeOverlay.classList.toggle('white', white);
    this.fadeOverlay.style.opacity = String(opacity);
  }

  // ---- Portraits ----
  setFaceFormation(mode) {
    this.faceFormation = Number(mode) || 2;
    this.portraitLayer.className = `portrait-layer formation-${this.faceFormation}`;
  }

  async showFace(slotNum, speaker, portraitName, isComms = false) {
    const slot = Number(slotNum);
    if (slot < 0 || slot > 3) return;
    const el = document.getElementById(`face-slot-${slot}`);
    if (!el) return;
    if (!portraitName) {
      this.closeFace(slot);
      return;
    }
    const url = `/api/face/${encodeURIComponent(portraitName)}`;
    await this.loadImage(url);
    this.faces[slot] = { speaker: speaker || '', portrait: portraitName, isComms };
    const imgEl = el.querySelector('img');
    const nameEl = el.querySelector('.face-name');
    imgEl.src = url;
    nameEl.textContent = this.speakerLocalizer(speaker || '');
    nameEl.hidden = !nameEl.textContent;
    el.classList.toggle('comms', isComms);
    el.classList.add('visible');
  }

  async changeFaceExpression(slotNum, portraitName) {
    const slot = Number(slotNum);
    if (slot < 0 || slot > 3 || !portraitName) return;
    const prev = this.faces[slot] || { speaker: '', isComms: false };
    await this.showFace(slot, prev.speaker, portraitName, prev.isComms);
  }

  closeFace(slotNum) {
    const slot = Number(slotNum);
    if (slot < 0 || slot > 3) return;
    this.faces[slot] = null;
    const el = document.getElementById(`face-slot-${slot}`);
    if (el) el.classList.remove('visible', 'comms');
  }

  closeAllFaces() {
    for (let s = 0; s <= 3; s++) this.closeFace(s);
  }

  refreshPortraitNames() {
    for (let s = 0; s <= 3; s++) {
      const f = this.faces[s];
      if (!f) continue;
      const el = document.getElementById(`face-slot-${s}`);
      const nameEl = el?.querySelector('.face-name');
      if (nameEl) {
        nameEl.textContent = this.speakerLocalizer(f.speaker);
        nameEl.hidden = !nameEl.textContent;
      }
    }
  }

  // ---- %selSpeed (Scroll & Screen Shake) ----
  async selSpeedCreate(name) {
    const img = await this.loadImage(`/api/img/${encodeURIComponent(name)}`);
    this.selSpeedImgs.push({ name, img });
  }

  selSpeedDeleteAll() {
    this.selSpeedImgs = [];
    this.selSpeedActiveIdx = -1;
    if (this.scrollState?.doneResolve) this.scrollState.doneResolve();
    this.scrollState = null;
    this.bureState.active = false;
  }

  selSpeedDraw(idx) {
    const i = Number(idx) || 0;
    if (this.selSpeedImgs[i]?.img) {
      this.selSpeedActiveIdx = i;
      this.scrollState = { idx: i, x: 0, y: 0, dx: 0, dy: 0, stepMs: 30, lastTick: performance.now(), running: false };
    }
  }

  selSpeedScrollConfigure(idx, args) {
    // Scroll.Set viewW, viewH, dx, dy, startX, startY
    const i = Number(idx) || 0;
    const dx = Number(args[2]) || 0;
    const dy = Number(args[3]) || 0;
    const startX = Number(args[4]) || 0;
    const startY = Number(args[5]) || 0;
    this._pendingScroll = { idx: i, dx, dy, startX, startY, stepMs: this._scrollTimerMs || 16 };
  }

  selSpeedStartScroll(blocking = true) {
    const cfg = this._pendingScroll;
    if (!cfg || !this.selSpeedImgs[cfg.idx]?.img) return Promise.resolve();
    this.selSpeedActiveIdx = cfg.idx;
    return new Promise((resolve) => {
      this.scrollState = {
        idx: cfg.idx,
        x: cfg.startX,
        y: cfg.startY,
        dx: cfg.dx,
        dy: cfg.dy,
        stepMs: Math.max(16, cfg.stepMs),
        lastTick: performance.now(),
        running: true,
        doneResolve: blocking ? resolve : null,
      };
      if (!blocking) resolve();
    });
  }

  selSpeedSetBure(idx, ampX, ampY) {
    this.bureState.idx = Number(idx) || 0;
    this.bureState.ampX = Number(ampX) || 0;
    this.bureState.ampY = Number(ampY) || 0;
  }

  selSpeedStartBure(active) {
    this.bureState.active = active;
    if (!active) {
      this.bureState.ox = 0;
      this.bureState.oy = 0;
    } else if (this.selSpeedImgs[this.bureState.idx]?.img) {
      this.selSpeedActiveIdx = this.bureState.idx;
    }
  }

  // ---- %sprite Layered Compositor ----
  newSprites() {
    this.deleteSprites();
    this.spriteActive = true;
    this.spriteColorKey = 'black';
  }

  deleteSprites() {
    if (this.spriteLoop?.resolve) this.spriteLoop.resolve();
    this.spriteLoop = null;
    this.spriteItems = [];
    this.spritePendingMask = null;
    this.spriteActive = false;
  }

  async spriteLoad(kind, name, extraArg = null) {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (kind === 'AND') {
      // Hold mask name to pair with the next PAINT / PAINT2 layer, AND push placeholder cell index
      this.spritePendingMask = clean;
      this.spriteItems.push({ type: 'MASK_PLACEHOLDER', name: clean, visible: false, x: 0, y: 0, dx: 0, dy: 0 });
      return;
    }
    let url;
    let mask = null;
    if (kind === 'COPY') {
      this.spritePendingMask = null;
      url = `/api/img/${encodeURIComponent(clean)}`;
    } else if (kind === 'PAINT_MASK') {
      mask = String(extraArg || '').trim();
      url = `/api/img/${encodeURIComponent(clean)}?mask=${encodeURIComponent(mask)}`;
      this.spritePendingMask = null;
    } else {
      // PAINT / PAINT2
      if (this.spritePendingMask) {
        mask = this.spritePendingMask;
        url = `/api/img/${encodeURIComponent(clean)}?mask=${encodeURIComponent(mask)}`;
        this.spritePendingMask = null;
      } else {
        url = `/api/img/${encodeURIComponent(clean)}?key=${encodeURIComponent(this.spriteColorKey)}`;
      }
    }
    const img = await this.loadImage(url);
    this.spriteItems.push({
      type: kind,
      name: clean,
      mask,
      url,
      img,
      x: 0,
      y: 0,
      dx: 0,
      dy: 0,
      is1894: false,
      visible: true,
      maxSteps: 9999,
      stepsDone: 0,
      stepEvery: 1,
      tickCount: 0,
    });
  }

  spriteSetCellSequential(args, is1894 = false, variant = 1) {
    // Find next unconfigured sprite item (matching original sequential setCell index)
    if (this._seqCellIdx === undefined) this._seqCellIdx = 0;
    const item = this.spriteItems[this._seqCellIdx];
    this._seqCellIdx++;
    if (!item) return;
    this._applyCellArgs(item, args, is1894, variant);
  }

  spriteSetCellByIndex(idx, args, variant = 1) {
    const item = this.spriteItems[Number(idx)];
    if (!item) return;
    this._applyCellArgs(item, args, false, variant);
  }

  _applyCellArgs(item, args, is1894, variant) {
    item.is1894 = is1894;
    item.stepsDone = 0;
    item.tickCount = 0;
    if (variant === 1 || variant === 4 || variant === 5) {
      // x, y, dx, dy, maxSteps
      item.x = Number(args[0]) || 0;
      item.y = Number(args[1]) || 0;
      item.dx = Number(args[2]) || 0;
      item.dy = Number(args[3]) || 0;
      item.maxSteps = Number(args[4]) || 9999;
      item.stepEvery = 1;
    } else if (variant === 2) {
      // x, y, dx, dy, phase, stepEvery, maxSteps
      item.x = Number(args[0]) || 0;
      item.y = Number(args[1]) || 0;
      item.dx = Number(args[2]) || 0;
      item.dy = Number(args[3]) || 0;
      item.stepEvery = Math.max(1, Number(args[5]) || 1);
      item.maxSteps = Number(args[6]) || 9999;
    } else if (variant === 3) {
      // x, y, dx, dy, ...
      item.x = Number(args[0]) || 0;
      item.y = Number(args[1]) || 0;
      item.dx = Number(args[2]) || 0;
      item.dy = Number(args[3]) || 0;
      item.maxSteps = Number(args[args.length - 1]) || 9999;
      item.stepEvery = 1;
    }
  }

  spriteSetVisible(idx, visible) {
    const item = this.spriteItems[Number(idx)];
    if (item && item.type !== 'MASK_PLACEHOLDER') item.visible = visible;
  }

  spriteCopyPosition(dstIdx, srcIdx) {
    const dst = this.spriteItems[Number(dstIdx)];
    const src = this.spriteItems[Number(srcIdx)];
    if (dst && src) {
      dst.x = src.x;
      dst.y = src.y;
    }
  }

  spriteStartLoop(count, thread = false) {
    this._seqCellIdx = 0;
    this.spriteActive = true;
    const steps = Math.max(1, Number(count) || 1);
    return new Promise((resolve) => {
      this.spriteLoop = {
        remaining: steps,
        lastTick: performance.now(),
        thread,
        resolve: thread ? null : resolve,
      };
      if (thread) resolve();
    });
  }

  // ---- %film (.ZDF) Player ----
  newFilm() {
    this.deleteFilm();
    this.filmActive = true;
    this.filmVisible = true;
  }

  deleteFilm() {
    if (this.filmAnim?.resolve) this.filmAnim.resolve();
    this.filmAnim = null;
    this.filmList = [];
    this.filmActive = false;
    this.filmBgEnable = false;
    this.filmFrameIdx = 0;
  }

  async filmLoad(name, add = false, ox = null, oy = null) {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (!add) this.filmList = [];
    const key = clean.toLowerCase();
    let entry = this.zdfCache.get(key);
    if (!entry) {
      const res = await fetch(`/api/zdf/${encodeURIComponent(clean)}/meta`);
      if (!res.ok) return;
      const meta = await res.json();
      const frames = new Array(meta.numFrames).fill(null);
      // Load first frame immediately, preload rest in parallel
      frames[0] = await this.loadImage(`/api/zdf/${encodeURIComponent(clean)}/frame/0`);
      const restPromises = [];
      for (let i = 1; i < meta.numFrames; i++) {
        restPromises.push(
          this.loadImage(`/api/zdf/${encodeURIComponent(clean)}/frame/${i}`).then((im) => { frames[i] = im; })
        );
      }
      await Promise.all(restPromises);
      entry = { name: clean, meta, frames };
      this.zdfCache.set(key, entry);
    }
    this.filmList.push({
      ...entry,
      xo: ox !== null ? Number(ox) : entry.meta.xo,
      yo: oy !== null ? Number(oy) : entry.meta.yo,
    });
    this.filmActive = true;
    this.filmVisible = true;
    this.filmFrameIdx = 0;
  }

  getTotalFilmFrames() {
    return this.filmList.reduce((sum, f) => sum + f.meta.numFrames, 0);
  }

  filmPlay({ start = 0, end = null, loop = false, thread = false, bure = false } = {}) {
    const total = this.getTotalFilmFrames();
    if (total === 0) return Promise.resolve();
    const s = Math.max(0, Math.min(total - 1, start));
    const e = end !== null ? Math.max(s, Math.min(total - 1, end)) : total - 1;
    this.filmVisible = true;
    this.filmFrameIdx = s;
    return new Promise((resolve) => {
      this.filmAnim = {
        start: s,
        end: e,
        loop,
        bure,
        lastTick: performance.now(),
        resolve: thread ? null : resolve,
      };
      if (thread) resolve();
    });
  }

  filmStopThread() {
    if (this.filmAnim?.resolve) this.filmAnim.resolve();
    this.filmAnim = null;
  }

  skipActiveBlockingAnimations() {
    if (this.scrollState?.doneResolve) {
      const r = this.scrollState.doneResolve;
      this.scrollState.running = false;
      this.scrollState.doneResolve = null;
      r();
    }
    if (this.spriteLoop?.resolve) {
      const r = this.spriteLoop.resolve;
      this.spriteLoop = null;
      r();
    }
    if (this.filmAnim?.resolve) {
      const r = this.filmAnim.resolve;
      this.filmFrameIdx = this.filmAnim.end;
      this.filmAnim = null;
      r();
    }
  }

  captureThumbnail() {
    try {
      const off = document.createElement('canvas');
      off.width = 256;
      off.height = 138;
      off.getContext('2d').drawImage(this.canvas, 0, 0, off.width, off.height);
      return off.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  }

  exportState() {
    const sc = this.scrollState;
    const film = this.filmAnim;
    return {
      v: 2,
      bgName: this.bgName,
      eventName: this.eventName,
      faceFormation: this.faceFormation,
      faces: structuredClone(this.faces),
      fade: { opacity: this.fadeOpacity || 0, white: !!this.fadeWhite },
      // %selSpeed pan / shake layer
      selSpeed: {
        names: this.selSpeedImgs.map((it) => it.name),
        activeIdx: this.selSpeedActiveIdx,
        scroll: sc ? { idx: sc.idx, x: sc.x, y: sc.y, dx: sc.dx, dy: sc.dy, stepMs: sc.stepMs, running: !!sc.running && !sc.doneResolve } : null,
        pending: this._pendingScroll ? { ...this._pendingScroll } : null,
        timerMs: this._scrollTimerMs ?? null,
        bure: { active: this.bureState.active, idx: this.bureState.idx, ampX: this.bureState.ampX, ampY: this.bureState.ampY, timerMs: this.bureState.timerMs },
      },
      // %sprite layers (pictures are re-fetched from their saved URL)
      sprite: {
        active: this.spriteActive,
        colorKey: this.spriteColorKey,
        timerMs: this.spriteTimerMs,
        pendingMask: this.spritePendingMask,
        seqCellIdx: this._seqCellIdx ?? 0,
        items: this.spriteItems.map(({ img, ...rest }) => ({ ...rest })),
        // only a background (thread) loop keeps running across a save; a blocking one is re-run by its own script line
        loop: this.spriteLoop && this.spriteLoop.thread ? { remaining: this.spriteLoop.remaining } : null,
      },
      // %film layer
      film: {
        active: this.filmActive,
        visible: this.filmVisible,
        bgEnable: this.filmBgEnable,
        timerMs: this.filmTimerMs,
        frameIdx: this.filmFrameIdx,
        list: this.filmList.map((f) => ({ name: f.name, xo: f.xo, yo: f.yo })),
        anim: film && !film.resolve ? { start: film.start, end: film.end, loop: film.loop, bure: film.bure } : null,
      },
    };
  }

  async importState(st) {
    this.clearAllGameplayLayers();
    this._pendingScroll = null;
    this._seqCellIdx = 0;
    this.mode = 'game';
    this.setFade(0, false, 0);
    if (!st) return;
    if (st.faceFormation) this.setFaceFormation(st.faceFormation);
    if (st.bgName) await this.setBackground(st.bgName, 0);
    if (st.faces) {
      for (let s = 0; s <= 3; s++) {
        const f = st.faces[s];
        if (f && f.portrait) {
          await this.showFace(s, f.speaker, f.portrait, f.isComms);
        }
      }
    }
    // Saves written before v2 carry only the fields above; everything below is optional.
    const now = performance.now();
    const ss = st.selSpeed;
    if (ss && Array.isArray(ss.names)) {
      for (const name of ss.names) await this.selSpeedCreate(name);
      if (ss.timerMs != null) this._scrollTimerMs = ss.timerMs;
      this._pendingScroll = ss.pending ? { ...ss.pending } : null;
      const idx = Number(ss.activeIdx);
      if (idx >= 0 && this.selSpeedImgs[idx]?.img) {
        this.selSpeedActiveIdx = idx;
        const sc = ss.scroll;
        this.scrollState = sc
          ? { idx: sc.idx, x: sc.x, y: sc.y, dx: sc.dx, dy: sc.dy, stepMs: sc.stepMs || 30, lastTick: now, running: !!sc.running, doneResolve: null }
          : { idx, x: 0, y: 0, dx: 0, dy: 0, stepMs: 30, lastTick: now, running: false };
      }
      if (ss.bure) {
        Object.assign(this.bureState, { idx: ss.bure.idx || 0, ampX: ss.bure.ampX || 0, ampY: ss.bure.ampY || 0, timerMs: ss.bure.timerMs || 30, ox: 0, oy: 0, lastTick: now });
        this.bureState.active = !!ss.bure.active;
      }
    }
    const sp = st.sprite;
    if (sp && Array.isArray(sp.items)) {
      this.spriteColorKey = sp.colorKey || 'black';
      if (sp.timerMs) this.spriteTimerMs = sp.timerMs;
      this.spritePendingMask = sp.pendingMask || null;
      this._seqCellIdx = sp.seqCellIdx || 0;
      const items = [];
      for (const it of sp.items) {
        const img = it.url ? await this.loadImage(it.url) : null;
        items.push({ ...it, img });
      }
      this.spriteItems = items;
      this.spriteActive = !!sp.active;
      if (sp.loop && sp.loop.remaining > 0) {
        this.spriteLoop = { remaining: sp.loop.remaining, lastTick: now, thread: true, resolve: null };
      }
    }
    const fm = st.film;
    if (fm && Array.isArray(fm.list) && fm.list.length > 0) {
      let first = true;
      for (const f of fm.list) {
        await this.filmLoad(f.name, !first, f.xo, f.yo);
        first = false;
      }
      if (fm.timerMs) this.filmTimerMs = fm.timerMs;
      this.filmBgEnable = !!fm.bgEnable;
      this.filmActive = !!fm.active;
      this.filmVisible = !!fm.visible;
      const total = this.getTotalFilmFrames();
      this.filmFrameIdx = Math.max(0, Math.min(Math.max(0, total - 1), Number(fm.frameIdx) || 0));
      if (fm.anim && total > 0) {
        this.filmAnim = { start: fm.anim.start, end: fm.anim.end, loop: !!fm.anim.loop, bure: !!fm.anim.bure, lastTick: now, resolve: null };
      }
    }
    if (st.eventName) await this.setEvent(st.eventName);
    if (st.fade && st.fade.opacity > 0) this.setFade(st.fade.opacity, !!st.fade.white, 0);
  }

  // ---- Render Loop ----
  _tick(now) {
    this._raf = requestAnimationFrame((t) => this._tick(t));
    const ctx = this.ctx;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    if (this.mode === 'title') {
      this._renderTitle(ctx, now);
      return;
    }

    // Update crossfade
    if (this.bgFadeDur > 0 && this.bgFadeAlpha < 1) {
      this.bgFadeAlpha = Math.min(1, (now - this.bgFadeStart) / this.bgFadeDur);
      if (this.bgFadeAlpha >= 1) this.bgPrevImg = null;
    }

    // Update shake (Bure)
    if (this.bureState.active && now - this.bureState.lastTick >= this.bureState.timerMs) {
      this.bureState.lastTick = now;
      this.bureState.ox = (Math.random() * 2 - 1) * this.bureState.ampX * 0.4;
      this.bureState.oy = (Math.random() * 2 - 1) * this.bureState.ampY * 0.4;
    }

    // 1. Background still
    if (this.bgPrevImg) {
      ctx.drawImage(this.bgPrevImg, 0, 0, STAGE_W, STAGE_H);
    }
    if (this.bgImg) {
      ctx.save();
      ctx.globalAlpha = this.bgFadeAlpha;
      ctx.drawImage(this.bgImg, this.bureState.ox, this.bureState.oy, STAGE_W, STAGE_H);
      ctx.restore();
    }

    // 2. %selSpeed scroll / still
    if (this.selSpeedActiveIdx >= 0 && this.selSpeedImgs[this.selSpeedActiveIdx]?.img) {
      const img = this.selSpeedImgs[this.selSpeedActiveIdx].img;
      const st = this.scrollState;
      if (st && st.running && now - st.lastTick >= st.stepMs) {
        st.lastTick = now;
        st.x += st.dx;
        st.y += st.dy;
        const maxX = Math.max(0, img.width - STAGE_W);
        const maxY = Math.max(0, img.height - STAGE_H);
        const clampedX = Math.max(0, Math.min(maxX, st.x));
        const clampedY = Math.max(0, Math.min(maxY, st.y));
        const hitEdge =
          (st.dx > 0 && st.x >= maxX) ||
          (st.dx < 0 && st.x <= 0) ||
          (st.dy > 0 && st.y >= maxY) ||
          (st.dy < 0 && st.y <= 0) ||
          (st.dx === 0 && st.dy === 0);
        st.x = clampedX;
        st.y = clampedY;
        if (hitEdge) {
          st.running = false;
          if (st.doneResolve) {
            const r = st.doneResolve;
            st.doneResolve = null;
            r();
          }
        }
      }
      const sx = st ? Math.max(0, Math.min(Math.max(0, img.width - STAGE_W), st.x)) : 0;
      const sy = st ? Math.max(0, Math.min(Math.max(0, img.height - STAGE_H), st.y)) : 0;
      const sw = Math.min(STAGE_W, img.width);
      const sh = Math.min(STAGE_H, img.height);
      ctx.drawImage(img, sx, sy, sw, sh, this.bureState.ox, this.bureState.oy, STAGE_W, STAGE_H);
    }

    // 3. %sprite layers
    if (this.spriteActive && this.spriteItems.length > 0) {
      if (this.spriteLoop && now - this.spriteLoop.lastTick >= Math.max(16, this.spriteTimerMs)) {
        this.spriteLoop.lastTick = now;
        for (const item of this.spriteItems) {
          if (item.type === 'MASK_PLACEHOLDER') continue;
          if (item.stepsDone < item.maxSteps) {
            item.tickCount++;
            if (item.tickCount >= item.stepEvery) {
              item.tickCount = 0;
              item.x += item.dx;
              item.y += item.dy;
              item.stepsDone++;
            }
          }
        }
        this.spriteLoop.remaining--;
        if (this.spriteLoop.remaining <= 0) {
          const r = this.spriteLoop.resolve;
          this.spriteLoop = null;
          if (r) r();
        }
      }
      for (const item of this.spriteItems) {
        if (!item.visible || !item.img) continue;
        if (item.type === 'COPY') {
          const px = item.is1894 ? item.x * (STAGE_W / 1894) : item.x * SX;
          const py = item.is1894 ? item.y * (STAGE_H / 1024) : item.y * SY;
          const dw = item.img.width === 1894 ? STAGE_W : item.img.width === 740 ? STAGE_W : item.img.width;
          const dh = item.img.height === 1024 ? STAGE_H : item.img.height === 400 ? STAGE_H : item.img.height;
          ctx.drawImage(item.img, px + this.bureState.ox, py + this.bureState.oy, dw, dh);
        } else {
          const px = item.is1894 ? item.x * (STAGE_W / 1894) : item.x * SX;
          const py = item.is1894 ? item.y * (STAGE_H / 1024) : item.y * SY;
          ctx.drawImage(item.img, px + this.bureState.ox, py + this.bureState.oy);
        }
      }
    }

    // 4. %film (.ZDF) animation
    if (this.filmActive && this.filmVisible && this.filmList.length > 0) {
      if (this.filmAnim && now - this.filmAnim.lastTick >= Math.max(25, this.filmTimerMs)) {
        this.filmAnim.lastTick = now;
        if (this.filmFrameIdx < this.filmAnim.end) {
          this.filmFrameIdx++;
        } else if (this.filmAnim.loop) {
          this.filmFrameIdx = this.filmAnim.start;
        } else {
          const r = this.filmAnim.resolve;
          this.filmAnim = null;
          if (r) r();
        }
      }
      // Map global filmFrameIdx into filmList
      let rem = this.filmFrameIdx;
      for (const f of this.filmList) {
        if (rem < f.meta.numFrames) {
          const frameImg = f.frames[rem];
          if (frameImg) {
            const bureOx = this.filmAnim?.bure ? (Math.random() * 2 - 1) * 5 : 0;
            const bureOy = this.filmAnim?.bure ? (Math.random() * 2 - 1) * 5 : 0;
            if (f.meta.width >= 1000 && f.meta.height >= 540) {
              ctx.drawImage(frameImg, bureOx, bureOy, STAGE_W, STAGE_H);
            } else if (f.meta.archive === 'event') {
              ctx.drawImage(frameImg, f.xo * SX + bureOx, f.yo * SY + bureOy, f.meta.width * SX, f.meta.height * SY);
            } else {
              ctx.drawImage(frameImg, f.xo + bureOx, f.yo + bureOy, f.meta.width, f.meta.height);
            }
          }
          break;
        }
        rem -= f.meta.numFrames;
      }
    }

    // 5. %event picture: a small inset (400x313 / 320x250 / 444x347 in the 1024-wide set), shown at its own size
    if (this.eventImg) {
      const w = this.eventImg.width;
      const h = this.eventImg.height;
      ctx.drawImage(this.eventImg, Math.round((STAGE_W - w) / 2), Math.round((STAGE_H - h) / 2), w, h);
    }
  }

  _renderTitle(ctx, now) {
    const a = this.titleAssets;
    if (!a) return;
    // Deep sky backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    grad.addColorStop(0, '#0d1a33');
    grad.addColorStop(1, '#090e1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // BG02sky1 drifting softly
    if (a.sky) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.translate(STAGE_W / 2, STAGE_H / 2);
      ctx.rotate(now * 0.00004);
      ctx.drawImage(a.sky, -STAGE_W * 0.65, -STAGE_W * 0.65, STAGE_W * 1.3, STAGE_W * 1.3);
      ctx.restore();
    }

    // BG02 main artwork (1024x768 RGBA, cropped nicely into 1024x554)
    if (a.bg) {
      ctx.drawImage(a.bg, 0, 0, a.bg.width, a.bg.height, 0, -68, STAGE_W, 768);
    }

    // BG02wa rotating atmospheric ring
    if (a.ring) {
      ctx.save();
      ctx.globalAlpha = 0.32;
      ctx.translate(STAGE_W * 0.5, STAGE_H * 0.44);
      ctx.rotate(-now * 0.00018);
      ctx.drawImage(a.ring, -320, -320, 640, 640);
      ctx.restore();
    }

    // BG02tl01 Main Title Logo + BG02tl02 "特別編" Special Edition Badge
    if (a.logo1) {
      const w = 640;
      const h = (a.logo1.height / a.logo1.width) * w;
      ctx.drawImage(a.logo1, (STAGE_W - w) / 2, 42, w, h);
    }
    if (a.logo2) {
      const w = 220;
      const h = (a.logo2.height / a.logo2.width) * w;
      ctx.drawImage(a.logo2, STAGE_W / 2 + 120, 194, w, h);
    }
    if (a.copy) {
      ctx.save();
      ctx.globalAlpha = 0.78;
      ctx.drawImage(a.copy, (STAGE_W - a.copy.width * 0.78) / 2, STAGE_H - 134, a.copy.width * 0.78, a.copy.height * 0.78);
      ctx.restore();
    }
  }
}
