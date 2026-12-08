/**
 * Browser renderer for the frame-stepped layer model in stage-core.js.
 *
 * The canvas is the original's window, 1024 x 666: the picture area is the top 554 rows and the band under
 * it holds the subtitle. Every animation frame this steps the model in fixed 14 ms frames and then paints
 * the layers in the order of the original's frame composer (sub_00442ba0).
 */
import { StageCore, FRAME_MS, VIEW_W, PIC_H, WIN_H, LINE_BITMAP_H } from './stage-core.js';

const MAX_STEPS_PER_PAINT = 18;  // a quarter of a second of catching up, then time is dropped
const BITMAP_CACHE = 96;

// A face's position is the top-left corner of its picture; its frame is drawn this far up and to the left
// of it (sub_00404df0: frmface1 192 x 204 for %face, frmface2 188 x 224 for %face2).
const FACE_FRAME_AT = {
  1: { x: 20, y: 11 },
  2: { x: 14.5, y: 15.5 },
};

// The choice window, picture `select1` (512 x 256). The numbers are the original's own: the window class
// (0x413d49), its layout (sub_004121c0) and the pieces it cuts the picture into (sub_00413490, sub_00413800).
const MENU = {
  // The frame is rows of 32 px: a top row, one row per item and a bottom row, cut from the 59-px artwork at
  // these heights. A row is a left piece, a middle piece, one 8-px tile per unit of extra width and a right
  // piece.
  rowH: 32,
  rows: { top: 0, mid: 12, bottom: 27 },
  cols: { left: { x: 0, w: 32 }, mid: { x: 32, w: 313 }, tile: { x: 305, w: 8 }, right: { x: 345, w: 32 } },
  // When it starts, the original makes the inside of the artwork more see-through than it is drawn
  // (0x413e5a): alpha 119 instead of 212 in this rectangle, the rim around it keeps its own.
  inside: { x: 14, y: 12, w: 349, h: 35, alpha: 119 },
  // The two bars a row can carry, a 59-px band each, in pieces like the frame's. The row under the pointer
  // shows the first; the chosen row alternates between the second and the first.
  barH: 59,
  bars: [59, 118],
  barCols: { left: { x: 0, w: 64 }, mid: { x: 64, w: 249 }, tile: { x: 241, w: 8 }, right: { x: 313, w: 64 } },
  barUp: 14,          // a bar starts this far above the top of its row's text
  // Side by side, a piece counts for 99.8 % of its width and the middle piece overlaps the left one by
  // 0.8 px (0x4cd290).
  inset: 0.998,
  overlap: 0.8,
  originX: 400,
  originUp: 180,      // distance of the window's bottom edge above the bottom of the game window
  textLeft: 44,       // text x from the window's left edge (0x4cd288)
  textH: 32,
  pitch: 37,
  // Text is made 28 px high with full-width characters 32 px wide and one pixel closer together, and that
  // strip is then shown at 484/800 of its width (sub_00413f40, sub_00442300).
  fontPx: 28,
  cell: 32,
  squeeze: 484 / 800,
  ascent: 24,
  unit: 14,           // the width is counted in units of 14 pixels of the widest text (0x41343f),
  wideFrom: 35,       // and the window gets one tile for every unit above 35 (0x41248c)
  hoverUnit: 16,      // the pointer picks a row over a width of 16 px per unit, 22 units at least
  hoverMin: 22,
  maxItems: 12,
  blinkFrames: 10,
};

// The exploration command menu, picture `cmnd1` (1024 x 512): four buttons of 272 x 128 in three states each
// (columns: idle, pointed at, pressed) and the SYSTEM panel of 144 x 144, also three times (class at 0x40d040).
// The look button's bottom-left corner is 10 px from the window's left and bottom edges (sub_00432b10), and
// every other piece is placed from the look button's top-left corner. Those offsets (0x4efb40) and the
// pieces cut from the panel for SYSTEM and RESET (0x4efae0, 0x4efb10) are the original's own tables, read
// from the running program. The two small buttons are drawn one pixel right of and below the place they
// are cut from; that is what the tables say, so it is kept.
const CMND = {
  left: 10,
  bottomUp: 10,
  cell: { w: 272, h: 128 },
  row: { look: 0, move: 1, talk: 2, think: 3 },
  at: { look: { x: 0, y: 0 }, move: { x: 280, y: 0 }, talk: { x: 560, y: 0 }, think: { x: 560, y: 0 }, panel: { x: 850, y: -16 } },
  panel: { x: 816, y: 0, w: 144, h: 144 },
  system: { x: 17, y: 60, w: 54, h: 54, at: { x: 868, y: 45 } },  // x, y: where it is cut from, inside a panel
  reset: { x: 87, y: 92, w: 46, h: 27, at: { x: 938, y: 77 } },
  hoverFrames: 4,                           // frames before a button changes when the pointer enters or leaves
};

export class StageRenderer extends StageCore {
  constructor(canvas) {
    super({ loader: (kind, name, extra) => this._load(kind, name, extra) });
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this._bitmaps = new Map(); // url -> Promise<{ img, w, h, arc } | null>
    this._films = new Map();   // name -> Promise<film | null>

    this.mode = 'title';       // 'title' | 'game'
    this.titleAssets = null;

    this.subtitleText = null;  // { main, secondary } when the line is shown as text instead of a bitmap
    this._subToken = 0;

    this.menu = null;          // open choice window
    this.cmnd = null;          // command menu on screen
    this._mouse = { x: -1, y: -1 };
    canvas.addEventListener('mousemove', (e) => { this._mouse = this._toCanvas(e); });
    canvas.addEventListener('mousedown', (e) => { this._mouse = this._toCanvas(e); });
    canvas.addEventListener('mouseleave', () => { this._mouse = { x: -1, y: -1 }; });

    this._last = performance.now();
    this._acc = 0;
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  // ---------------------------------------------------------------- pictures from the server

  _fetchBitmap(url) {
    let p = this._bitmaps.get(url);
    if (p) {
      this._bitmaps.delete(url); // keep recently used entries at the end
      this._bitmaps.set(url, p);
      return p;
    }
    p = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arc = res.headers.get('X-Image-Archive') || '';
        const img = await createImageBitmap(await res.blob());
        return { img, w: img.width, h: img.height, arc };
      } catch {
        return null;
      }
    })();
    this._bitmaps.set(url, p);
    if (this._bitmaps.size > BITMAP_CACHE) this._bitmaps.delete(this._bitmaps.keys().next().value);
    return p;
  }

  /** The loader stage-core asks for pictures. Each call returns its own object: the core sets `scale` on it. */
  async _load(kind, name, extra = {}) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    if (kind === 'film') return this._loadFilm(clean);

    let url;
    if (kind === 'face') {
      // FACE_TEXTURE_SIZE=1 in the game's ini selects the plain `face` set (sub_0042ff30)
      url = `/api/face/${encodeURIComponent(clean)}?arc=face`;
    } else {
      const q = new URLSearchParams();
      if (extra.arc) q.set('arc', extra.arc);
      if (extra.mask) q.set('mask', extra.mask);
      const qs = q.toString();
      url = `/api/img/${encodeURIComponent(clean)}${qs ? `?${qs}` : ''}`;
    }
    const b = await this._fetchBitmap(url);
    if (!b) return null;
    return { key: clean.toLowerCase(), name: clean, mask: extra.mask || null, w: b.w, h: b.h, arc: b.arc, img: b.img };
  }

  _loadFilm(name) {
    const key = name.toLowerCase();
    let p = this._films.get(key);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(`/api/zdf/${encodeURIComponent(name)}/meta`);
          if (!res.ok) return null;
          const m = await res.json();
          const frames = await Promise.all(Array.from({ length: m.numFrames }, async (_, i) => {
            const b = await this._fetchFrame(`/api/zdf/${encodeURIComponent(name)}/frame/${i}`);
            return b;
          }));
          return { key, name, w: m.width, h: m.height, xo: m.xo, yo: m.yo, arc: m.archive, numFrames: m.numFrames, frames };
        } catch {
          return null;
        }
      })();
      this._films.set(key, p);
      if (this._films.size > 12) this._films.delete(this._films.keys().next().value);
    }
    return p.then((f) => (f ? { ...f } : null));
  }

  async _fetchFrame(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return await createImageBitmap(await res.blob());
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- modes

  async ensureTitleAssets() {
    if (this.titleAssets) return this.titleAssets;
    const names = ['BG02', 'BG02sky1', 'bg02wa', 'BG02tl01', 'BG02tl02', 'BG02COPY'];
    const [bg, sky, ring, logo1, logo2, copy] = await Promise.all(
      names.map((n) => this._fetchBitmap(`/api/img/${n}?arc=bg02`).then((b) => (b ? b.img : null))),
    );
    this.titleAssets = { bg, sky, ring, logo1, logo2, copy };
    return this.titleAssets;
  }

  async showTitleScreen() {
    this.clearAllGameplayLayers();
    this.mode = 'title';
    await this.ensureTitleAssets();
  }

  enterGameMode() { this.mode = 'game'; }

  /** A scene entered from the title or the chapter list starts from what the title script leaves behind. */
  clearAllGameplayLayers() {
    this.resetScene();
    this.clearSubtitle();
    this.closeMenu();
    this.closeCmnd();
  }

  setPaused(flag) { this.paused = !!flag; }

  // ---------------------------------------------------------------- subtitle

  /** The line's pre-rendered bitmap (textbmp). */
  async showSubtitleBitmap(url, secondary = '') {
    const token = ++this._subToken;
    this._subLoading = true;
    const b = await this._fetchBitmap(url);
    if (token !== this._subToken) return;
    this._subLoading = false;
    this.subtitleText = secondary ? { main: '', secondary } : null;
    this.setSubtitle(b ? { img: b.img, w: b.w, h: b.h } : null);
  }

  /** The port's Japanese mode has no bitmap: the script text is drawn in the same place. */
  showSubtitleText(main, secondary = '') {
    this._subToken++;
    this._subLoading = false;
    this.setSubtitle(null);
    if (main) this.subtitleSeenH = LINE_BITMAP_H; // counts as a line bitmap for the face layout
    this.subtitleText = { main: String(main || ''), secondary: String(secondary || '') };
  }

  clearSubtitle() {
    this._subToken++;
    this._subLoading = false;
    this.setSubtitle(null);
    this.subtitleText = null;
  }

  get subtitlePending() { return !!this._subLoading; }

  // ---------------------------------------------------------------- choice window

  /**
   * Opens the choice window and resolves with the chosen index (0-based), or -1 for a right-click cancel
   * when `cancel` is allowed. The chosen item's bar changes every 10 frames (second picture, first, second)
   * before it resolves (sub_00411ed0, sub_00413b00).
   */
  openMenu(labels, { cancel = false } = {}) {
    this.closeMenu();
    const items = labels.slice(0, MENU.maxItems).map((s) => String(s ?? ''));
    return new Promise((resolve) => {
      this.menu = { items, cancel, resolve, hover: -1, chosen: -1, blink: 0, lit: true, geom: null };
    });
  }

  closeMenu(result = null) {
    const m = this.menu;
    if (!m) return;
    this.menu = null;
    if (result !== null) m.resolve(result);
  }

  get menuActive() { return !!this.menu; }

  /** Replaces the item texts of the open window (language switch). */
  setMenuLabels(labels) {
    const m = this.menu;
    if (!m) return;
    m.items = labels.slice(0, MENU.maxItems).map((s) => String(s ?? ''));
    m.geom = null;
  }

  /** A click on the canvas while the window is open. Returns true when the window used it. */
  menuClick(ev, rightButton = false) {
    const m = this.menu;
    if (!m) return false;
    if (m.chosen >= 0) return true;
    if (m.cancelled) return true;
    if (rightButton) {
      // the window is still drawn in the frame of the click and closes in the next one (sub_00411f40)
      if (m.cancel) m.cancelled = true;
      return true;
    }
    this._mouse = this._toCanvas(ev);
    this._menuHover();
    if (m.hover >= 0) {
      m.chosen = m.hover;
      m.blink = 0;
      m.count = 2;
      m.lit = true;
    }
    return true;
  }

  _toCanvas(ev) {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return { x: -1, y: -1 };
    return { x: ((ev.clientX - r.left) / r.width) * VIEW_W, y: ((ev.clientY - r.top) / r.height) * WIN_H };
  }

  _menuGeometry(m) {
    const ctx = this.ctx;
    const n = m.items.length;
    ctx.save();
    ctx.font = MENU_FONT;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // the width of the widest text as the original makes it, before it is squeezed
    let widest = 0;
    for (const s of m.items) {
      const w = ctx.measureText(s).width * (MENU.cell / MENU.fontPx) - Math.max(0, [...s].length - 1);
      widest = Math.max(widest, w);
    }
    ctx.restore();
    const units = Math.ceil(Math.round(widest) / MENU.unit);
    const tiles = Math.max(0, units - MENU.wideFrom);
    const x = MENU.originX;
    const y = WIN_H - MENU.originUp - 2 * MENU.rowH - n * MENU.rowH;
    // the rows of text are 37 px apart, the last one a fixed distance above the window's bottom edge
    const base = Math.trunc((64 - 5 * n) / 2) + 8;
    const textTops = [];
    for (let i = 0; i < n; i++) textTops.push(WIN_H - MENU.originUp - base - 27 - MENU.pitch * (n - 1 - i));
    const C = MENU.cols;
    return {
      x, y, n, tiles,
      w: C.left.w + C.mid.w + tiles * C.tile.w + C.right.w,
      h: (n + 2) * MENU.rowH,
      textX: x + MENU.textLeft,
      textTops,
      hoverW: MENU.hoverUnit * Math.max(units, MENU.hoverMin),
      panel: null,
      bars: [null, null],
    };
  }

  /** The artwork with its inside as see-through as the original makes it. */
  _menuArt(img) {
    if (this._menuArtOf === img) return this._menuArtCanvas;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const R = MENU.inside;
    const d = x.getImageData(R.x, R.y, R.w, R.h);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = R.alpha;
    x.putImageData(d, R.x, R.y);
    this._menuArtOf = img;
    this._menuArtCanvas = c;
    return c;
  }

  /** One row of pieces side by side at their full widths: left, middle, the tiles of a wide window, right. */
  _menuStrip(x, art, cols, sy, h, dy, tiles) {
    let at = 0;
    for (const piece of [cols.left, cols.mid, ...Array(tiles).fill(cols.tile), cols.right]) {
      x.drawImage(art, piece.x, sy, piece.w, h, at, dy, piece.w, h);
      at += piece.w;
    }
  }

  /**
   * Draws rows `sy .. sy + h` of a strip picture with its left edge at `x` and those rows from `dy` down,
   * the way the original places the pieces: a picture lands half a pixel right of and below its
   * coordinates, which softens it by that much, and its first row and column are not drawn; the middle
   * piece overlaps the left one and what follows it starts where the middle one's counted width ends, which
   * is on whole pixels again. Measured on a published screenshot, the frame's and the bars' lines are spread
   * over the pixels exactly so. Only rows `y0 .. y1` of the canvas are touched.
   */
  _menuDraw(ctx, src, cols, x, dy, sy, h, y0, y1) {
    const lw = cols.left.w;
    const mw = cols.mid.w;
    const midAt = lw * MENU.inset - MENU.overlap;
    const restAt = midAt + mw * MENU.inset;
    const midFrom = Math.ceil(midAt);
    const restFrom = Math.ceil(restAt);
    const parts = [
      [0, lw, 0.5, 1, midFrom],
      [lw, mw, midAt + 0.5, midFrom, restFrom],
      [lw + mw, src.width - lw - mw, restAt + 0.5, restFrom, src.width + 1],
    ];
    for (const [sx, sw, at, from, to] of parts) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + from, y0, to - from, y1 - y0);
      ctx.clip();
      ctx.drawImage(src, sx, sy, sw, h, x + at, dy, sw, h);
      ctx.restore();
    }
  }

  /** The window's frame and inside, put together once per window. */
  _menuPanel(g, art) {
    const c = document.createElement('canvas');
    c.width = g.w;
    c.height = g.h;
    const x = c.getContext('2d');
    const H = MENU.rowH;
    this._menuStrip(x, art, MENU.cols, MENU.rows.top, H, 0, g.tiles);
    for (let i = 0; i < g.n; i++) this._menuStrip(x, art, MENU.cols, MENU.rows.mid, H, (i + 1) * H, g.tiles);
    this._menuStrip(x, art, MENU.cols, MENU.rows.bottom, H, (g.n + 1) * H, g.tiles);
    return c;
  }

  /** One of the two bars, as wide as the window. */
  _menuBar(g, which, art) {
    if (g.bars[which]) return g.bars[which];
    const c = document.createElement('canvas');
    c.width = g.w;
    c.height = MENU.barH;
    this._menuStrip(c.getContext('2d'), art, MENU.barCols, MENU.bars[which], MENU.barH, 0, g.tiles);
    g.bars[which] = c;
    return c;
  }

  _menuHover() {
    const m = this.menu;
    if (!m || m.chosen >= 0) return;
    const g = m.geom || (m.geom = this._menuGeometry(m));
    const { x, y } = this._mouse;
    m.hover = -1;
    // a row answers over its text only (sub_00412fe0): not left of it and not in the 5 px between two rows
    if (x < g.textX || x >= g.textX + g.hoverW + 1) return;
    for (let i = 0; i < g.n; i++) {
      if (y >= g.textTops[i] && y < g.textTops[i] + MENU.textH + 1) m.hover = i;
    }
  }

  _menuStep() {
    const m = this.menu;
    if (!m) return;
    if (m.cancelled) { this.closeMenu(-1); return; }
    if (m.chosen < 0) { this._menuHover(); return; }
    if (m.count <= 0) { this.closeMenu(m.chosen); return; }
    if (++m.blink >= MENU.blinkFrames) {
      m.blink = 0;
      if (m.lit) { m.lit = false; m.count -= 1; } else m.lit = true;
    }
  }

  // ---------------------------------------------------------------- command menu

  /**
   * Shows the command menu with every button dark and resolves with the button that is clicked: 'look',
   * 'move', 'talk' (the talk or the think button, whichever this menu shows), 'system' or 'reset'. The menu
   * stays on screen, no longer taking input, until closeCmnd() or the next openCmnd() (sub_004168e0).
   */
  openCmnd({ think = false } = {}) {
    const old = this.cmnd;
    if (old && old.resolve) old.resolve = null;
    const keys = ['look', think ? 'think' : 'talk', 'move', 'system', 'reset'];
    const buttons = {};
    for (const k of keys) buttons[k] = { seq: 'idle', t: 0 };
    return new Promise((resolve) => {
      this.cmnd = { think, keys, buttons, hover: null, armed: true, pressed: null, resolve, atlas: old ? old.atlas : undefined };
    });
  }

  closeCmnd() { this.cmnd = null; }

  /** True while the menu takes the clicks on the canvas. */
  get cmndActive() { return !!(this.cmnd && this.cmnd.armed); }

  /** Where a piece of the menu is on the canvas. */
  _cmndRect(key) {
    const top = WIN_H - CMND.bottomUp - CMND.cell.h;
    if (key === 'system' || key === 'reset') {
      const r = CMND[key];
      return { x: CMND.left + r.at.x, y: top + r.at.y, w: r.w, h: r.h };
    }
    const size = key === 'panel' ? CMND.panel : CMND.cell;
    return { x: CMND.left + CMND.at[key].x, y: top + CMND.at[key].y, w: size.w, h: size.h };
  }

  _cmndHit() {
    const c = this.cmnd;
    const { x, y } = this._mouse;
    for (const k of c.keys) {
      const r = this._cmndRect(k);
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return k;
    }
    return null;
  }

  /** A left click on the canvas while the menu takes input: the button under the pointer goes down. */
  cmndClick(ev) {
    const c = this.cmnd;
    if (!c || !c.armed || c.pressed) return;
    this._mouse = this._toCanvas(ev);
    this._cmndPoint();
    const k = c.hover;
    if (!k) return;
    c.buttons[k].seq = 'press';
    c.pressed = k;
  }

  /** Moves the pointed-at state to the button under the pointer; the one it left fades back. */
  _cmndPoint() {
    const c = this.cmnd;
    const k = this._cmndHit();
    if (k === c.hover) return;
    if (c.hover) { c.buttons[c.hover].seq = 'out'; c.buttons[c.hover].t = 0; }
    if (k) { c.buttons[k].seq = 'in'; c.buttons[k].t = 0; }
    c.hover = k;
  }

  _cmndStep() {
    const c = this.cmnd;
    if (!c) return;
    if (c.armed) {
      if (c.pressed) {
        // the click reaches the script one frame after the button went down (0x41753f)
        c.armed = false;
        const { resolve } = c;
        c.resolve = null;
        if (resolve) resolve(c.pressed === 'think' ? 'talk' : c.pressed);
      } else {
        this._cmndPoint();
      }
    }
    for (const key of c.keys) c.buttons[key].t++; // the buttons keep animating while the menu is on screen
  }

  /** The state a button shows: 0 idle, 1 pointed at, 2 pressed. */
  _cmndCol(b) {
    if (b.seq === 'press') return 2;
    if (b.seq === 'in') return b.t > CMND.hoverFrames ? 1 : 0;
    if (b.seq === 'out') return b.t > CMND.hoverFrames ? 0 : 1;
    return 0;
  }

  _paintCmnd(ctx) {
    const c = this.cmnd;
    if (!c) return;
    if (c.atlas === undefined) {
      c.atlas = null;
      this._fetchBitmap('/api/img/cmnd1?arc=frame').then((b) => { if (this.cmnd === c) c.atlas = b ? b.img : null; });
    }
    const img = c.atlas;
    if (!img) return;
    // Where the pieces land is measured on a published screenshot of the original: half a pixel below their
    // coordinates and softened by it, sideways half a pixel the other way, so that the last column of a piece
    // mixes with the artwork's next column (a thin light line at the right edge of each button). The first
    // row and column of a piece are not drawn.
    const put = (sx, sy, r) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x + 1, r.y + 1, r.w - 1, r.h - 1);
      ctx.clip();
      ctx.drawImage(img, sx + 1, sy, r.w, r.h, r.x + 0.5, r.y + 0.5, r.w, r.h);
      ctx.restore();
    };
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (const k of c.keys) {
      if (k === 'system' || k === 'reset') continue;
      put(this._cmndCol(c.buttons[k]) * CMND.cell.w, CMND.row[k] * CMND.cell.h, this._cmndRect(k));
    }
    // the panel as drawn idle, lamps unlit, with the two buttons cut from the panel of their state; the
    // idle pieces are drawn too, as the original draws them (sub_0040df90, slots 4 to 6)
    put(CMND.panel.x, CMND.panel.y, this._cmndRect('panel'));
    for (const k of ['system', 'reset']) {
      const col = this._cmndCol(c.buttons[k]);
      put(CMND.panel.x + CMND[k].x, CMND.panel.y + col * CMND.panel.h + CMND[k].y, this._cmndRect(k));
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- clock

  _tick(now) {
    this._raf = requestAnimationFrame((t) => this._tick(t));
    let dt = now - this._last;
    this._last = now;
    if (dt > 250) dt = 250;
    if (this.mode === 'game' && !this.paused) {
      this._acc += dt;
      let n = 0;
      while (this._acc >= FRAME_MS && n < MAX_STEPS_PER_PAINT) {
        this.step();
        this._cmndStep();
        this._menuStep();
        this._acc -= FRAME_MS;
        n++;
      }
      if (n === MAX_STEPS_PER_PAINT) this._acc = 0;
    }
    this._paint(now);
  }

  // ---------------------------------------------------------------- painting

  _paint(now) {
    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW_W, WIN_H);
    if (this.mode === 'title') {
      this._paintTitle(ctx, now);
      return;
    }

    this._paintLayer(ctx, this.bg);
    this._paintSel(ctx);
    this._paintSprite(ctx);
    this._paintFilm(ctx);
    this._paintEvent(ctx);
    for (let i = 0; i < 4; i++) this._paintLayer(ctx, this.bg02[i]);
    for (let i = 4; i < 10; i++) this._paintLayer(ctx, this.bg02[i]);

    // the cover over the band: a black quad 1040 x 128 whose top edge is one row inside the picture (sub_0040e3f0)
    if (!this.coverHidden) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, PIC_H - 1, VIEW_W, WIN_H - PIC_H + 1);
    }

    this._paintCmnd(ctx);
    this._paintMenu(ctx);
    this._paintFaces(ctx);
    this._paintSubtitle(ctx);
  }

  _paintPic(ctx, pic, alpha) {
    if (alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, alpha);
    if (pic.solid) {
      ctx.fillStyle = pic.solid === 'white' ? '#fff' : '#000';
      ctx.fillRect(0, 0, VIEW_W, PIC_H);
    } else if (pic.img) {
      const w = pic.w * pic.scale;
      const h = pic.h * pic.scale;
      ctx.drawImage(pic.img, 0, PIC_H - h, w, h); // pictures stand on the bottom edge of the picture area
    }
    ctx.globalAlpha = 1;
  }

  _paintLayer(ctx, layer) {
    if (layer.cur.drawn) this._paintPic(ctx, layer.cur.pic, layer.cur.alpha / 255);
    if (layer.old.drawn) this._paintPic(ctx, layer.old.pic, layer.old.alpha / 255);
  }

  _paintSel(ctx) {
    const sh = this.sel.shown;
    if (!sh) return;
    const pic = this.sel.pics[sh.idx];
    if (!pic || !pic.img) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, PIC_H);
    ctx.clip();
    ctx.drawImage(pic.img, -sh.x, -sh.y, pic.w * pic.scale, pic.h * pic.scale);
    ctx.restore();
  }

  _paintSprite(ctx) {
    const sp = this.sprite;
    if (!sp.exists || !sp.drawFlag || sp.disabled) return;
    for (const l of sp.layers) {
      if (!l.pic || !l.pic.img || !l.visible) continue;
      const x = l.x + (l.orbit ? l.orbit.ox : 0);
      const y = l.y + (l.orbit ? l.orbit.oy : 0);
      ctx.globalCompositeOperation = l.additive ? 'lighter' : 'source-over';
      ctx.drawImage(l.pic.img, x, y, l.pic.w * sp.scale, l.pic.h * sp.scale);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  _paintFilm(ctx) {
    for (const { zdf, index, dy } of this.filmDrawList()) {
      const img = zdf.frames[index];
      if (!img) continue;
      const s = zdf.scale;
      ctx.drawImage(img, zdf.xo * s, zdf.yo * s + (dy || 0), zdf.w * s, zdf.h * s);
    }
  }

  _paintEvent(ctx) {
    const ev = this.event;
    if (!ev.visible) return;
    const g = this.eventGeometry();
    if (!g) return;
    if (g.frame && ev.frame.drawn && ev.frame.pic.img) {
      ctx.globalAlpha = ev.frame.alpha / 255;
      ctx.drawImage(ev.frame.pic.img, g.frame.x, g.frame.y, g.frame.w, g.frame.h);
    }
    if (ev.quad.drawn && ev.quad.pic.img) {
      ctx.globalAlpha = ev.quad.alpha / 255;
      ctx.drawImage(ev.quad.pic.img, g.x, g.y, g.w, g.h);
    }
    ctx.globalAlpha = 1;
  }

  _paintFaces(ctx) {
    const v = this.faceScale;
    for (const f of this.faces) {
      if (!f || f.placed === false) continue;
      // Both kinds of face are drawn at the same scale; a pixel belongs to a piece when its centre does,
      // which is what rounding up does here. Frame first, then the picture; a face whose picture could
      // not be read shows its frame alone.
      const at = FACE_FRAME_AT[f.mode] || FACE_FRAME_AT[1];
      if (f.frame && f.frame.img) {
        ctx.drawImage(f.frame.img, Math.ceil(f.x - at.x * v), Math.ceil(f.y - at.y * v), f.frame.w * v, f.frame.h * v);
      }
      // every face set shows the same 160 x 180 picture, whatever its resolution
      if (f.pic && f.pic.img) ctx.drawImage(f.pic.img, Math.ceil(f.x), Math.ceil(f.y), 160 * v, 180 * v);
    }
  }

  _paintSubtitle(ctx) {
    const g = this.subtitleGeometry();
    if (g && this.subtitle.img) ctx.drawImage(this.subtitle.img, g.x, g.y, g.w, g.h);
    const t = this.subtitleText;
    if (!t) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    if (t.main) {
      // same band as the bitmap: bottom edge 56 px above the bottom of the window
      ctx.font = SUB_FONT;
      ctx.textBaseline = 'bottom';
      const lines = wrapText(ctx, t.main, VIEW_W - 40);
      lines.slice(0, 2).reverse().forEach((line, i) => ctx.fillText(line, VIEW_W / 2, WIN_H - 56 - i * 30));
    }
    if (t.secondary) {
      ctx.font = SUB_FONT_SMALL;
      ctx.textBaseline = 'top';
      ctx.globalAlpha = 0.8;
      ctx.fillText(wrapText(ctx, t.secondary, VIEW_W - 40)[0] || '', VIEW_W / 2, WIN_H - 50);
    }
    ctx.restore();
  }

  _paintMenu(ctx) {
    const m = this.menu;
    if (!m) return;
    const atlas = m.atlas;
    if (atlas === undefined) {
      m.atlas = null;
      this._fetchBitmap('/api/img/select1?arc=frame').then((b) => { if (this.menu === m) m.atlas = b ? b.img : null; m.atlasTried = true; });
    }
    const g = m.geom || (m.geom = this._menuGeometry(m));
    const n = g.n;
    const art = m.atlas ? this._menuArt(m.atlas) : null;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    // The frame's bottom row sits half a pixel higher than the rows above it (sub_004121c0), which puts it
    // on whole pixel rows.
    if (art) {
      if (!g.panel) g.panel = this._menuPanel(g, art);
      const H = MENU.rowH;
      const seam = g.y + (n + 1) * H;
      this._menuDraw(ctx, g.panel, MENU.cols, g.x, g.y + 0.5, 0, (n + 1) * H, g.y + 1, seam);
      this._menuDraw(ctx, g.panel, MENU.cols, g.x, seam, (n + 1) * H, H, seam, seam + H);
    } else if (m.atlasTried) {
      ctx.fillStyle = 'rgba(30, 30, 30, 0.92)';
      ctx.fillRect(g.x, g.y, g.w, g.h);
    }

    ctx.font = MENU_FONT;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const wide = MENU.cell / MENU.fontPx;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${-1 / wide}px`;
    for (let i = 0; i < n; i++) {
      const top = g.textTops[i];
      ctx.save();
      ctx.translate(g.textX + 0.5, top + 0.5 + MENU.ascent);
      ctx.scale(wide * MENU.squeeze, 1);
      ctx.fillText(m.items[i], 0, 0);
      ctx.restore();
      // only the row under the pointer, or the chosen one, carries a bar; it is drawn after the row's own
      // text (sub_00413b00)
      const bar = m.chosen >= 0 ? (i === m.chosen ? (m.lit ? 1 : 0) : -1) : (i === m.hover ? 0 : -1);
      if (bar >= 0 && art) {
        const y = top - MENU.barUp;
        this._menuDraw(ctx, this._menuBar(g, bar, art), MENU.barCols, g.x, y + 0.5, 0, MENU.barH, y, y + MENU.barH + 1);
      }
    }
    ctx.restore();
  }

  // The title screen is still the port's own arrangement of the original's title pictures.
  _paintTitle(ctx, now) {
    const a = this.titleAssets;
    if (!a) return;
    const grad = ctx.createLinearGradient(0, 0, 0, WIN_H);
    grad.addColorStop(0, '#0d1a33');
    grad.addColorStop(1, '#090e1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, WIN_H);

    if (a.sky) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.translate(VIEW_W / 2, WIN_H / 2);
      ctx.rotate(now * 0.00004);
      ctx.drawImage(a.sky, -VIEW_W * 0.65, -VIEW_W * 0.65, VIEW_W * 1.3, VIEW_W * 1.3);
      ctx.restore();
    }
    if (a.bg) ctx.drawImage(a.bg, 0, 0, a.bg.width, a.bg.height, 0, (WIN_H - 768) / 2, VIEW_W, 768);
    if (a.ring) {
      ctx.save();
      ctx.globalAlpha = 0.32;
      ctx.translate(VIEW_W * 0.5, WIN_H * 0.44);
      ctx.rotate(-now * 0.00018);
      ctx.drawImage(a.ring, -320, -320, 640, 640);
      ctx.restore();
    }
    if (a.logo1) {
      const w = 640;
      const h = (a.logo1.height / a.logo1.width) * w;
      ctx.drawImage(a.logo1, (VIEW_W - w) / 2, 60, w, h);
    }
    if (a.logo2) {
      const w = 220;
      const h = (a.logo2.height / a.logo2.width) * w;
      ctx.drawImage(a.logo2, VIEW_W / 2 + 120, 212, w, h);
    }
    if (a.copy) {
      ctx.save();
      ctx.globalAlpha = 0.78;
      ctx.drawImage(a.copy, (VIEW_W - a.copy.width * 0.78) / 2, WIN_H - 134, a.copy.width * 0.78, a.copy.height * 0.78);
      ctx.restore();
    }
  }

  /** Thumbnail of the picture area for the save list. */
  captureThumbnail() {
    try {
      const off = document.createElement('canvas');
      off.width = 256;
      off.height = 138;
      off.getContext('2d').drawImage(this.canvas, 0, 0, VIEW_W, PIC_H, 0, 0, off.width, off.height);
      return off.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  }
}

// The original asks Windows for the font its settings file names (`FONTNAME=System` as installed) in a
// Japanese TrueType face; published screenshots show a gothic face.
const MENU_FONT = '28px "MS Gothic", "Osaka-Mono", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
const SUB_FONT = '26px "MS Gothic", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
const SUB_FONT_SMALL = '16px "MS Gothic", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';

function wrapText(ctx, text, maxWidth) {
  const out = [];
  let line = '';
  for (const ch of String(text)) {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      out.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) out.push(line);
  return out;
}
