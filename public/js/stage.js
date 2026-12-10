/**
 * Browser renderer for the frame-stepped layer model in stage-core.js.
 *
 * The canvas is the original's window, 1024 x 666: the picture area is the top 554 rows and the band under
 * it holds the subtitle. Every animation frame this steps the model in fixed 14 ms frames and then paints
 * the layers in the order of the original's frame composer (sub_00442ba0).
 *
 * The original draws every picture as a textured quad through Direct3D 9, which counts a pixel's centre as
 * its coordinate: a picture shown at its own size at whole coordinates is sampled between its texels and
 * comes out half a pixel soft and half a pixel right of and below where a canvas would put it. `_drawQuad`
 * reproduces that for every flat picture; the layers the title screen tilts are drawn with WebGL.
 */
import { StageCore, FRAME_MS, VIEW_W, PIC_H, WIN_H, LINE_BITMAP_H, PICTURE_SET } from './stage-core.js';
import { fontFamily, fontWeight, JAPANESE } from './fonts.js';
import { QuadGL, M } from './gl-quads.js';
import { camera, layerWorld, LOGO_AT, BG03_NAMES } from './title-layers.js';
import { Select02 } from './panel-select02.js';
import { SavePanel } from './panel-save.js';
import { AlbumPanel } from './panel-album.js';
import { PausePanel } from './panel-pause.js';
import { pictureName, letters, letter } from './lettering.js';
import { andMask } from './and-mask.js';
import { TITLE_NAMES } from './title-logo.js';
import { DecodedCache } from './decoded-cache.js';
import { at, archiveOf, tierOf } from './site.js';
import { layoutPoint, layoutRect } from './orientation.js';

const MAX_STEPS_PER_PAINT = 18;  // a quarter of a second of catching up, then time is dropped
// Decoded pictures and films kept, in bytes (decoded-cache.js): about 70 of the largest pictures, and many more
// of the usual 1024 x 554 ones, faces and lines
const DECODED_BUDGET = 512 * 2 ** 20;
const bitmapBytes = (b) => b.w * b.h * 4;
/** A fetch answered with this status may be answered properly the next time (a 404 will not be). */
const passingStatus = (status) => status >= 500 || status === 408 || status === 429;
const filmBytes = (f) => f.frames.reduce((n, fr) => n + (fr ? fr.width * fr.height * 4 : 0), 0);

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
  fingerPad: 20,      // the port's: a finger still picks a row this far left or right of it (and above the first, below the last)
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
  // The port's: where a finger still takes SYSTEM and RESET, which are 54 and 46 px across (about 30 and 26
  // on a phone): SYSTEM the panel's left part under its plate, RESET its right part under the lamps.
  fingerZone: {
    system: { x: 850, y: 4, w: 80, h: 128 },
    reset: { x: 930, y: 44, w: 70, h: 88 },
  },
};

export class StageRenderer extends StageCore {
  /**
   * `canvas` is the game's window. `sceneCanvas`, when the page has one, lies under it and takes the picture
   * alone in the wide layout (see `wide`).
   */
  constructor(canvas, sceneCanvas = null) {
    super({ loader: (kind, name, extra) => this._load(kind, name, extra) });
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sceneCanvas = sceneCanvas;
    this.sceneCtx = sceneCanvas ? sceneCanvas.getContext('2d') : null;
    // The wide layout is the port's own. The original shows the picture with a black band under it for the
    // line, the faces above the band and the menus in it. In the wide layout the picture is drawn as large
    // as the browser window allows, and the band's things are lifted so that the band lies over the
    // picture's bottom rows. It applies while the band's cover is on; the screens that fill the whole
    // window (title, settings, album, staff roll) are drawn as ever.
    this.wide = false;
    this._split = false;       // this frame is drawn in two parts: the picture below, everything else above
    this._lift = 0;            // rows the band's things are lifted by
    this._edges = new WeakMap(); // a line's picture -> the dark edge it gets over the picture
    // pictures by URL -> Promise<{ img, w, h, arc } | null>, films by _filmKey -> Promise<film | null>
    this._decoded = new DecodedCache(DECODED_BUDGET);

    this._gl = undefined;      // WebGL canvas for the tilted layers, made when first needed
    this._cam = camera(WIN_H);
    this._solids = new Map();
    this.albumSeenIndex = () => false;

    this.lang = 'en';          // set by the page: pictures with Japanese lettering are lettered in English
    // Set by the page: the player points with a finger (a touch screen) rather than a mouse. A finger is broad
    // and hides what it touches, so the smallest buttons answer a little round their edges then, the album's
    // close box is drawn larger and the pause panel's tab stays out. With a mouse nothing of that changes.
    this.finger = false;
    // what the three panel widgets get from the stage
    const stage = this;
    const host = {
      loadArt: (name) => stage._fetchBitmap(`/api/img/${encodeURIComponent(name)}?arc=frame`).then((b) => (b ? b.img : null)),
      loadPic: (name) => stage._pic(name),
      drawQuad: (ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, cell) => stage._drawQuad(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, cell),
      seen: (index) => stage.albumSeenIndex(index),
      // the largest picture set that holds a picture (2, 1, 0) or -1: the album's captions name its size
      picTier: (name) => tierOf(name),
      get mouse() { return stage._mouse; },
      get lang() { return stage.lang; },
      get finger() { return stage.finger; },
      font: JP_FONT,
    };
    this.select02 = new Select02(host);
    this.savePanel = new SavePanel(host);
    this.album = new AlbumPanel(host);
    // the port's pause panel: it is stepped while the game stands still, and drawn over everything
    this.pause = new PausePanel({
      loadArt: host.loadArt,
      drawQuad: host.drawQuad,
      loadLine: (url) => stage._fetchBitmap(url).then((b) => (b ? b.img : null)),
      get mouse() { return stage._mouse; },
      get lang() { return stage.lang; },
      get finger() { return stage.finger; },
      topInset: 0,
      viewW: VIEW_W,
    });
    this.onPauseTab = null;
    this._busy = { save: false, album: false };
    this.onFsystem = (n) => this._fsystemUi(n);

    this.subtitleText = null;  // { main, secondary } when the line is shown as text instead of a bitmap
    this._subToken = 0;
    this._family = null;       // the faces of the Font setting; null: the original's own lettering
    this._fontKey = 'original';

    this.menu = null;          // open choice window
    this.cmnd = null;          // command menu on screen
    this._mouse = { x: -1, y: -1 };
    // the pointer is followed over the whole frame: the enlarged picture is wider than the game's window
    const frame = canvas.parentElement || canvas;
    this._frame = frame;
    frame.addEventListener('mousemove', (e) => { this._mouse = this._toCanvas(e); });
    frame.addEventListener('mousedown', (e) => { this._mouse = this._toCanvas(e); });
    frame.addEventListener('mouseleave', () => { this._mouse = { x: -1, y: -1 }; });
    if (sceneCanvas && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this._layout()).observe(frame);

    this._last = performance.now();
    this._acc = 0;
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  // ---------------------------------------------------------------- pictures from the server

  /** The page's language: the panels' pictures with Japanese lettering are asked for again. */
  setLanguage(lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    this.select02.relang();
    this.album.relang();
    this.savePanel.relang();
    this.pause.relang();
    this._relangLogo();
    // the exploration menu on screen (or on its way) is lettered anew; one not yet asked for will be
    if (this.cmnd && this.cmnd.atlas !== undefined) this._fetchCmndAtlas(this.cmnd);
  }

  /** The exploration menu's picture, lettered in the language of the moment, for the menu `c`. */
  _fetchCmndAtlas(c) {
    const lang = this.lang; // L pressed again before it is ready: the last language counts
    this._fetchBitmap('/api/img/cmnd1?arc=frame').then((b) => {
      if (this.cmnd !== c || this.lang !== lang) return;
      if (b) { c.atlas = b.img; return; }
      // It did not come. A menu that has a picture keeps it; one with none asks again a second later, when
      // _paintCmnd finds it not asked for.
      if (!c.atlas) setTimeout(() => { if (this.cmnd === c && !c.atlas) c.atlas = undefined; }, 1000);
    });
  }

  /** The title logo on screen is lettered in the new language: its layers get the picture lettered anew. */
  _relangLogo() {
    for (const layer of this.bg02) {
      for (const q of [layer.cur, layer.old]) {
        const pic = q.pic;
        if (!pic || !TITLE_NAMES.has(pic.key)) continue;
        const lang = this.lang; // held down, L switches again before a picture is ready: the last one counts
        this._load('img', pic.name, pic.mask ? { mask: pic.mask } : {}).then((b) => {
          if (b && q.pic === pic && this.lang === lang) pic.img = b.img;
        });
      }
    }
  }

  /** A picture as a bitmap: with its AND mask laid over it when it has one (`mask`, a picture's name). */
  _bitmapKey(url, mask = null) {
    const lettered = letters(pictureName(url), this.lang);
    return `${url}${mask ? `#mask=${mask.toLowerCase()}` : ''}${lettered ? `#${this.lang}` : ''}`;
  }

  _fetchBitmap(url, mask = null) {
    const name = pictureName(url);
    const lang = this.lang;
    const lettered = letters(name, lang);
    const key = this._bitmapKey(url, mask);
    let p = this._decoded.get(key);
    if (p) return p;
    let passing = false; // it failed in a way that may not happen again: no answer, a server's error, a bad download
    p = (async () => {
      try {
        const res = await fetch(at(url));
        if (!res.ok) {
          passing = passingStatus(res.status);
          return null;
        }
        const arc = archiveOf(res);
        // straight alpha, so that the same picture can be a WebGL texture
        let img = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
        if (mask) img = await withMask(img, mask, arc);
        if (lettered) img = await letter(name, img, lang);
        return { img, w: img.width, h: img.height, arc };
      } catch {
        passing = true;
        return null;
      }
    })();
    this._decoded.set(key, p, bitmapBytes);
    // A picture that is not there stays known as missing. One that only failed to come is not kept, so
    // whoever wants it next asks again: the scene, a choice window, a panel.
    p.then((v) => { if (!v && passing && this._decoded.peek(key) === p) this._decoded.delete(key); });
    return p;
  }

  /** The loader stage-core asks for pictures. Each call returns its own object: the core sets `scale` on it. */
  async _load(kind, name, extra = {}) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    if (this.onLoad) this.onLoad(kind, clean, extra); // the page's prefetcher: the scene has got this far
    return this._get(kind, clean, extra);
  }

  async _get(kind, clean, extra = {}) {
    if (kind === 'film') return this._loadFilm(clean);
    const b = await this._fetchBitmap(this._pictureUrl(kind, clean, extra), kind === 'face' ? null : extra.mask || null);
    if (!b) return null;
    return { key: clean.toLowerCase(), name: clean, mask: extra.mask || null, w: b.w, h: b.h, arc: b.arc, img: b.img };
  }

  _pictureUrl(kind, clean, extra = {}) {
    if (kind === 'face') return `/api/face/${encodeURIComponent(clean)}`;
    const q = new URLSearchParams();
    if (extra.arc) q.set('arc', extra.arc);
    if (extra.only) q.set('only', '1');
    else q.set('set', String(PICTURE_SET));
    return `/api/img/${encodeURIComponent(clean)}?${q}`;
  }

  /**
   * A picture, face or film fetched and decoded ahead of the scene that shows it (prefetch.js), into the
   * cache the scene reads. One that could not be fetched is not left there: the scene tries again itself.
   */
  async prefetch(kind, name, extra = {}) {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (await this._get(kind, clean, extra)) return;
    if (kind === 'film') this._forget(this._filmKey(clean));
    else this._forget(this._bitmapKey(this._pictureUrl(kind, clean, extra), kind === 'face' ? null : extra.mask || null));
  }

  /** A line's picture fetched ahead of its line. */
  async prefetchLine(url) {
    if (!(await this._fetchBitmap(url))) this._forget(this._bitmapKey(url));
  }

  _forget(key) {
    const p = this._decoded.peek(key);
    if (p) p.then((v) => { if (!v && this._decoded.peek(key) === p) this._decoded.delete(key); });
  }

  // apart from the pictures' keys, which are URLs
  _filmKey(name) { return `film:${PICTURE_SET}:${name.toLowerCase()}`; }

  _loadFilm(name) {
    const set = PICTURE_SET;
    const key = this._filmKey(name);
    let p = this._decoded.get(key);
    if (!p) {
      let passing = false; // as for a picture
      p = (async () => {
        try {
          const res = await fetch(at(`/api/zdf/${encodeURIComponent(name)}/meta?set=${set}`));
          if (!res.ok) {
            passing = passingStatus(res.status);
            return null;
          }
          const m = await res.json();
          const frames = await Promise.all(Array.from({ length: m.numFrames }, async (_, i) => {
            const b = await this._fetchFrame(`/api/zdf/${encodeURIComponent(name)}/frame/${i}?set=${set}`);
            return b;
          }));
          return { key: name.toLowerCase(), name, w: m.width, h: m.height, xo: m.xo, yo: m.yo, arc: m.archive, numFrames: m.numFrames, frames };
        } catch {
          passing = true;
          return null;
        }
      })();
      this._decoded.set(key, p, filmBytes);
      // A film that did not come, or came with frames missing, is not kept. Whoever asked gets what came
      // (it plays past a missing frame); the next to ask fetches it again, and the frames that did come
      // are in the browser's own cache by then.
      p.then((f) => {
        const holes = !!f && f.frames.some((fr) => !fr);
        if ((holes || (!f && passing)) && this._decoded.peek(key) === p) this._decoded.delete(key);
      });
    }
    return p.then((f) => (f ? { ...f } : null));
  }

  async _fetchFrame(url) {
    try {
      const res = await fetch(at(url));
      if (!res.ok) return null;
      return await createImageBitmap(await res.blob());
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- panels and the title's menu

  select02Open(labels, opts) { return this.select02.open(labels, opts); }
  select02Relabel(labels) { this.select02.setLabels(labels); }
  select02Locate(x, y) { this.select02.locate(x, y); }
  select02Style(a, b, c) { this.select02.setStyle(a, b, c); }
  select02Message(name) { return this.select02.message(name); }

  savePanelHeaders(map) { this.savePanel.setHeaders(map || {}); }
  savePanelOpen(isTitle) { return this.savePanel.open(!!isTitle); }
  savePanelClose() { return this.savePanel.close(); }

  async savePanelSelect() {
    this._busy.save = true;
    try { return await this.savePanel.select(); } finally { this._busy.save = false; }
  }

  async albumSelect() {
    this._busy.album = true;
    try { return await this.album.select(); } finally { this._busy.album = false; }
  }

  /** The part of `FSystem n` that concerns the panels: free them, fetch their pictures ahead, hide the album. */
  async _fsystemUi(n) {
    if (n === 1) {
      this.savePanel.free();
      this.album.free();
    } else if (n === 2) {
      // the title script asks for this so that its screen opens smoothly; the title's own pictures are
      // fetched here too, so that its layers all start in the same frame as they do in the original
      const names = ['BG02wa', 'BG02', 'BG02sky1', 'BG02tl01', 'BG02tl02'];
      await Promise.all([
        this.savePanel.preload(), this.album.preload(), this.select02.preload(),
        ...names.map((name) => this._pic(name)),
        this._pic('BG02COPY', { arc: 'bg02' }),
        ...BG03_NAMES.filter((name) => this.albumSeen(name)).concat(BG03_NAMES[0]).map((name) => this._bg03Pic(name)),
      ]);
    } else if (n === 4) {
      this.album.setHidden(true);
    } else if (n === 5) {
      this.album.setHidden(false);
    } else if (n === 6) {
      this.savePanel.free();
    } else if (n === 7) {
      await this.savePanel.preload();
    }
  }

  /** Everything that waits for the player is dropped (the port's chapter jump, quick load, return to title). */
  abortUi() {
    this.closeMenu();
    this.closeCmnd();
    this.select02.abort();
    this.savePanel.abort();
    this.album.abort();
    this._busy.save = false;
    this._busy.album = false;
  }

  // ---------------------------------------------------------------- the pointer

  /**
   * A mouse button went down on the game window. Returns true when something on screen took it; otherwise
   * the click is the script's (it ends a wait or moves a line on).
   */
  pointerDown(ev) {
    this._mouse = this._toCanvas(ev);
    const b = ev.button;
    if (this.pause.visible) { this.pause.pointerDown(b); return true; }
    if (b === 0 && this.pause.tabHit()) {
      if (this.onPauseTab) this.onPauseTab();
      return true;
    }
    if (b === 0 && this.pause.fingerAtTab()) return true; // a finger's first tap there brings the tab down
    if (b !== 0 && b !== 2) {
      // the middle button means something to the album's picture view only
      if (this._busy.album || this.album.previewing) this.album.pointerDown(b);
      return true;
    }
    if (this.menu) return this.menuClick(ev, b === 2);
    if (this.select02.active) { this.select02.pointerDown(b); return true; }
    if (this._busy.album || this.album.previewing) { this.album.pointerDown(b); return true; }
    if (this._busy.save) { this.savePanel.pointerDown(b); return true; }
    if (this.cmndActive) {
      if (b === 0) this.cmndClick(ev);
      return true;
    }
    return false;
  }

  /**
   * A finger set off where `ev` is and moved. When it set off on something a drag moves (a gauge, a scroll
   * bar's thumb), that is pressed and held at once, as a mouse with its button down would hold it, and the
   * answer is true; pointTo moves it then, and pointerUp lets go. The panels are asked in the order a press is.
   * `still`: the finger was held without moving. What a held button means also counts then (a scroll bar's
   * arrow or track, which go on scrolling while held), as it does not for a stroke, which moves the list.
   */
  holdAt(ev, still = false) {
    this._mouse = this._toCanvas(ev);
    if (this.pause.visible) return this.pause.holdsAt(still) && this.pause.pointerDown(0);
    if (this.menu) return false;
    if (this.select02.active) return this.select02.holdsAt() && this.select02.pointerDown(0);
    if (this._busy.album || this.album.previewing) return false;
    if (this._busy.save && this.savePanel.holdsAt(still)) {
      this.savePanel.hold(); // not left to the next frame: the finger may be off the thumb by then
      return true;
    }
    return false;
  }

  /**
   * True when something on screen answers the right button, the game's "back": a finger held still is a right
   * click only then. With nothing up, a right click moves the line on, as a tap does.
   */
  get takesBack() {
    // the exploration menu takes the left button only
    return this.pause.visible || !!this.menu || this.select02.active || this._busy.album || this._busy.save || this.album.previewing;
  }

  /** The album's picture is up: a finger's stroke moves it. */
  get pans() {
    return this.album.previewing;
  }

  /** A finger moved the album's picture by (dx, dy) of the window's pixels, right and down. */
  touchPan(dx, dy) {
    if (this.album.previewing) this.album.touchPan(dx, dy);
  }

  /** Two fingers pinched: `dir` is a turn of the wheel (1 up, nearer; -1 down), about the point `ev`. */
  pinch(dir, ev) {
    if (this.album.previewing) this.album.zoomAt(dir, this._toCanvas(ev));
  }

  /**
   * A finger's stroke on a list: `dy` of the game window's pixels up since the last (`fresh` at its start),
   * which bring the list's later rows up. Lists the wheel scrolls take it; true when one did.
   */
  touchScroll(dy, fresh) {
    if (this.pause.visible) return this.pause.touchScroll(dy, fresh) !== false;
    if (this.menu || this.select02.active) return false;
    if (this._busy.save) return this.savePanel.touchScroll(dy, fresh) !== false;
    return false;
  }

  /** The pointer is where `ev` is: a finger moving makes no mouse events. */
  pointTo(ev) {
    this._mouse = this._toCanvas(ev);
  }

  pointerUp(ev) {
    const b = ev.button;
    this.pause.pointerUp(b);
    this.select02.pointerUp(b);
    if (this._busy.album) this.album.pointerUp(b);
    // the panel must hear of every release while it is up, or a held scroll bar never lets go
    if (this.savePanel.visible) this.savePanel.pointerUp(b);
  }

  /**
   * Esc as a right click, the game's own "back": on the save panel wherever it is up (its RETURN, or "no" in a
   * question over it), and on whatever waits for the pointer when `menus` is set (the title, its settings and
   * album). True when the key was taken; the pause panel is left to the caller.
   */
  escapeKey(menus) {
    if (this.pause.visible) return false;
    if (!menus && !this.savePanel.visible) return false;
    if (this.menu) this.menuClick(null, true);
    else if (this.select02.active) this.select02.pointerDown(2);
    else if (this._busy.album || this.album.previewing) this.album.pointerDown(2);
    else if (this._busy.save) this.savePanel.pointerDown(2);
    return true; // nothing that answers a right click, or a panel still sliding: the key does nothing
  }

  /** The wheel scrolls the save list and zooms the album's picture; nothing else uses it. */
  wheel(ev) {
    // in pixels, though a browser counts it in lines or pages (the flowchart goes by how far it turned)
    if (this.pause.visible) return this.pause.wheel(ev.deltaY * (ev.deltaMode === 1 ? 40 : ev.deltaMode === 2 ? 800 : 1)) !== false;
    if (this.menu || this.select02.active) return false;
    if (this._busy.album || this.album.previewing) return this.album.wheel(ev.deltaY) !== false;
    if (this._busy.save) return this.savePanel.wheel(ev.deltaY) !== false;
    return false;
  }

  /** True while a menu or a panel of the game is waiting for the pointer. */
  get uiActive() {
    return this.pause.visible || !!this.menu || this.select02.active || this._busy.album || this._busy.save || this.cmndActive;
  }

  /** A scene entered from the title or the chapter list starts from what the title script leaves behind. */
  clearAllGameplayLayers() {
    this.resetScene();
    this.clearSubtitle();
    this.abortUi();
  }

  /** The state the program starts in (the port's return to the title). */
  resetAll() {
    super.resetAll();
    this.clearSubtitle();
    this.abortUi();
    this.savePanel.free();
    this.album.free();
  }

  setPaused(flag) { this.paused = !!flag; }

  // ---------------------------------------------------------------- font

  /** The Font setting (fonts.js): the line, the Japanese line and the choice windows are lettered in it. */
  setFont(key) {
    const family = fontFamily(key);
    if (family === this._family) return;
    this._family = family;
    this._fontKey = family ? key : 'original';
    if (this.menu) this.menu.geom = null;   // the window is as wide as its widest text
    const t = this.subtitleText;
    if (t && t.main) this.showSubtitleText(t.main, t.secondary);
  }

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

  /**
   * A line drawn as text where its picture would be: the Japanese script text, and with a font other than the
   * original's the English, Russian and Spanish lines as well.
   */
  showSubtitleText(main, secondary = '') {
    this._subToken++;
    this._subLoading = false;
    this.setSubtitle(null);
    const t = { main: String(main || ''), secondary: String(secondary || ''), lay: null };
    if (t.main && this._family) t.lay = this._letterLine(t.main);
    // it counts as a line picture for the faces above it: one of one row, or of two
    if (t.main) this.subtitleSeenH = t.lay ? t.lay.seenH : LINE_BITMAP_H;
    this.subtitleText = t;
  }

  /**
   * A line in the Font setting's face, set as the game's pictures set it: white letters at the size the
   * pictures show theirs, one row or two broken between words, and the row as high as a picture of one row
   * or of two (44 or 65 px, shown 1.3 times as large). A line too long for two rows is set smaller.
   */
  _letterLine(text) {
    const L = LINE_TEXT;
    const ctx = this.ctx;
    ctx.save();
    let lay = null;
    const from = JAPANESE.test(text) ? L.jaPx : L.px;
    const weight = fontWeight(this._fontKey, text);
    for (let px = from; px >= L.minPx; px--) {
      ctx.font = `${weight} ${px}px ${this._family}`;
      const rows = wrapWords(ctx, text, L.maxW);
      // at the smallest size, what does not fit in two rows goes into the second, narrowed when drawn
      const two = rows.length > 2 ? [rows[0], rows.slice(1).join(JAPANESE.test(text) ? '' : ' ')] : rows;
      lay = { px, weight, pitch: L.pitch * px / L.px, rows: two, seenH: rows.length > 1 ? L.twoRowsH : LINE_BITMAP_H };
      if (rows.length <= 2) break;
    }
    ctx.restore();
    return lay;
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
    const r = layoutRect(this.canvas);
    if (!r.width || !r.height) return { x: -1, y: -1 };
    const p = layoutPoint(ev.clientX, ev.clientY); // the game may be turned on a phone (orientation.js)
    return { x: ((p.x - r.left) / r.width) * VIEW_W, y: ((p.y - r.top) / r.height) * WIN_H };
  }

  /** Where a pointer event is in the game window's pixels (it may be outside them). */
  gamePoint(ev) {
    return this._toCanvas(ev);
  }

  /** The pointer as the band's things see it: they are drawn `_lift` rows above their places. */
  _bandMouse() {
    return { x: this._mouse.x, y: this._mouse.y + this._lift };
  }

  /**
   * The wide layout's arithmetic. The game's window keeps its place and size on the page. The picture's
   * canvas is enlarged until the picture (the rows above the band's cover) is as wide as the frame or as
   * high, and stands so that its bottom edge is where the lifted band ends; the lift is half of what the
   * enlarged picture leaves of the window's height, so the picture is in the middle.
   */
  _layout() {
    const sc = this.sceneCanvas;
    if (!sc) return;
    sc.style.display = this._split ? 'block' : 'none';
    this._lift = 0;
    if (!this._split) return;
    const frame = layoutRect(this._frame);
    const win = layoutRect(this.canvas);
    if (!frame.width || !frame.height || !win.width) return;
    const rows = PIC_H - 1;                                  // the cover's top edge is one row inside the picture
    const su = win.width / VIEW_W;
    const sp = Math.max(su, Math.min(frame.width / VIEW_W, frame.height / rows));
    const lift = Math.max(0, Math.round((WIN_H - rows * sp / su) / 2));
    this._lift = lift;
    sc.style.width = `${VIEW_W * sp}px`;
    sc.style.height = `${WIN_H * sp}px`;
    sc.style.left = `${(frame.width - VIEW_W * sp) / 2}px`;
    sc.style.top = `${win.top - frame.top + (WIN_H - lift) * su - rows * sp}px`;
    sc.style.clipPath = `inset(0 0 ${(WIN_H - rows) * sp}px 0)`;
  }

  _menuGeometry(m) {
    const ctx = this.ctx;
    const n = m.items.length;
    const family = this._family;
    const C = MENU.cols;
    const x = MENU.originX;
    const textWeight = family ? fontWeight(this._fontKey, m.items.join('')) : 400;
    ctx.save();
    ctx.font = family ? `${textWeight} ${MENU_TEXT.px}px ${family}` : MENU_FONT;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // the width of the widest text as the original makes it, before it is squeezed
    let widest = 0;
    let textPx = MENU_TEXT.px;
    let textMaxW = 0;
    if (!family) {
      for (const s of m.items) {
        widest = Math.max(widest, ctx.measureText(s).width * (MENU.cell / MENU.fontPx) - Math.max(0, [...s].length - 1));
      }
    } else {
      // Text in the Font setting's face is not squeezed, so its width counts as that of a text that is, with
      // a little room more since the window grows a little slower than its text. The window does not pass the
      // right edge of the game window: a choice too long for it is set smaller, and at the smallest size
      // narrowed to fit.
      let measured = 0;
      for (const s of m.items) measured = Math.max(measured, ctx.measureText(s).width);
      const widestOf = (w) => (w + MENU_TEXT.pad) / MENU.squeeze;
      const tilesOf = (w) => Math.max(0, Math.ceil(Math.round(widestOf(w)) / MENU.unit) - MENU.wideFrom);
      const maxTiles = Math.floor((VIEW_W - MENU_TEXT.edge - x - (C.left.w + C.mid.w + C.right.w)) / C.tile.w);
      while (textPx > MENU_TEXT.minPx && tilesOf(measured * textPx / MENU_TEXT.px) > maxTiles) textPx--;
      const w = measured * textPx / MENU_TEXT.px;
      widest = widestOf(w);
      if (tilesOf(w) > maxTiles) {
        widest = (MENU.wideFrom + maxTiles) * MENU.unit;
        textMaxW = VIEW_W - MENU_TEXT.edge - (x + MENU.textLeft) - MENU_TEXT.pad;
      }
    }
    ctx.restore();
    const units = Math.ceil(Math.round(widest) / MENU.unit);
    const tiles = Math.max(0, units - MENU.wideFrom);
    const y = WIN_H - MENU.originUp - 2 * MENU.rowH - n * MENU.rowH;
    // the rows of text are 37 px apart, the last one a fixed distance above the window's bottom edge
    const base = Math.trunc((64 - 5 * n) / 2) + 8;
    const textTops = [];
    for (let i = 0; i < n; i++) textTops.push(WIN_H - MENU.originUp - base - 27 - MENU.pitch * (n - 1 - i));
    return {
      x, y, n, tiles, textPx, textMaxW, textWeight,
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
    const { x, y } = this._bandMouse();
    m.hover = -1;
    if (this.finger) {
      // A finger (the port's): a row's text and the room round it, the rows meeting halfway across the
      // gap between them, so that a touch between two rows still picks the nearer
      const pad = MENU.fingerPad;
      if (x < g.textX - pad || x >= g.textX + g.hoverW + 1 + pad) return;
      const gap = MENU.pitch - MENU.textH;
      for (let i = 0; i < g.n; i++) {
        const top = g.textTops[i] - Math.floor(gap / 2);
        if (y >= (i ? top : top - pad) && y < (i === g.n - 1 ? top + MENU.pitch + pad : top + MENU.pitch)) m.hover = i;
      }
      return;
    }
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
      // the picture goes on to the new menu; one still on its way, or that did not come, is asked for anew
      this.cmnd = { think, keys, buttons, hover: null, armed: true, pressed: null, resolve, atlas: old && old.atlas ? old.atlas : undefined };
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
    const { x, y } = this._bandMouse();
    const inside = (r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    for (const k of c.keys) {
      if (inside(this._cmndRect(k))) return k;
    }
    // A finger: SYSTEM and RESET, small buttons, take the rest of their panel too, SYSTEM its left part and
    // RESET its right, below the lamps. Only where no button is.
    if (this.finger) {
      const top = WIN_H - CMND.bottomUp - CMND.cell.h;
      for (const k of ['system', 'reset']) {
        const z = CMND.fingerZone[k];
        if (c.keys.includes(k) && inside({ x: CMND.left + z.x, y: top + z.y, w: z.w, h: z.h })) return k;
      }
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
      this._fetchCmndAtlas(c);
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
    this._acc += dt;
    let n = 0;
    while (this._acc >= FRAME_MS && n < MAX_STEPS_PER_PAINT) {
      if (!this.paused) {
        this.step();
        this._cmndStep();
        this.savePanel.step();
        this.album.step();
        this._menuStep();
        this.select02.step();
      }
      this.pause.step();   // the pause panel is what runs while the game stands still
      this._acc -= FRAME_MS;
      n++;
    }
    if (n === MAX_STEPS_PER_PAINT) this._acc = 0;
    // What is drawn changes with a step. A screen that refreshes more often than the 14 ms steps come
    // (90 Hz, 120 Hz) would be given the same picture again in between: those frames are left as they are.
    if (n > 0 || !this._painted) {
      this._painted = true;
      this._paint(now);
    }
  }

  // ---------------------------------------------------------------- painting

  _paint() {
    const top = this.ctx;
    // In the wide layout, while the band's cover is on, the picture goes to its own canvas, which the page
    // shows enlarged, and the game's window above it is left clear where nothing is drawn.
    const split = !!(this.wide && this.sceneCtx && !this.coverHidden);
    if (split !== this._split) {
      this._split = split;
      this._layout();
    }
    // the pause panel's flowchart takes the whole window: the enlarged picture round it goes too
    const covered = this.pause.covers;
    if (covered !== this._covered && this.sceneCanvas) {
      this._covered = covered;
      this.sceneCanvas.style.visibility = covered ? 'hidden' : '';
    }
    const ctx = split ? this.sceneCtx : top;
    top.globalAlpha = 1;
    top.globalCompositeOperation = 'source-over';
    top.imageSmoothingEnabled = true;
    if (split) top.clearRect(0, 0, VIEW_W, WIN_H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    const c = this.clearColor;
    ctx.fillStyle = `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    ctx.fillRect(0, 0, VIEW_W, WIN_H);

    // Every flat picture is nearer than every tilted one, so the tilted ones go down first whatever their
    // place in the original's order; among themselves the depth test of the WebGL canvas sorts them.
    this._paintDeep(ctx);

    this._paintLayer(ctx, this.bg);
    this._paintSel(ctx);
    this._paintSprite(ctx);
    this._paintFilm(ctx);
    this._paintEvent(ctx);
    for (let i = 0; i < 4; i++) this._paintFlat(ctx, i);
    // the title's copyright line belongs to bg03, which is drawn between the fourth and the fifth layer
    const copy = this.bg03.copyDrawn ? this.bg03.copy : null;
    if (copy && copy.img) this._drawQuad(ctx, copy.img, 0, 0, copy.w, copy.h, 312, WIN_H - 2 - copy.h, copy.w, copy.h);
    for (let i = 4; i < 10; i++) this._paintFlat(ctx, i);
    this._paintLogo(ctx);

    // the cover over the band: a black quad 1040 x 128 whose top edge is one row inside the picture
    // (sub_0040e3f0). In the wide layout the page cuts the picture's canvas off there instead.
    if (!this.coverHidden && !split) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, PIC_H - 1, VIEW_W, WIN_H - PIC_H + 1);
    }

    // the band's things (command menu, choice window, faces, line) are lifted in the wide layout; the
    // panels keep their places. The line stands lower in the lifted band than in the original's, near the
    // picture's bottom edge, and the faces above it come down with it.
    const lifted = (paint, drop = 0) => {
      const dy = (split ? drop : 0) - this._lift;
      if (!dy) { paint(); return; }
      top.save();
      top.translate(0, dy);
      paint();
      top.restore();
    };
    lifted(() => this._paintCmnd(top));
    this.savePanel.paint(top);
    this.album.paint(top);
    top.globalAlpha = 1;
    top.globalCompositeOperation = 'source-over';
    lifted(() => this._paintMenu(top));
    this.select02.paint(top);
    lifted(() => { this._paintFaces(top); this._paintSubtitle(top); }, LINE_DROP);
    this.pause.paint(top);
  }

  /**
   * One picture as Direct3D 9 puts it on screen: the source rectangle (sx, sy, sw, sh) of `img` on the
   * rectangle (x, y, w, h). A pixel belongs to the quad when its centre, which is its whole-number
   * coordinate, is inside; it shows the picture sampled at that point between the texels around it. At the
   * left and top edges that reaches one texel outside the rectangle: the neighbouring texel of the picture,
   * or the edge texel again where the picture ends. With `cell`, a cell of a sheet of controls, it does not:
   * the original's save panel shows nothing of the texels beside a lever's cell (the 4Gamer screenshots), and
   * the first column and row are the cell's own edge texels. The canvas state's alpha and blend mode apply.
   */
  _drawQuad(ctx, img, sx, sy, sw, sh, x, y, w, h, cell = false) {
    if (!img || !(sw > 0) || !(sh > 0) || !(w > 0) || !(h > 0)) return;
    const kx = w / sw;
    const ky = h / sh;
    const x0 = Math.ceil(x);
    const y0 = Math.ceil(y);
    const x1 = Math.ceil(x + w);
    const y1 = Math.ceil(y + h);
    if (x1 <= x0 || y1 <= y0) return;
    const exL = sx >= 1 && !cell ? 1 : 0;                   // a texel to the left to blend with
    const exT = sy >= 1 && !cell ? 1 : 0;
    const edgeL = !exL && (x0 - x) / kx < 0.5 ? 1 : 0;      // none: the first column is the edge texel alone
    const edgeT = !exT && (y0 - y) / ky < 0.5 ? 1 : 0;
    const S = [sx - exL, sy - exT, sw + exL, sh + exT];
    const D = [x + 0.5 - exL * kx, y + 0.5 - exT * ky, w + exL * kx, h + exT * ky];
    const part = (cx, cy, cw, ch, a, b, c, d, e, f, g, i) => {
      if (cw <= 0 || ch <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx, cy, cw, ch);
      ctx.clip();
      ctx.drawImage(img, a, b, c, d, e, f, g, i);
      ctx.restore();
    };
    part(x0 + edgeL, y0 + edgeT, x1 - x0 - edgeL, y1 - y0 - edgeT, S[0], S[1], S[2], S[3], D[0], D[1], D[2], D[3]);
    if (edgeL) part(x0, y0 + edgeT, 1, y1 - y0 - edgeT, sx, S[1], 1, S[3], x0, D[1], 1, D[3]);
    if (edgeT) part(x0 + edgeL, y0, x1 - x0 - edgeL, 1, S[0], sy, S[2], 1, D[0], y0, D[2], 1);
    if (edgeL && edgeT) part(x0, y0, 1, 1, sx, sy, 1, 1, x0, y0, 1, 1);
  }

  _solidImg(color) {
    let c = this._solids.get(color);
    if (!c) {
      c = document.createElement('canvas');
      c.width = VIEW_W;
      c.height = PIC_H;
      const x = c.getContext('2d');
      x.fillStyle = color === 'white' ? '#fff' : '#000';
      x.fillRect(0, 0, VIEW_W, PIC_H);
      this._solids.set(color, c);
    }
    return c;
  }

  /**
   * The layers that carry a matrix of their own, a spin or a size: the title's five pictures and its
   * slideshow. They are drawn in perspective with the original's camera into a WebGL canvas, bg02 layers 0
   * to 3, then bg03, then layers 4 to 9, and that canvas is put down under the flat pictures.
   */
  _paintDeep(ctx) {
    const list = [];
    const add = (fx, q, fade) => {
      if (!q.drawn) return;
      const img = q.pic.solid ? this._solidImg(q.pic.solid) : q.pic.img;
      const [w, h] = fx.quadSize(q.pic);
      if (!img || !(w > 0) || !(h > 0)) return;
      list.push([img, M.mul(layerWorld(fx, w, h, WIN_H), this._cam), w, h, (q.alpha / 255) * fade]);
    };
    for (let i = 0; i < 10; i++) {
      const fx = this.fx[i];
      if (!fx.frozen && fx.deep) {
        const fade = fx.pulse ? fx.pulseA / 255 : 1;
        add(fx, this.bg02[i].cur, fade);
        add(fx, this.bg02[i].old, fade);
      }
      if (i === 3 && this.bg03.state !== 0 && !this.bg03.fx.frozen) {
        for (const q of this.bg03.quads) add(this.bg03.fx, q, 1);
      }
    }
    if (!list.length) return;
    if (this._gl === undefined) {
      try { this._gl = new QuadGL(VIEW_W, WIN_H); } catch { this._gl = null; }
      if (this._gl && !this._gl.ok) this._gl = null;
    }
    const gl = this._gl;
    if (!gl) return;
    gl.begin();
    for (const [img, mvp, w, h, alpha] of list) gl.draw(img, mvp, w, h, alpha);
    ctx.drawImage(gl.canvas, 0, 0);
  }

  /**
   * A bg02 layer in the picture plane: a flat picture where a scene's pictures stand, as nearly all of
   * them are, or one that a matrix, a spin or a size of its own moves, turns or scales within the plane.
   */
  _paintFlat(ctx, i) {
    const fx = this.fx[i];
    if (fx.frozen || fx.deep) return;
    const layer = this.bg02[i];
    if (fx.plain) { this._paintLayer(ctx, layer); return; }
    const fade = fx.pulse ? fx.pulseA / 255 : 1;
    for (const q of [layer.cur, layer.old]) {
      if (!q.drawn) continue;
      const img = q.pic.solid ? this._solidImg(q.pic.solid) : q.pic.img;
      const [w, h] = fx.quadSize(q.pic);
      if (!img || !(w > 0) || !(h > 0)) continue;
      // where the quad's corners land: top-left, top-right, bottom-left (the quad's y runs upwards)
      const m = M.mul(layerWorld(fx, w, h, WIN_H), this._cam);
      const tl = M.project(m, 0, h, VIEW_W, WIN_H);
      const tr = M.project(m, w, h, VIEW_W, WIN_H);
      const bl = M.project(m, 0, 0, VIEW_W, WIN_H);
      ctx.globalAlpha = Math.min(1, (q.alpha / 255) * fade);
      if (Math.abs(tr.y - tl.y) < 1e-6 && Math.abs(bl.x - tl.x) < 1e-6) {
        this._drawQuad(ctx, img, 0, 0, img.width, img.height, tl.x, tl.y, tr.x - tl.x, bl.y - tl.y);
      } else {
        ctx.save();
        ctx.setTransform((tr.x - tl.x) / img.width, (tr.y - tl.y) / img.width, (bl.x - tl.x) / img.height, (bl.y - tl.y) / img.height, tl.x + 0.5, tl.y + 0.5);
        ctx.drawImage(img, 0, 0);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }

  /** The maker logos of the start script: 740 x 600 at their own size, the new one under the one fading away. */
  _paintLogo(ctx) {
    const lg = this.logo;
    if (!lg.on) return;
    const y = (WIN_H - LOGO_AT.h) / 2;
    for (const q of [lg.cur, lg.old]) {
      if (!q.drawn || !q.pic.img) continue;
      ctx.globalAlpha = Math.min(1, q.alpha / 255);
      this._drawQuad(ctx, q.pic.img, 0, 0, q.pic.w, q.pic.h, LOGO_AT.x, y, q.pic.w, q.pic.h);
    }
    ctx.globalAlpha = 1;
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
      // pictures stand on the bottom edge of the picture area
      this._drawQuad(ctx, pic.img, 0, 0, pic.w, pic.h, 0, PIC_H - h, w, h);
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
    this._drawQuad(ctx, pic.img, 0, 0, pic.w, pic.h, -sh.x, -sh.y, pic.w * pic.scale, pic.h * pic.scale);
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
      this._drawQuad(ctx, l.pic.img, 0, 0, l.pic.w, l.pic.h, x, y, l.pic.w * sp.scale, l.pic.h * sp.scale);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  _paintFilm(ctx) {
    for (const { zdf, index, dy } of this.filmDrawList()) {
      const img = zdf.frames[index];
      if (!img) continue;
      const s = zdf.scale;
      this._drawQuad(ctx, img, 0, 0, img.width, img.height, zdf.xo * s, zdf.yo * s + (dy || 0), zdf.w * s, zdf.h * s);
    }
  }

  _paintEvent(ctx) {
    const ev = this.event;
    if (!ev.visible) return;
    const g = this.eventGeometry();
    if (!g) return;
    if (g.frame && ev.frame.drawn && ev.frame.pic.img) {
      ctx.globalAlpha = ev.frame.alpha / 255;
      this._drawQuad(ctx, ev.frame.pic.img, 0, 0, ev.frame.pic.w, ev.frame.pic.h, g.frame.x, g.frame.y, g.frame.w, g.frame.h);
    }
    if (ev.quad.drawn && ev.quad.pic.img) {
      ctx.globalAlpha = ev.quad.alpha / 255;
      this._drawQuad(ctx, ev.quad.pic.img, 0, 0, ev.quad.pic.w, ev.quad.pic.h, g.x, g.y, g.w, g.h);
    }
    ctx.globalAlpha = 1;
  }

  _paintFaces(ctx) {
    const v = this.faceScale;
    for (const f of this.faces) {
      if (!f || f.placed === false) continue;
      // Both kinds of face are drawn at the same scale. Frame first, then the picture; a face whose picture
      // could not be read shows its frame alone. The frame of %face2 stands on half pixels, which is why
      // it alone comes out sharp.
      const at = FACE_FRAME_AT[f.mode] || FACE_FRAME_AT[1];
      if (f.frame && f.frame.img) {
        this._drawQuad(ctx, f.frame.img, 0, 0, f.frame.w, f.frame.h, f.x - at.x * v, f.y - at.y * v, f.frame.w * v, f.frame.h * v);
      }
      // every face set shows the same 160 x 180 picture, whatever its resolution. The 455 x 512 one is
      // shrunk some 2.8 times: high-quality smoothing averages it down, where the default samples it and
      // breaks its outlines into dots.
      if (f.pic && f.pic.img) {
        const quality = ctx.imageSmoothingQuality;
        ctx.imageSmoothingQuality = 'high';
        this._drawQuad(ctx, f.pic.img, 0, 0, f.pic.w, f.pic.h, f.x, f.y, 160 * v, 180 * v);
        ctx.imageSmoothingQuality = quality;
      }
    }
  }

  /**
   * The dark edge a line's picture gets in the wide layout, where the line stands on the picture instead of
   * on the black band: the letters' own shapes, spread and black, `LINE_EDGE.pad` pixels larger all round.
   */
  _lineEdge(img) {
    let c = this._edges.get(img);
    if (c) return c;
    const pad = LINE_EDGE.pad;
    c = document.createElement('canvas');
    c.width = img.width + 2 * pad;
    c.height = img.height + 2 * pad;
    const x = c.getContext('2d');
    // only the shadow lands on the canvas: the picture itself is drawn a canvas width to the left
    x.shadowColor = '#000';
    x.shadowBlur = LINE_EDGE.blur;
    x.shadowOffsetX = c.width;
    for (let i = 0; i < LINE_EDGE.passes; i++) x.drawImage(img, pad - c.width, pad);
    this._edges.set(img, c);
    return c;
  }

  _paintSubtitle(ctx) {
    const g = this.subtitleGeometry();
    const onPicture = this._split;
    if (g && this.subtitle.img) {
      const img = this.subtitle.img;
      if (onPicture) {
        const edge = this._lineEdge(img);
        const kx = g.w / img.width;
        const ky = g.h / img.height;
        const pad = LINE_EDGE.pad;
        this._drawQuad(ctx, edge, 0, 0, edge.width, edge.height, g.x - pad * kx, g.y - pad * ky, edge.width * kx, edge.height * ky);
      }
      this._drawQuad(ctx, img, 0, 0, img.width, img.height, g.x, g.y, g.w, g.h);
    }
    const t = this.subtitleText;
    if (!t) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.lineJoin = 'round';
    const put = (text, x, y, edgeW, maxW = 0) => {
      if (onPicture) {
        ctx.lineWidth = edgeW;
        if (maxW) ctx.strokeText(text, x, y, maxW);
        else ctx.strokeText(text, x, y);
      }
      if (maxW) ctx.fillText(text, x, y, maxW);
      else ctx.fillText(text, x, y);
    };
    if (t.main && t.lay) {
      // in the box a picture of the line would fill: bottom edge 56 px above the bottom of the window, the
      // rows in its middle
      const { px, rows, pitch } = t.lay;
      const boxH = t.lay.seenH * 1.3;
      ctx.font = `${t.lay.weight} ${px}px ${this._family}`;
      ctx.textBaseline = 'middle';
      const mid = WIN_H - 56 - boxH / 2;
      rows.forEach((row, i) => put(row, VIEW_W / 2, mid + (i - (rows.length - 1) / 2) * pitch, 5, LINE_TEXT.maxW));
    } else if (t.main) {
      // same band as the bitmap: bottom edge 56 px above the bottom of the window
      ctx.font = SUB_FONT;
      ctx.textBaseline = 'bottom';
      const lines = this._rowsOf(ctx, t, 'main');
      lines.slice(0, 2).reverse().forEach((line, i) => put(line, VIEW_W / 2, WIN_H - 56 - i * 30, 5));
    }
    if (t.secondary) {
      ctx.font = this._family ? `16px ${this._family}` : SUB_FONT_SMALL;
      ctx.textBaseline = 'top';
      ctx.globalAlpha = onPicture ? 1 : 0.8;
      put(this._rowsOf(ctx, t, 'secondary')[0] || '', VIEW_W / 2, WIN_H - 50, 4);
    }
    ctx.restore();
  }

  /**
   * The rows of the line's text `t[which]` in the font `ctx` is set to. Breaking a line measures it letter
   * by letter, so it is done once for a text and a font and kept with the text, not done on every frame;
   * a web font that has come in since changes the widths, and the rows are broken anew.
   */
  _rowsOf(ctx, t, which) {
    const key = `${fontsLoaded}|${ctx.font}`;
    const kept = t.rows || (t.rows = {});
    let r = kept[which];
    if (!r || r.key !== key || r.text !== t[which]) {
      r = { key, text: t[which], rows: wrapText(ctx, t[which], VIEW_W - 40) };
      kept[which] = r;
    }
    return r.rows;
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

    const family = this._family;
    ctx.font = family ? `${g.textWeight} ${g.textPx}px ${family}` : MENU_FONT;
    // a choice set smaller keeps the middle of its row
    const drop = family ? -Math.round((MENU_TEXT.px - g.textPx) * 0.35) : 0;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const wide = MENU.cell / MENU.fontPx;
    if ('letterSpacing' in ctx) ctx.letterSpacing = family ? '0px' : `${-1 / wide}px`;
    for (let i = 0; i < n; i++) {
      const top = g.textTops[i];
      ctx.save();
      ctx.translate(g.textX + 0.5, top + 0.5 + MENU.ascent + drop);
      if (!family) ctx.scale(wide * MENU.squeeze, 1);
      if (g.textMaxW) ctx.fillText(m.items[i], 0, 0, g.textMaxW);
      else ctx.fillText(m.items[i], 0, 0);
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

}

// The original asks Windows for the font its settings file names (`FONTNAME=System` as installed) in a
// Japanese TrueType face; published screenshots show a gothic face.
const MENU_FONT = '28px "GosMenuCyrillic", "MS Gothic", "Osaka-Mono", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
// Russian is this port's own addition. A Japanese face draws Cyrillic letters as full-width characters, which
// sets a Russian choice far apart, so those letters alone come from an ordinary sans-serif face.
if (typeof FontFace !== 'undefined' && typeof document !== 'undefined' && document.fonts) {
  const cyrillic = new FontFace(
    'GosMenuCyrillic',
    'local("Helvetica Neue"), local("Arial"), local("Tahoma"), local("DejaVu Sans"), local("Liberation Sans")',
    { unicodeRange: 'U+0400-052F' },
  );
  cyrillic.load().then((face) => document.fonts.add(face)).catch(() => {});
}
const JP_FONT = '"MS Gothic", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
// How many times web fonts have come in: text measured before then was measured in another face.
let fontsLoaded = 0;
if (typeof document !== 'undefined' && document.fonts && document.fonts.addEventListener) {
  document.fonts.addEventListener('loadingdone', () => { fontsLoaded++; });
}
// Rows the line and the faces stand lower by in the wide layout: the line's bottom edge is then 26 rows
// above the picture's, and a second line under it (the Japanese one) still ends on the picture.
const LINE_DROP = 30;
// The dark edge of a line's picture in the wide layout, in the picture's own pixels.
const LINE_EDGE = { pad: 8, blur: 4, passes: 4 };
const SUB_FONT = '26px "MS Gothic", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
// A line lettered in the Font setting's face, as large as the pictures' letters show: in a picture they are
// 19 px from the top of an "h" to the line they stand on and 13 px for an "x", two rows 26 px apart, and the
// picture is shown 1.3 times as large. A row is at most as wide as the window less 20 px each side. Japanese
// stays at the size the port's Japanese line has always had.
const LINE_TEXT = { px: 30, jaPx: 26, minPx: 18, pitch: 34, maxW: VIEW_W - 40, twoRowsH: 65 };
// A choice in the Font setting's face: as high as the original's squeezed gothic looks, and not squeezed; a
// long one is set as small as 17 px so that its window stays 16 px inside the game window.
const MENU_TEXT = { px: 24, minPx: 17, pad: 10, edge: 16 };
const SUB_FONT_SMALL = '16px "MS Gothic", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';

/** Rows broken between words, as the line pictures break them; text without spaces (Japanese) by the letter. */
/** A bitmap's pixels as a canvas reads them back: as they are for an opaque one, nothing having been multiplied by alpha. */
function pixelsOf(img) {
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(img.width, img.height)
    : Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height).data;
}

/**
 * `img` with its AND mask laid over it (and-mask.js). The mask is looked for first in the set the picture came
 * from (`arc`), as the original does. Every picture that has a mask, and every mask, is opaque, so their
 * colours are read back as they are. A picture whose mask is not found is shown as it is.
 */
async function withMask(img, mask, arc) {
  const res = await fetch(at(`/api/img/${encodeURIComponent(mask)}${arc ? `?arc=${encodeURIComponent(arc)}` : ''}`));
  if (!res.ok) return img;
  const m = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
  const { width, height } = img;
  const rgba = andMask(pixelsOf(img), width, height, pixelsOf(m), m.width, m.height);
  img.close();
  m.close();
  // straight alpha, as every picture is
  return createImageBitmap(new ImageData(rgba, width, height), { premultiplyAlpha: 'none' });
}

function wrapWords(ctx, text, maxWidth) {
  const s = String(text).trim();
  if (!/\s/.test(s)) return wrapText(ctx, s, maxWidth);
  const out = [];
  let line = '';
  for (const word of s.split(/\s+/)) {
    const tried = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(tried).width > maxWidth) {
      out.push(line);
      line = word;
    } else {
      line = tried;
    }
  }
  if (line) out.push(line);
  // a word wider than a row is broken by the letter
  return out.flatMap((row) => (ctx.measureText(row).width > maxWidth ? wrapText(ctx, row, maxWidth) : [row]));
}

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
