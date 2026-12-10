/**
 * The CG album (`albumpanel.*`): the 800 x 600 panel with twelve thumbnails a page, its buttons, the page
 * number, the caption boxes under the thumbnails and the zoom preview a thumbnail opens inside the album.
 *
 * Everything is the original's own numbers (album object at 0x504d24, frame function sub_0040a210). The
 * engine works y up in a space 1024 wide and as tall as the window (666 here); positions are kept that way
 * where the original computes them so, and turned y down only to paint. Everything runs on frames: step()
 * is one frame of the original's renderer, paint() draws what that frame shows.
 */
import { ALBUM_NAMES } from './panel-data.js';
import { panelWords } from './ui-words.js';
import { fingerHint } from './lettering.js';

const WIN_W = 1024;
const WIN_H = 666;

const PER_PAGE = 12;
const PAGES = 37;

const ALBUM = {
  // The panel is cut from `album1` at (160, 190); like every piece the original builds with sub_0040d190
  // it samples its picture one pixel to the right of the rectangle in its table (source x + 1).
  shift: 1,
  panel: { x: 160, y: 190, w: 800, h: 600 },
  left: (WIN_W - 800) / 2,                       // 112
  restUp: Math.trunc((WIN_H - 580) / 2 + 0.5),   // the panel's bottom edge, y up, when it is in place (43)
  awayUp: 768,                                   // where it slides from and back to (fixed, 0x416ad8)
  slideN: 10,
  // thumbnail slot i sits at column i % 4, row i / 4, this far from the panel's top-left corner (0x4ef9f8)
  colX: [49, 232, 414, 596],
  rowY: [75, 219, 362],
  cell: { w: 160, h: 86 },                       // a thumbnail; the page sheet holds them 3 across, 4 down
  hotH: 118,                                     // a slot answers the pointer over 160 x 118 (sub_00417130)
  windowAlpha: 0xaa,                             // panel windows and page sheets are made 170/255 opaque
  // the buttons: offset from the panel, size, and their frames in album1 (0x4f2338, 0x4f23c8, 0x4f2478)
  prev: {
    x: 455, y: 490, w: 120, h: 94,
    frames: [[0, 0], [120, 0], [240, 0], [360, 0], [480, 0], [600, 0], [720, 0], [840, 0], [0, 94]],
  },
  next: {
    x: 655, y: 488, w: 128, h: 96,
    frames: [[120, 94], [248, 94], [376, 94], [504, 94], [632, 94], [760, 94], [888, 94], [0, 190], [0, 286]],
  },
  close: { x: 8, y: 71, w: 24, h: 24, frames: [[0, 527], [0, 551]] },
  // The port's, for a finger: the close box is 24 px across, about 13 on a phone. It is drawn twice its size
  // then, about its own middle moved `dx` right so that it stays on the panel, and answers over the panel's
  // margin round it, from left of the panel to just short of the first thumbnail (x 49) and from the plate
  // down to the second row of thumbnails' level.
  closeFinger: { scale: 2, dx: 4, x: -40, y: 30, w: 87, h: 124 },
  hoverLast: 7,          // pointed at, the arrows play frames 0..7, two frames each (sub_0040d9e0(2, 4))
  hoverEvery: 2,
  pressFrames: 4,        // a press shows frame 8 (the close box: frame 1) for 4 frames
  hover: { x: 0, y: 382, w: 160, h: 120 },       // the frame over the pointed slot, drawn additively
  // page number: two 13 x 25 digits cut from the strip at y 502 (digit d at x 1 + 13d) and written into
  // the panel picture at these panel offsets on every page load (sub_004162b0)
  digit: { y: 502, w: 13, h: 25, at: [[585, 516], [598, 516]] },
  // caption boxes: 160 x 32, filled ARGB 0x77550000, 87 px below their slot's top (sub_00448810)
  caption: { w: 160, h: 32, dy: 87, fill: [0x55, 0x00, 0x00, 0x77], ascent: 13, lineH: 16, fontPx: 13.75 },
  // the help line `msg0001`, centred, its bottom (768 - H) / 2 + 36 above the window's bottom (y up)
  msgUp: (768 - WIN_H) / 2 + 36,
  fadeStep: 5,
};

// The captions' lettering as the game shows it: measured on a screenshot of the running game, a
// Verdana-like face in a 16-pixel cell (an em of 13.75: "1894x1024" is 78 wide), letters at their own widths.
const CAPTION_FONT = '"DejaVu Sans", "Bitstream Vera Sans", Verdana';

// The size line of a caption (0x4ef9e0) and the names that pick one without looking for the file (sub_00406440).
const TEX = ['tex740x400', 'tex1024x768', 'tex1894x1024', 'tex 443x346', 'tex 400x313'];
const TEX_400_EXACT = ['c024a1', 'c024a2', 'c027', 'c057', 'c058', 'c147', 'c206'];
const TEX_1024_LAST = ['c003', 'c007b', 'c025', 'c109', 'c151'];

const PREVIEW = {
  startW: 160,
  startAlpha: 170,
  openN: 10,
  fitN: 20,
  wheelN: 20,
  edgeN: 80,
  zoomUp: Math.fround(0.3),        // 0x4cd044
  zoomDown: Math.fround(0.6),      // 0x4cd040
  fitK: Math.fround(554 / 1024),   // 0x4cd048
  band: 100,                       // the top and bottom bands start this far from the middle (y up)
  leftBelow: 312,
  rightAbove: 712,
};

const round = (v) => Math.trunc(v + 0.5);
const roundAway = (v) => (v >= 0 ? Math.trunc(v + 0.5) : Math.trunc(v - 0.5));
const stemOf = (name) => {
  const s = String(name ?? '');
  const dot = s.indexOf('.');
  return dot < 0 ? s : s.slice(0, dot);
};
const sameText = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/**
 * The original's lookup of a picture name in the album list (sub_00405df0): the index into ALBUM_NAMES,
 * or -1. A `.zdf` extension becomes `.bmp`, a name without `.bmp` gets one. Then three passes, each in list
 * order: the whole name, ignoring case; the shorter of the two stems as a prefix of the other; and once
 * more with the name's stem one character shorter. The third pass was meant to repeat with ever shorter
 * stems, but its list position is not reset between rounds, so after one sweep through the list the
 * remaining rounds find nothing.
 */
export function albumIndex(name) {
  let s = String(name ?? '');
  const zdf = s.indexOf('.zdf');
  if (zdf >= 0) s = s.slice(0, zdf) + '.bmp' + s.slice(zdf + 4);
  else if (s.indexOf('.bmp') < 0) s += '.bmp';
  const lower = s.toLowerCase();
  const N = ALBUM_NAMES.length;

  for (let i = 0; i < N; i++) {
    if ((ALBUM_NAMES[i] + '.bmp').toLowerCase() === lower) return i;
  }

  let nameStem = s.indexOf('.');
  if (nameStem < 0) nameStem = s.length;
  const prefixMatch = (i, limit) => {
    const entry = ALBUM_NAMES[i].toLowerCase();
    const n = Math.min(entry.length, limit);
    return entry.slice(0, n) === lower.slice(0, n);
  };
  if (nameStem >= 1) {
    for (let i = 0; i < N; i++) if (prefixMatch(i, nameStem)) return i;
  }
  // one sweep with the stem one shorter (the later, shorter rounds start at the end of the list)
  if (nameStem - 1 >= 1) {
    for (let i = 0; i < N; i++) if (prefixMatch(i, nameStem - 1)) return i;
  }
  return -1;
}

/**
 * The original's float animator (sub_00437fb0, stepped by sub_00438030): a cosine ease from `from` to `to`
 * in `n` steps, one step a frame. A step shows the value the previous step worked out, so the first step
 * still shows the start and the end comes on step n + 1, when it is done. Single-precision, as there.
 */
class Ease {
  constructor(from = [0, 0], to = from, n = 0) { this.set(from, to, n); }

  set(from, to, n) {
    this.from = from.map(Math.fround);
    this.to = to.map(Math.fround);
    this.n = n;
    this.inc = n > 0 ? Math.fround(Math.fround(Math.PI) / n) : 0;
    this.acc = 0;
    this.cnt = 0;
    this.cur = this.from.slice();
    this.next = this.from.slice();
    this.done = false;
    if (n <= 0) this.finish();
    return this;
  }

  finish() {
    this.cur = this.to.slice();
    this.done = true;
  }

  step() {
    if (this.cnt >= this.n) { this.finish(); return; }
    this.acc = Math.fround(this.acc + this.inc);
    this.cur = this.next;
    this.cnt += 1;
    // the same curve, 0.5 - 0.5 cos, worked out with sine on either half (as the original does)
    const f = this.cnt >= (this.n >> 1)
      ? Math.sin(this.acc - Math.PI / 2) * 0.5 + 0.5
      : 0.5 - Math.sin(this.acc + Math.PI / 2) * 0.5;
    this.next = this.from.map((a, i) => Math.fround(a + f * (this.to[i] - a)));
  }
}

/**
 * The panel's slide (sub_00437e60, stepped by sub_00437ef0): the same ease in whole pixels, on the
 * panel's y-up position. Seen frame by frame it is start, start, nine steps, end: the frame the command
 * runs in shows the start, and the stepping lags one more frame behind its own sums.
 */
class Slide {
  constructor(from, to, n) {
    this.n = Math.min(1024, Math.max(1, n));
    this.from = from;
    this.to = to;
    this.d = to - from;
    this.acc = 0;
    this.cnt = 0;
    this.cur = from;
    this.next = from;
    this.first = true;
    this.done = false;
  }

  step() {
    if (this.first) { this.first = false; return; }
    if (this.cnt >= this.n) { this.cur = this.to; this.done = true; return; }
    this.cnt += 1;
    this.acc += Math.trunc(204800 / this.n);
    this.cur = this.next;
    const t = Math.trunc(this.acc / 100);
    const s = Math.trunc(4096 * Math.sin((1024 - t) * Math.PI / 2048));
    this.next = this.from + (((this.d * (4096 - s)) >> 12) >> 1);
  }
}

// a sprite's alpha fade (sub_0043dfd0 in, sub_0043dff0 out): 5 a drawn frame, applied before the draw
const FADE_NONE = 0;
const FADE_IN = 1;
const FADE_OUT = 2;
const FADE_GONE = 3;

class Fade {
  constructor() { this.mode = FADE_NONE; this.a = 255; }
  fadeIn() { this.mode = FADE_IN; this.a = 0; }
  fadeOut() { this.mode = FADE_OUT; this.a = 255; }
  /** One drawn frame. */
  advance() {
    if (this.mode === FADE_OUT) {
      this.a -= ALBUM.fadeStep;
      if (this.a <= 0) { this.a = 0; this.mode = FADE_GONE; }
    } else if (this.mode === FADE_IN) {
      this.a += ALBUM.fadeStep;
      if (this.a >= 255) { this.a = 255; this.mode = FADE_NONE; }
    }
  }
  get gone() { return this.mode === FADE_GONE; }
  get alpha() { return this.mode === FADE_NONE ? 1 : this.a / 255; }
}

// control numbers of the original's list (draw order 0..17; 3 is the never-shown digit source)
const CTL_PANEL = 0;
const CTL_PREV = 1;
const CTL_NEXT = 2;
const CTL_CLOSE = 4;
const CTL_THUMB = 5;
const CTL_HOVER = 17;
const CTL_COUNT = 18;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class AlbumPanel {
  constructor(host) {
    this.host = host;
    // script-side tables
    this.jumps = [];             // setJump entries { name, n } (list 0x4ffff4)
    this.comments = [];          // setComment entries { name, text } (lists 0x4fffb4 / 0x4fffc8)
    this.openPage = -1;          // SetOpenPage (0x4efa8c)
    // the panel
    this.state = 0;              // 0 closed, 1 sliding in, 3 in place and taking input, 4 sliding out
    this.hidden = false;         // FSystem 4 / 5
    this.panelUp = ALBUM.awayUp; // the panel's bottom edge, y up
    this.slide = null;
    this.page = 1;               // 1-based (A+0x4f0)
    this.loadedPage = -1;        // (A+0x4f8)
    this.names = Array(PER_PAGE).fill('');
    this.unlocked = Array(PER_PAGE).fill(false);
    this.thumbShown = Array(PER_PAGE).fill(false);
    this.captions = Array(PER_PAGE).fill(null);
    this.fades = Array.from({ length: CTL_COUNT }, () => new Fade());
    this.buttons = {
      [CTL_PREV]: { frame: 0, target: 0, tick: 0, press: 0 },
      [CTL_NEXT]: { frame: 0, target: 0, tick: 0, press: 0 },
      [CTL_CLOSE]: { frame: 0, target: 0, tick: 0, press: 0 },
    };
    this.hotButton = -1;         // button under the pointer (A+0x34)
    this.hotSlot = -1;           // slot under the pointer (A+0x70)
    this.hoverSlot = -1;         // where the hover frame is shown, -1 hidden
    this.slotsDead = false;      // set by a thumbnail click; hotspots ignored until re-armed (A+0x40)
    this.result = null;          // a finished click, taken up at the start of the next frame (A+0xac / A+0xb0)
    // select
    this.inputOn = false;        // (A+0x30)
    this.number = 0;
    this.c1 = -1;                // the album's copy of c1 (0x4efa88); the script reads it at every return
    this.jumpN = 0;              // n of the clicked name's setJump entry (0x4fffe4)
    this.albumOpen = false;      // (0x4fffe8)
    this._select = null;         // pending select() resolver
    this._tokens = [];           // open / close / select, run at the start of the next frame
    // input latches
    this._edgeL = false;         // button-down edges of this frame
    this._edgeR = false;
    this._wheel = 0;             // (0x4fffec) kept until the preview takes it
    this._middle = false;        // (0x4ffff0) kept until the preview takes it
    this._wheelAt = null;        // a pinch's wheel turn: the point it zooms about (the port's)
    this._lastMouse = { x: 0, y: 0 };
    // the preview
    this.pv = null;
    this.zoom = 1;               // (0x4efa80)
    this.zoomPrev = 1;           // the zoom of the last wheel step (0x4efa84)
    this.msgShown = false;       // (A+0xaa8)
    this.msgWheeled = false;     // (A+0xaac)
    this.msgFade = new Fade();
    // art
    this.art = null;             // { album1, msg } as loaded
    this.panelBase = null;       // album1 with the twelve windows made 170/255
    this._digitStrip = null;     // the picture's row of digits, read with it (_bakeWindows)
    this.panelArt = null;        // panelBase with this page's digits written in
    this.sheet = null;           // this page's thumbnails, alpha 170/255
    this._sheetAgain = null;     // { at, wait, gen, outer } when the sheet did not come: paint asks again
    this._artLoading = null;
    this._gen = 0;               // bumped to forget page and preview loads still on their way
    this._artGen = 0;            // the same for the panel pictures
    this._aborts = 0;
    this._pageGen = 0;
  }

  // ---------------------------------------------------------------- script commands

  /** albumpanel.setJump NAME,n: appends an entry; open and close empty the list. */
  setJump(name, n) { this.jumps.push({ name: String(name ?? ''), n: Number(n) | 0 }); }

  /** albumpanel.SetOpenPage n: the next open shows page n (1-based), once. */
  setOpenPage(n) { this.openPage = Number(n) | 0; }

  /** albumpanel.setComment NAME,text: the text put after the name in that picture's caption. */
  setComment(name, text) { this.comments.push({ name: String(name ?? ''), text: String(text ?? '') }); }

  /** albumpanel.setCommentClear */
  setCommentClear() { this.comments = []; }

  /**
   * albumpanel.open: the panel drops in from above. The script goes on as soon as the renderer has run
   * the command, which is the next frame; it does not wait for the slide.
   */
  async open() {
    const aborts = this._aborts;
    await this._ensureArt();
    if (aborts !== this._aborts) return new Promise(() => {});
    return new Promise((resolve) => this._tokens.push({ run: () => this._open(), resolve }));
  }

  /** albumpanel.close: the panel leaves upwards; the script goes on in the next frame. */
  close() {
    return new Promise((resolve) => this._tokens.push({ run: () => this._close(), resolve }));
  }

  /**
   * albumpanel.select: waits for a choice. Resolves with { number, c1 }: 501 + slot for a thumbnail
   * whose name has a setJump entry with n = 0 (c1 = the entry's position), 999 for the close box or a
   * right click. Other thumbnails open the zoom preview here and the wait goes on.
   */
  select() {
    if (this._select) this._select = null;
    // the script side forgets the clicks made before it asked (sub_004579c0)
    this._edgeL = false;
    this._edgeR = false;
    return new Promise((resolve) => {
      this._select = resolve;
      this._tokens.push({ run: () => this._arm() });
    });
  }

  /** FSystem 4 (true) hides the album, FSystem 5 (false) shows it. Hidden, it neither draws nor moves. */
  setHidden(flag) { this.hidden = !!flag; }

  get visible() { return this.state !== 0 && !this.hidden; }

  /** A select() is waiting and the panel takes clicks. */
  get armed() { return !!this._select && this.inputOn; }

  /** The zoom preview is up (or loading); it wants clicks, the wheel and the middle button although `armed` is false. */
  get previewing() { return !!this.pv; }

  /** Drops everything at once; pending promises are left unresolved. */
  abort() {
    this._gen += 1;
    this._aborts += 1;
    this._tokens = [];
    this._select = null;
    this.state = 0;
    this.slide = null;
    this.panelUp = ALBUM.awayUp;
    this.pv = null;
    this.inputOn = false;
    this.result = null;
    this.msgShown = false;
    this.albumOpen = false;
    this._edgeL = this._edgeR = false;
    this._wheel = 0;
    this._wheelAt = null;
    this._middle = false;
    for (const f of this.fades) { f.mode = FADE_NONE; f.a = 255; }
  }

  /** FSystem 1: lets go of the pictures. The next open loads them again. */
  free() {
    this._gen += 1;
    this._artGen += 1;
    this.art = null;
    this.panelBase = null;
    this.panelArt = null;
    this._digitStrip = null;
    this.sheet = null;
    this._artLoading = null;
    this.loadedPage = -1;
    if (this.pv) this.pv.img = null;
  }

  /** FSystem 2: loads the pictures ahead of time. */
  preload() { return this._ensureArt(); }

  // ---------------------------------------------------------------- input from the host

  pointerDown(button) {
    if (!this.visible) return false;
    if (button === 0) this._edgeL = true;
    else if (button === 2) this._edgeR = true;
    else if (button === 1) {
      // the middle button only means something to the album while it is open (sub_00406ee0)
      if (this.albumOpen) this._middle = true;
    }
    return true;
  }

  pointerUp() { return false; }

  /** deltaY < 0 is the wheel turned up. */
  wheel(deltaY) {
    if (!this.visible || !this.albumOpen || !deltaY) return false;
    // sub_00406eb0: +1 up, -1 down; it waits there until the preview takes it
    this._wheel = deltaY < 0 ? 1 : -1;
    this._wheelAt = null;
    return true;
  }

  /**
   * Two fingers pinched on the picture (the port's): a turn of the wheel, `dir` +1 up (nearer) or -1, about
   * `at`, the point between them in the window's pixels, rather than about the pointer.
   */
  zoomAt(dir, at) {
    if (!this.visible || !this.albumOpen || !dir) return false;
    this._wheel = dir > 0 ? 1 : -1;
    this._wheelAt = at && at.x >= 0 ? { x: at.x, y: at.y } : null;
    return true;
  }

  /**
   * A finger moved the picture by (dx, dy) of the window's pixels, right and down (the port's: a mouse moves
   * it by pointing at the window's edges, and a finger lifted points nowhere). It follows the finger at once,
   * kept inside the window as the wheel keeps it.
   */
  touchPan(dx, dy) {
    const pv = this.pv;
    if (!pv || !pv.rest || pv.closing) return false;
    const e = pv.pan;
    // A glide of the wheel's (a pinch's) or of the fit's on its way goes on, moved with the finger, so that a
    // pinch stays about the point between the fingers; one towards an edge, which pointing starts, stops.
    const glide = !e.done && e.n !== PREVIEW.edgeN;
    const base = glide ? e.to : e.cur;
    // up and down only when it is higher than the window; one that fits stays where the wheel put it
    const tall = this._zoomH(pv, this.zoom) > WIN_H;
    const [x, y] = this._keepIn(pv, base[0] + dx, tall ? base[1] - dy : base[1], this.zoom);
    if (glide) {
      const shift = (v) => [Math.fround(v[0] + x - base[0]), Math.fround(v[1] + y - base[1])];
      e.from = shift(e.from);
      e.cur = shift(e.cur);
      e.next = shift(e.next);
      e.to = [Math.fround(x), Math.fround(y)];
    } else {
      e.set([x, y], [x, y], 0);
    }
    return true;
  }

  /**
   * The language changed: the mouse-wheel hint and the panel's picture (its plates are lettered in Russian and Spanish)
   * come again, and the captions are written anew.
   */
  relang() {
    const gen = this._artGen;
    Promise.all([this.host.loadArt('album1'), this.host.loadArt('msg0001')]).then(([album1, msg]) => {
      if (gen !== this._artGen || !this.art) return;
      this.art = { ...this.art, album1: album1 || this.art.album1, msg };
      if (album1) {
        this.panelBase = this._bakeWindows(album1);
        this.panelArt = this.loadedPage > 0 ? this._bakeDigits(this.loadedPage) : null;
      }
    }).catch(() => {});
    if (this.loadedPage > 0) this._buildCaptions(this._pageGen, this._gen);
  }

  // ---------------------------------------------------------------- loading

  _ensureArt() {
    // a picture that did not come is asked for again the next time the album is wanted
    if (this.art && this.art.album1 && this.art.msg) return Promise.resolve();
    if (this._artLoading) return this._artLoading;
    const gen = this._artGen;
    this._artLoading = Promise.all([this.host.loadArt('album1'), this.host.loadArt('msg0001')]).then(([album1, msg]) => {
      if (gen !== this._artGen) return;
      this.art = { album1, msg };
      this.panelBase = album1 ? this._bakeWindows(album1) : null;
      this.panelArt = null;
      // a page loaded before the pictures came gets its digits now
      if (this.loadedPage > 0 && this.panelBase) this.panelArt = this._bakeDigits(this.loadedPage);
    }).finally(() => {
      if (gen === this._artGen) this._artLoading = null;
    });
    return this._artLoading;
  }

  /**
   * album1 with the panel's twelve thumbnail windows set to alpha 170, overwritten (sub_0043df50). The
   * picture's pixels are read once: the windows are changed in what was read and only they are written
   * back, and the row of digits the page number is written with is kept from it (_bakeDigits).
   */
  _bakeWindows(img) {
    const c = makeCanvas(img.width, img.height);
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height);
    const P = ALBUM.panel;
    for (let i = 0; i < PER_PAGE; i++) {
      const sx = P.x + ALBUM.shift + ALBUM.colX[i % 4];
      const sy = P.y + ALBUM.rowY[Math.trunc(i / 4)];
      const xEnd = Math.min(c.width, sx + ALBUM.cell.w);
      const yEnd = Math.min(c.height, sy + ALBUM.cell.h);
      for (let py = Math.max(0, sy); py < yEnd; py++) {
        for (let k = (py * c.width + Math.max(0, sx)) * 4 + 3, end = (py * c.width + xEnd) * 4; k < end; k += 4) d.data[k] = ALBUM.windowAlpha;
      }
      x.putImageData(d, 0, 0, sx, sy, ALBUM.cell.w, ALBUM.cell.h);
    }
    // the ten digits, 13 px apart from x = 1, as they stand in the picture
    const D = ALBUM.digit;
    const strip = new ImageData(13 * 9 + D.w, D.h);
    for (let py = 0; py < D.h && D.y + py < c.height; py++) {
      const from = ((D.y + py) * c.width + 1) * 4;
      const len = Math.max(0, Math.min(strip.width, c.width - 1)) * 4;
      strip.data.set(d.data.subarray(from, from + len), py * strip.width * 4);
    }
    this._digitStrip = strip;
    return c;
  }

  /**
   * The panel picture with the page number written into it (sub_004162b0): the digits' pixels replace the
   * panel's, and a leading zero is cleared to transparent black (sub_0043def0). A fresh copy every page, so
   * a host that keeps textures by object sees the change.
   */
  _bakeDigits(page) {
    const base = this.panelBase;
    const c = makeCanvas(base.width, base.height);
    const x = c.getContext('2d');
    x.drawImage(base, 0, 0);
    const D = ALBUM.digit;
    const tens = Math.trunc(page / 10) % 10;
    const ones = ((page % 10) + 10) % 10;
    const digits = [tens, ones];
    for (let k = 0; k < 2; k++) {
      // written relative to the panel's source corner, which already has the +1
      const dx = ALBUM.panel.x + ALBUM.shift + D.at[k][0];
      const dy = ALBUM.panel.y + D.at[k][1];
      // a page under 10 keeps its leading zero ("02" on a screenshot of the running game); the digit is
      // its columns of the kept row, written where it goes
      x.putImageData(this._digitStrip, dx - 13 * digits[k], dy, 13 * digits[k], 0, D.w, D.h);
    }
    return c;
  }

  /** A page's thumbnail sheet with every pixel's alpha set to 170 (sub_00408660). */
  _bakeSheet(img) {
    const c = makeCanvas(img.width, img.height);
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height);
    for (let k = 3; k < d.data.length; k += 4) d.data[k] = ALBUM.windowAlpha;
    x.putImageData(d, 0, 0);
    return c;
  }

  /** Page load (sub_00408660): digits, sheet `album<page + 1>`, names, unlock flags and captions. */
  _loadPage() {
    const page = this.page;
    this.loadedPage = page;
    const gen = ++this._pageGen;
    const outer = this._gen;
    if (this.panelBase) this.panelArt = this._bakeDigits(page);
    for (let s = 0; s < PER_PAGE; s++) {
      const idx = (page - 1) * PER_PAGE + s;
      const name = idx >= 0 && idx < ALBUM_NAMES.length ? ALBUM_NAMES[idx] : '';
      this.names[s] = name;
      this.unlocked[s] = !!name && !!this.host.seen(idx);
      this.thumbShown[s] = this.unlocked[s];
      this.captions[s] = null;
    }
    // the original copies the sheet in the same frame; here the thumbnails wait for it
    this.sheet = null;
    this._askSheet(1000);
    this._buildCaptions(gen, outer);
  }

  /**
   * Asks for the loaded page's thumbnail sheet. One that does not come is asked for again from paint, after
   * `wait` ms and then at twice that each time (eight seconds at most), while the page is still the one shown.
   */
  _askSheet(wait) {
    const page = this.loadedPage;
    const gen = this._pageGen;
    const outer = this._gen;
    this._sheetAgain = null;
    Promise.resolve().then(() => this.host.loadArt(`album${page + 1}`)).catch(() => null).then((img) => {
      if (gen !== this._pageGen || outer !== this._gen) return;
      if (img) this.sheet = this._bakeSheet(img);
      else this._sheetAgain = { at: performance.now() + wait, wait: Math.min(wait * 2, 8000), gen, outer };
    }).catch(() => {});
  }

  // ---------------------------------------------------------------- captions

  async _buildCaptions(gen, outer) {
    const texts = await Promise.all(this.names.map((n) => (n ? this._captionText(n) : Promise.resolve(''))));
    if (gen !== this._pageGen || outer !== this._gen) return;
    for (let s = 0; s < PER_PAGE; s++) this.captions[s] = this._captionBox(texts[s]);
  }

  /** setComment text for a name (sub_00406390), '' when there is none. */
  _comment(stem) {
    const hit = this.comments.find((c) => sameText(stemOf(c.name), stem));
    if (!hit) return '';
    // the album script's one word, "Animation", in the reader's language
    return hit.text === 'Animation' ? panelWords(this.host.lang).animation : hit.text;
  }

  /**
   * A caption's text (sub_00406610, sub_00406440): the lower-case name, a space, the setComment text, a
   * line break and the size of the largest picture set that has the file. A few names get a fixed size
   * line; a name found nowhere and not on the fallback list makes the whole caption "unknown".
   */
  async _captionText(name) {
    const stem = stemOf(name).toLowerCase();
    let k = -1;
    if (stem.startsWith('c221x') || TEX_400_EXACT.includes(stem)) k = 4;
    else if (stem.startsWith('c306b')) k = 3;
    else {
      let tier = -1;
      try {
        tier = typeof this.host.picTier === 'function' ? await this.host.picTier(stemOf(name)) : -1;
      } catch { tier = -1; }
      if (tier === 0 || tier === 1 || tier === 2) k = tier;
      else if (TEX_1024_LAST.includes(stem)) k = 1;
    }
    if (k < 0) return 'unknown';
    return `${stem} ${this._comment(stem)}\\n${TEX[k]}`;
  }

  /**
   * One 160 x 32 caption box (sub_00448810, text by sub_00448a50 / sub_0043fba0): filled ARGB 0x77550000,
   * the text left-aligned from (0, 0) in a 16-px font, baselines at 13 and 29. A glyph pixel the font
   * covers at all is overwritten with white whose alpha is the coverage; the rest keeps the fill.
   * The text uses the two characters backslash, n for a line break; a backslash with anything else
   * drops both.
   */
  _captionBox(text) {
    const C = ALBUM.caption;
    const c = makeCanvas(C.w, C.h);
    const x = c.getContext('2d');
    const box = x.createImageData(C.w, C.h);
    for (let i = 0; i < box.data.length; i += 4) box.data.set(C.fill, i);
    if (text) {
      const g = makeCanvas(C.w, C.h);
      const gx = g.getContext('2d');
      gx.font = `${C.fontPx}px ${CAPTION_FONT}, ${this.host.font || 'sans-serif'}`;
      gx.fillStyle = '#fff';
      gx.textBaseline = 'alphabetic';
      let pen = 0;
      let top = 0;
      const chars = [...text];
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (ch === '\\') {
          if (chars[i + 1] === 'n') { pen = 0; top += C.lineH; }
          i += 1;
          continue;
        }
        gx.fillText(ch, pen, top + C.ascent);
        pen += gx.measureText(ch).width;
      }
      const cov = gx.getImageData(0, 0, C.w, C.h).data;
      for (let i = 0; i < cov.length; i += 4) {
        const level = Math.round(cov[i + 3] * 64 / 255);   // GetGlyphOutline's 65 grey levels
        if (level <= 0) continue;
        const v = Math.trunc(level * 256 / 65);
        box.data[i] = v; box.data[i + 1] = v; box.data[i + 2] = v; box.data[i + 3] = v;
      }
    }
    x.putImageData(box, 0, 0);
    return c;
  }

  // ---------------------------------------------------------------- commands as the renderer runs them

  _open() {
    // sub_00408900
    this.slide = new Slide(ALBUM.awayUp, ALBUM.restUp, ALBUM.slideN);
    this.panelUp = ALBUM.awayUp;
    this.state = 1;
    if (this.openPage !== -1) {
      this.page = this.openPage;
      this.openPage = -1;
    }
    this.loadedPage = -1;
    this.slotsDead = false;
    this.albumOpen = true;
    this.c1 = -1;
    this.jumps = [];
    this.msgShown = false;
    this.msgWheeled = false;
  }

  _close() {
    // sub_00408980
    this.albumOpen = false;
    this.slide = new Slide(this.panelUp, ALBUM.awayUp, ALBUM.slideN);
    this.state = 4;
    this.c1 = -1;
    this.jumps = [];
  }

  /** sub_004166e0: input on, the click state cleared, number 0. */
  _arm() {
    this.inputOn = true;
    this.slotsDead = false;
    this.result = null;
    this.hotButton = -1;
    for (const b of Object.values(this.buttons)) b.press = 0;
    this.number = 0;
  }

  _disarm() { this.inputOn = false; }

  /** Lets the script go on (SetEvent 0x501314). */
  _signal() {
    const r = this._select;
    if (!r) return;
    this._select = null;
    this.inputOn = false;
    r({ number: this.number, c1: this.c1 });
  }

  // ---------------------------------------------------------------- one frame

  step() {
    // the renderer runs queued commands whether or not the album is shown
    if (this._tokens.length) {
      const tokens = this._tokens;
      this._tokens = [];
      for (const t of tokens) {
        t.run();
        if (t.resolve) t.resolve();
      }
    }
    if (this.hidden || this.state === 0) {
      this._edgeL = this._edgeR = false;
      return;
    }
    const m = this.host.mouse;
    if (m && m.x >= 0 && m.y >= 0) this._lastMouse = { x: m.x, y: m.y };

    this._frameStart();                                 // sub_00409fb0
    if (this.page !== this.loadedPage) this._loadPage(); // sub_00408660
    this._base();                                       // sub_00417560
    this._previewFrame();                               // the rest of sub_0040a210
    if (this.msgShown) this.msgFade.advance();

    this._edgeL = this._edgeR = false;
  }

  /** sub_00409fb0: right click, the hover frame, the preview's input, and last frame's click result. */
  _frameStart() {
    // the original opens the preview in this function, the frame after the click; here that waits for the
    // picture to arrive
    if (this.pv && !this.pv.open && !this.pv.closing && !this.pv.loading) this._startOpen(this.pv);
    const pv = this.pv;
    if (!pv && this._edgeR) {
      // right click: 999 at once, the script's c1 copy as it is (needs no armed input in the original)
      this._edgeR = false;
      if (this._select) {
        this.number = 999;
        this._signal();
      }
      return;
    }
    // the hover frame follows the slot the pointer was over
    const s = this.hotSlot;
    this.hoverSlot = s >= 0 && s < PER_PAGE && this.names[s] ? s : -1;

    if (pv && pv.rest) {
      this._previewInput();                             // sub_00407b40
      this.result = null;
      return;
    }
    if (pv && pv.closing) {
      // a page or thumbnail click made while the picture shrinks is thrown away
      this.result = null;
      return;
    }
    if (this.result === null) return;
    const id = this.result;
    this.result = null;
    if (pv) return;                                     // during the opening frames: dropped
    if (id === 101) this.page = Math.max(1, this.page - 1);
    else if (id === 102) this.page = Math.min(PAGES, this.page + 1);
    else if (id >= 501 && id < 501 + PER_PAGE * 3) this._thumbChosen(id - 501);
  }

  /** sub_00417560: the slide, then pointer, hover and clicks, then the frames of the buttons and the fades. */
  _base() {
    if (this.slide) {
      this.slide.step();
      this.panelUp = this.slide.cur;
      if (this.slide.done) {
        this.slide = null;
        if (this.state === 1) this.state = 3;
        else if (this.state === 4) this.state = 0;
      }
    }
    // the buttons' frames move first, so a press started below shows its frame for the full 4 frames
    this._stepButtons();
    if (this.state === 3 && this.inputOn) {
      this._hitTest();
      // pointing (sub_00416880): the arrows play towards their lit frame and back
      for (const ctl of [CTL_PREV, CTL_NEXT]) this.buttons[ctl].target = this.hotButton === ctl ? ALBUM.hoverLast : 0;
      if (this._edgeL) this._click();
    }
    this._stepFades();
  }

  _panelTop() { return WIN_H - this.panelUp - ALBUM.panel.h; }

  /** sub_00417130: buttons first, then the twelve slots (not while a thumbnail click is outstanding). */
  _hitTest() {
    const mx = this._lastMouse.x - ALBUM.left;
    const my = this._lastMouse.y - this._panelTop();
    const inside = (x, y, w, h) => mx >= x && mx < x + w && my >= y && my < y + h;
    this.hotButton = -1;
    this.hotSlot = -1;
    for (const [ctl, B] of [[CTL_PREV, ALBUM.prev], [CTL_NEXT, ALBUM.next], [CTL_CLOSE, ALBUM.close]]) {
      if (inside(B.x, B.y, B.w, B.h)) { this.hotButton = ctl; return; }
    }
    if (!this.slotsDead) {
      for (let i = 0; i < PER_PAGE; i++) {
        if (inside(ALBUM.colX[i % 4], ALBUM.rowY[Math.trunc(i / 4)], ALBUM.cell.w, ALBUM.hotH)) { this.hotSlot = i; return; }
      }
    }
    // a finger: the close box's margin, where nothing else is (the port's)
    const F = ALBUM.closeFinger;
    if (this.host.finger && inside(F.x, F.y, F.w, F.h)) this.hotButton = CTL_CLOSE;
  }

  /** sub_00417470: a left click on a button starts its press; on a slot it is a thumbnail click (sub_00417300). */
  _click() {
    this._edgeL = false;
    if (Object.values(this.buttons).some((b) => b.press > 0)) return;
    if (this.hotButton >= 0) {
      this.buttons[this.hotButton].press = ALBUM.pressFrames;
      return;
    }
    if (this.hotSlot >= 0) {
      const slot = this.hotSlot;
      this.slotsDead = true;
      this.number = 501 + slot;
      this.result = 501 + slot;
    }
  }

  _stepButtons() {
    for (const [ctl, b] of Object.entries(this.buttons)) {
      const n = Number(ctl);
      if (b.press > 0) {
        b.press -= 1;
        if (b.press > 0) continue;
        // the press has played: the arrows hand their page turn to the next frame, the close box ends select
        if (n === CTL_CLOSE) {
          if (this._select) {
            this.number = 999;
            this._signal();
          }
        } else {
          b.frame = ALBUM.hoverLast;
          b.tick = 0;
          this.result = n === CTL_PREV ? 101 : 102;
        }
        continue;
      }
      if (n === CTL_CLOSE) continue;
      if (b.frame === b.target) { b.tick = 0; continue; }
      if (++b.tick >= ALBUM.hoverEvery) {
        b.tick = 0;
        b.frame += b.target > b.frame ? 1 : -1;
      }
    }
  }

  /** Which frame a button shows: the press frame while pressed. */
  _buttonFrame(ctl) {
    const b = this.buttons[ctl];
    if (b.press > 0) return ctl === CTL_CLOSE ? 1 : 8;
    return ctl === CTL_CLOSE ? 0 : b.frame;
  }

  /**
   * Fades run per drawn frame and belong to the first picture of a control only: a button showing another
   * frame, or a hidden thumbnail, keeps its fade where it is.
   */
  _stepFades() {
    for (let ctl = 0; ctl < CTL_COUNT; ctl++) {
      if (this._drawsFirstSprite(ctl)) this.fades[ctl].advance();
    }
  }

  _drawsFirstSprite(ctl) {
    if (ctl === CTL_PANEL) return true;
    if (ctl === CTL_PREV || ctl === CTL_NEXT || ctl === CTL_CLOSE) return this._buttonFrame(ctl) === 0;
    if (ctl >= CTL_THUMB && ctl < CTL_THUMB + PER_PAGE) return this.thumbShown[ctl - CTL_THUMB];
    if (ctl === CTL_HOVER) return this.hoverSlot >= 0;
    return false;
  }

  /**
   * A thumbnail click, the frame after it (sub_00409ed0). A picture that is not unlocked does nothing.
   * In the original the slots then stay dead until the album is reopened, since nothing re-arms them; the
   * port wakes them again so the other thumbnails keep working. One with a setJump entry of n = 0 returns
   * to the script; any other opens the preview.
   */
  _thumbChosen(slot) {
    const name = this.names[slot];
    if (!name || !this.unlocked[slot]) {
      this.slotsDead = false;
      return;
    }
    const stem = stemOf(name);
    const k = this.jumps.findIndex((j) => sameText(j.name, stem));
    this.c1 = k;
    this.jumpN = k >= 0 ? this.jumps[k].n : 0;
    if (k >= 0 && this.jumpN === 0) {
      this._signal();
      return;
    }
    this._startPreview(slot);
  }

  // ---------------------------------------------------------------- the zoom preview

  _startPreview(slot) {
    this._disarm();                                     // sub_00416720
    const gen = this._gen;
    const pv = { slot, name: this.names[slot], loading: true, img: null, open: false, rest: false, closing: false };
    this.pv = pv;
    Promise.resolve(this.host.loadPic(stemOf(pv.name))).then((pic) => {
      if (gen !== this._gen || this.pv !== pv) return;
      pv.loading = false;
      pv.pic = pic || null;
    }).catch(() => {
      if (gen !== this._gen || this.pv !== pv) return;
      pv.loading = false;
      pv.pic = null;
    });
  }

  /** sub_00407950: the start rectangle (the slot's thumbnail, as the original works it out) and the rest size. */
  _previewRects(pv) {
    const r = pv.h / pv.w;
    pv.startSize = [PREVIEW.startW, round(PREVIEW.startW * r)];
    pv.restSize = [WIN_W, round(WIN_W * r)];
    // the y here mixes the panel's y-up position into a y-down sum: the picture starts and ends 20 px
    // below the thumbnail; kept
    pv.startPos = [
      round(ALBUM.left) + ALBUM.colX[pv.slot % 4],
      round(WIN_H) - ALBUM.rowY[Math.trunc(pv.slot / 4)] - round(this.panelUp) - pv.startSize[1],
    ];
  }

  _startOpen(pv) {
    const pic = pv.pic;
    if (!pic || !pic.img || !(pic.w > 0) || !(pic.h > 0)) {
      // no picture (not a case the original has): the album takes input again
      this.pv = null;
      this._arm();
      return;
    }
    this._openPreview(pv);
  }

  /** sub_00408340: the picture is in; it grows from its thumbnail while the panel fades out. */
  _openPreview(pv) {
    pv.img = pv.pic.img;
    pv.w = pv.pic.w;
    pv.h = pv.pic.h;
    this._previewRects(pv);
    const restH = pv.restSize[1];
    pv.restPos = [0, restH <= WIN_H ? Math.trunc((WIN_H - restH) / 2) : roundAway(WIN_H - restH)];
    pv.firstRest = true;                                // (A+0xacc)
    this.zoom = 1;
    pv.pos = new Ease(pv.startPos, pv.restPos, PREVIEW.openN);         // (A+0xae0)
    pv.size = new Ease(pv.startSize, pv.restSize, PREVIEW.openN);      // (A+0xb1c)
    pv.alpha = new Ease([PREVIEW.startAlpha], [255], PREVIEW.openN);   // (A+0xb58)
    pv.pan = new Ease(pv.restPos, pv.restPos, 0);                      // (A+0xb94), already there
    pv.edgeOn = true;                                   // (A+0xac0)
    pv.region = 1;                                      // (A+0xac4) no region yet: the first one counts
    pv.open = true;                                     // (A+0xab0)
    pv.rest = false;                                    // (A+0xab4)
    pv.closing = false;                                 // (A+0xab8)
    for (const f of this.fades) f.fadeOut();
  }

  /** The preview part of sub_0040a210: animators, sub_00407060, and what the frame draws. */
  _previewFrame() {
    const pv = this.pv;
    if (!pv || (!pv.open && !pv.closing)) return;
    if (pv.open) {
      pv.pos.step();
      pv.size.step();
      pv.alpha.step();
      this._previewRest(pv);
      pv.drawW = pv.size.cur[0];
      pv.drawH = pv.size.cur[1];
      pv.drawA = Math.trunc(pv.alpha.cur[0]);
      if (pv.alpha.done) {
        pv.rest = true;
        pv.pan.step();
        [pv.drawX, pv.drawUp] = pv.pan.cur;
      } else {
        [pv.drawX, pv.drawUp] = pv.pos.cur;
      }
      pv.draw = true;
      return;
    }
    // shrinking back (A+0xab8)
    pv.pos.step();
    pv.size.step();
    pv.alpha.step();
    if (pv.pos.done && pv.size.done && pv.alpha.done) {
      this.pv = null;
      return;
    }
    [pv.drawX, pv.drawUp] = pv.pos.cur;
    pv.drawW = pv.size.cur[0];
    pv.drawH = pv.size.cur[1];
    pv.drawA = Math.trunc(pv.alpha.cur[0]);
    pv.draw = true;
  }

  /** Height of the picture at a zoom. */
  _zoomH(pv, zoom) { return WIN_W * zoom * pv.h / pv.w; }

  /** sub_00406f00: centred if it fits, else its top edge at the window's top. */
  _topY(pv) {
    const hz = this._zoomH(pv, this.zoom);
    const v = (WIN_H - hz) / 2;
    return v > 0 ? v : WIN_H - hz;
  }

  /** sub_00406f90: centred if it fits, else its bottom edge at the window's bottom. */
  _bottomY(pv) {
    const hz = this._zoomH(pv, this.zoom);
    return WIN_H > hz ? (WIN_H - hz) / 2 : 0;
  }

  /** sub_00407060, every frame once the picture is fully open: middle button, first-rest setup, wheel. */
  _previewRest(pv) {
    if (!pv.rest) return;
    if (this._middle) {
      // back to the plain fitted picture at once; a fit mode's placement is lost
      this._middle = false;
      this._wheel = 0;
      this.zoom = 1;
      pv.pan.set(pv.restPos, pv.restPos, 0);
      pv.size.set(pv.restSize, pv.restSize, 0);
    }
    if (pv.firstRest && pv.size.done) {
      pv.firstRest = false;
      this.msgShown = true;
      this.msgWheeled = false;
      this.msgFade.fadeIn();
      this._fitMode(pv);
    }
    if (this._wheel !== 0) {
      if (this.msgShown && !this.msgWheeled) {
        this.msgWheeled = true;
        this.msgFade.fadeOut();
      }
      this._wheelZoom(pv, this._wheel);
      this._wheel = 0;
    }
    // every frame ends with the zoom remembered as the previous one (0x407492)
    this.zoomPrev = this.zoom;
  }

  /** The placement the setJump entry's n asks for (0x4fffe4): 1 right-aligned, 2 left-aligned, 3 bottom. */
  _fitMode(pv) {
    const mode = this.jumpN;
    if (mode !== 1 && mode !== 2 && mode !== 3) return;
    const [cx, cy] = pv.pan.cur;
    if (mode === 1 || mode === 2) {
      // the zoom that makes the picture 554 high
      this.zoom = Math.fround((pv.size.cur[0] / pv.size.cur[1]) * PREVIEW.fitK);
      const tx = mode === 1 ? WIN_W - WIN_W * this.zoom : cx;
      pv.pan.set([cx, cy], [tx, this._topY(pv)], PREVIEW.fitN);
      this._resize(pv, PREVIEW.fitN);
    } else {
      pv.pan.set([cx, cy], [cx, this._bottomY(pv)], PREVIEW.fitN);
    }
  }

  /**
   * The wheel: +0.3 up, -0.6 down (not below 1), the spot under the pointer kept there. The original
   * moves the picture by pointer * (new zoom - old zoom), which keeps that spot only while the picture is
   * unzoomed at the window's corner; zoomed or moved, each step slides it off towards the bottom left.
   * The port scales the picture about the pointer instead.
   */
  _wheelZoom(pv, dir) {
    if (dir > 0) this.zoom = Math.fround(this.zoom + PREVIEW.zoomUp);
    else {
      this.zoom = Math.fround(this.zoom - PREVIEW.zoomDown);
      if (this.zoom < 1) this.zoom = 1;
    }
    const z = this.zoom;
    // the pointer in the original's 1024-wide y-up space (sub_00457800); for a pinch, the point between the fingers
    const at = this._wheelAt || this._lastMouse;
    this._wheelAt = null;
    const mx = Math.trunc(at.x);
    const my = Math.trunc(WIN_H - at.y);
    const [cx, cy] = pv.pan.cur;
    // from the size on screen now, so that a step taken while the last one still glides stays true
    const [w0, h0] = pv.size.cur;
    const kx = w0 > 0 ? (WIN_W * z) / w0 : 1;
    const ky = h0 > 0 ? (pv.restSize[1] * z) / h0 : 1;
    const [x, y] = this._keepIn(pv, Math.fround(mx - (mx - cx) * kx), Math.fround(my - (my - cy) * ky), z);
    pv.pan.set([cx, cy], [x, y], PREVIEW.wheelN);
    this._resize(pv, PREVIEW.wheelN);
  }

  /** The picture's place (x, y up) kept inside the window at zoom `z`: no edge in from the window's, and centred if it fits. */
  _keepIn(pv, x, y, z) {
    const minX = WIN_W - WIN_W * z;
    if (x > 0) x = 0;
    if (x < minX) x = minX;
    const hz = this._zoomH(pv, z);
    if (hz > WIN_H) {
      if (y > 0) y = 0;
      if (y < WIN_H - hz) y = WIN_H - hz;
    } else if (!(y > 0 && y <= (WIN_H - hz) / 2)) {
      y = (WIN_H - hz) / 2;
    }
    return [x, y];
  }

  /** The size animator to the picture's size at the current zoom, stepped once at once (0x40744c). */
  _resize(pv, n) {
    pv.size.set(pv.size.cur, [WIN_W * this.zoom, pv.restSize[1] * this.zoom], n);
    pv.size.step();
  }

  /**
   * sub_00407b40, at the start of every frame once the picture is open: a click of either button closes
   * it; otherwise the pointer's region of the window decides where the picture glides (80 frames), each
   * time the pointer moves into another region.
   */
  _previewInput() {
    const pv = this.pv;
    if (this._edgeL || this._edgeR) {
      // the click is used up here and reaches nothing else
      this._edgeL = this._edgeR = false;
      this._closePreview(pv);
      return;
    }
    if (!pv.edgeOn || !pv.size.done || !pv.alpha.done) return;
    const mx = Math.trunc(this._lastMouse.x);
    const my = Math.trunc(WIN_H - this._lastMouse.y);
    const col = mx > PREVIEW.rightAbove ? 1 : mx >= PREVIEW.leftBelow ? 3 : 2;   // 1 right, 2 left, 3 centre
    let region;
    if (my > WIN_H / 2 + PREVIEW.band) region = 10 + col;
    else if (my < WIN_H / 2 - PREVIEW.band) region = 20 + col;
    else region = col === 1 ? 3 : col === 2 ? 4 : 0;
    if (region === pv.region) return;
    pv.region = region;
    const [cx, cy] = pv.pan.cur;
    const tx = col === 1 ? WIN_W - WIN_W * this.zoom : col === 2 ? 0 : cx;
    if (region >= 20) pv.pan.set([cx, cy], [tx, this._bottomY(pv)], PREVIEW.edgeN);
    else if (region >= 10) pv.pan.set([cx, cy], [tx, this._topY(pv)], PREVIEW.edgeN);
    else if (region === 0) pv.pan.set([cx, cy], [cx, cy], 0);   // the middle stops it where it is
    else pv.pan.set([cx, cy], [tx, cy], PREVIEW.edgeN);
  }

  /** sub_00407b40's close (0x407e45): shrink back to the start rectangle; the panel fades in, select is armed. */
  _closePreview(pv) {
    this._previewRects(pv);
    pv.size.set(pv.size.cur, pv.startSize, PREVIEW.openN);
    pv.pos.set(pv.pan.cur, pv.startPos, PREVIEW.openN);
    pv.open = false;
    pv.rest = false;
    pv.closing = true;
    this.msgShown = false;
    for (const f of this.fades) f.fadeIn();
    this._arm();
  }

  /** The hint for a finger, of the size of `base` (msg0001), lettered once for each language. */
  _fingerMsg(base) {
    const lang = this.host.lang;
    const c = this._fingerHint;
    if (c && c.lang === lang && c.width === base.width && c.height === base.height) return c.img;
    const img = fingerHint(lang, base.width, base.height);
    this._fingerHint = { lang, width: base.width, height: base.height, img };
    return img;
  }

  // ---------------------------------------------------------------- painting

  paint(ctx) {
    if (this.hidden || this.state === 0) return;
    const host = this.host;
    const save = { a: ctx.globalAlpha, op: ctx.globalCompositeOperation };
    const px = ALBUM.left;
    const top = this._panelTop();
    const S = ALBUM.shift;
    const art = this.panelArt || this.panelBase;
    const piece = (ctl, img, sx, sy, w, h, dx, dy, blend = 'source-over', k = 1) => {
      const f = this.fades[ctl];
      if (!img || f.gone) return;
      ctx.globalAlpha = f.alpha;
      ctx.globalCompositeOperation = blend;
      host.drawQuad(ctx, img, sx + S, sy, w, h, dx, dy, w * k, h * k);
    };
    const button = (ctl, B, k = 1, shift = 0) => {
      const fr = this._buttonFrame(ctl);
      const [sx, sy] = B.frames[fr];
      // drawn `k` times its size about its own middle, `shift` right of it (the close box, for a finger)
      const dx = px + B.x - (B.w * (k - 1)) / 2 + shift;
      const dy = top + B.y - (B.h * (k - 1)) / 2;
      if (fr === 0) piece(ctl, art, sx, sy, B.w, B.h, dx, dy, 'source-over', k);
      else if (art) {
        // frames other than the first are separate pictures the fades do not touch
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        host.drawQuad(ctx, art, sx + S, sy, B.w, B.h, dx, dy, B.w * k, B.h * k);
      }
    };

    if (art) {
      const P = ALBUM.panel;
      piece(CTL_PANEL, art, P.x, P.y, P.w, P.h, px, top);
      button(CTL_PREV, ALBUM.prev);
      button(CTL_NEXT, ALBUM.next);
      if (host.finger) button(CTL_CLOSE, ALBUM.close, ALBUM.closeFinger.scale, ALBUM.closeFinger.dx);
      else button(CTL_CLOSE, ALBUM.close);
    }
    const again = this._sheetAgain;
    if (again && !this.sheet && performance.now() >= again.at) {
      if (again.gen === this._pageGen && again.outer === this._gen) this._askSheet(again.wait);
      else this._sheetAgain = null;
    }
    if (this.sheet) {
      for (let i = 0; i < PER_PAGE; i++) {
        if (!this.thumbShown[i]) continue;
        const cx = (i % 3) * ALBUM.cell.w;
        const cy = Math.trunc(i / 3) * ALBUM.cell.h;
        piece(CTL_THUMB + i, this.sheet, cx, cy, ALBUM.cell.w, ALBUM.cell.h,
          px + ALBUM.colX[i % 4], top + ALBUM.rowY[Math.trunc(i / 4)]);
      }
    }
    if (art && this.hoverSlot >= 0) {
      const H = ALBUM.hover;
      const s = this.hoverSlot;
      piece(CTL_HOVER, art, H.x, H.y, H.w, H.h, px + ALBUM.colX[s % 4], top + ALBUM.rowY[Math.trunc(s / 4)], 'lighter');
    }

    // captions: every slot, never faded, built straight on their own picture (no +1)
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const C = ALBUM.caption;
    for (let i = 0; i < PER_PAGE; i++) {
      const c = this.captions[i];
      if (!c) continue;
      host.drawQuad(ctx, c, 0, 0, C.w, C.h, px + ALBUM.colX[i % 4], top + ALBUM.rowY[Math.trunc(i / 4)] + C.dy, C.w, C.h);
    }

    const pv = this.pv;
    if (pv && pv.draw && pv.img && (pv.open || pv.closing)) {
      ctx.globalAlpha = pv.drawA / 255;
      host.drawQuad(ctx, pv.img, 0, 0, pv.w, pv.h, pv.drawX, WIN_H - pv.drawUp - pv.drawH, pv.drawW, pv.drawH);
    }

    // a finger has no wheel: its hint says to pinch and drag instead (the port's)
    const msg = this.art && this.art.msg && (host.finger ? this._fingerMsg(this.art.msg) : this.art.msg);
    if (this.msgShown && msg && !this.msgFade.gone) {
      ctx.globalAlpha = this.msgFade.alpha;
      const w = msg.width;
      const h = msg.height;
      host.drawQuad(ctx, msg, 0, 0, w, h, (WIN_W - w) / 2, WIN_H - ALBUM.msgUp - h, w, h);
    }

    ctx.globalAlpha = save.a;
    ctx.globalCompositeOperation = save.op;
  }
}
