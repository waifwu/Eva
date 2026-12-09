/**
 * The pause panel. This one is the port's own: the original has no pause. It holds everything the port adds
 * to the game (language, pacing, Skip, quick save, the log, the chapter list, the flowchart of the choices,
 * sound levels, save files in and out) and the two commands of the original's window menu, Exit and full
 * screen.
 *
 * It is made to look like a panel of the game. The body is the save panel's own picture (savpnl2), slides in
 * the way that panel does and keeps its RETURN button (savpnl1), which here goes back to the game. The plate
 * says PAUSE PANEL instead, and where the save panel has its three levers this one has three lamp keys, each a
 * copy of RETURN's frame with a lamp of its own. The screen shows lists: white lettering, the choice
 * window's orange bar (select1) on the row under the pointer, and line work in the orange of the save
 * panel's display.
 *
 * The flowchart is the one page that is not on the panel's screen: it takes the whole of the game's window,
 * drawn as that screen is (the honeycomb, the head with its warning stripes, the orange line work), and goes
 * back to the panel with Esc or a right click.
 *
 * It keeps its own time: the stage stops stepping the game while this is up, but steps this.
 */
import { PANEL_FRAME } from './panel-save.js';
import { panelWords } from './ui-words.js';
import { FlowView } from './panel-flow.js';

const FRAME = PANEL_FRAME;
const W = 800;
const H = 600;

const ORANGE = '#f39800';
const ORANGE_DEEP = '#8a4f00';
const AMBER = '#ffbe3c';
const WHITE = '#f4f4ec';
const GREY = '#6a6a62';
const SCREEN_ALPHA = 234;        // the save panel's own is 204
const ART_RETRY_MS = 2000;       // between two tries for the panel's pictures, when they did not come
const SERIF = '"Times New Roman", Times, "Hiragino Mincho ProN", "Yu Mincho", "MS PMincho", serif';

// Places on the panel, in its own 800 x 600.
const L = {
  screen: { x: 54, y: 88, w: 572, h: 457 },
  head: { x: 72, y: 101, h: 26, titleX: 126, base: 123, ruleY: 134 },
  list: { x: 74, y: 146, w: 532, rowH: 38, pitch: 43, rows: 8 },
  log: { pitch: 56, rows: 6 },
  foot: { ruleY: 499, base: 523 },
  scroll: { w: 20, gap: 8 },
  gauge: { x: 250, w: 200, segs: 20, h: 16 },
  // The save panel's plate: its lettering sits in these columns and rows, and the row above is plain.
  plate: { x0: 30, x1: 302, y0: 25, y1: 58, from: 22, base: 55, capPx: 41, maxW: 266, left: 35 },
  // The strip of the panel that holds RETURN's frame, copied upwards four times over the levers, down to
  // RETURN's own. Set closer than the strip is high: each copy's plain metal at the top goes under the one
  // above it, so every frame shows whole.
  band: { x: 651, y: 446, w: 124, h: 95, firstY: 84, pitch: 89, count: 4 },
  // Inside one copy of that strip: the frame's lettering, the line right of it, the lamp, where a click counts.
  key: {
    label: { x: 17, y: 14, w: 55, h: 11, textX: 20, base: 24 },
    line: { y: 19, h: 3, to: 72 },
    lamp: { x: 31, y: 42, w: 52, h: 22 },
    hit: { x: 6, y: 17, w: 113, h: 74 },
  },
  ret: { x: 656, y: 448, w: 112, h: 80 },
  // The tab at the top of the window. For a finger (the port's) it stays out in a scene, and takes a touch
  // `fingerPad` left of it, right to the window's edge and `fingerH` down.
  tab: { w: 118, h: 26, right: 14, zone: 46, fingerPad: 30, fingerH: 50 },
  // A finger (the port's): the scroll bar's arrows are this high, and the bar reaches out to the screen's right
  // edge and `barLeft` (on the flowchart `flowBarLeft`) left of it, short of the rows; a row takes the gap under it.
  finger: { arrowH: 40, barLeft: 6, flowBarLeft: 6 },
};

// The flowchart's page, over the whole of the game's window (1024 x 666) rather than in the panel. The chart
// is drawn `k` times its own size in `flow`, centred between the window's left edge and the scroll bar, with
// room at the left for the mark by the step the game is at; `right` is where the head's and foot's lines end.
const FULL = {
  w: 1024,
  h: 666,
  right: 984,
  head: { x: 40, y: 22, h: 26, titleX: 94, base: 44, ruleY: 55 },
  foot: { ruleY: 624, base: 648 },
  flow: { x: 64, y: 66, w: 868, h: 550, k: 1.3, clipX: 40 },
  bar: { x: 964, y: 70, h: 546 },
};
const FULL_SCREEN = { x: 0, y: 0, w: FULL.w, h: FULL.h };
const WHEEL_STEP = 40;           // the wheel's pixels to a step of the flowchart's scroll (a mouse's notch is 100)

// A pick in the hint's list: its number's box, the room the menu's button word takes at least and at most,
// and at most for where it leads.
const HINT_ROW = { box: { x: 10, w: 28, h: 22 }, verbW: 64, verbMax: 150, toMax: 200 };

// The choice window's bar (select1): a 59-px band in pieces, as stage.js cuts it.
const BAR = { h: 59, rows: [59, 118], left: [0, 64], mid: [64, 249], tile: [241, 8], right: [313, 64], lineFrom: 33, lineW: 310, centre: 28 };

// A line's picture in the log: its lettering starts this far into the row and is drawn at this scale, the
// same for a line of one row of lettering and of two (which is no longer shrunk to the height of one).
const LOG_PIC = { top: 18, scale: 0.65 };

/** The part of a line's picture that has lettering (or its shadow) on it. */
function inkBox(img) {
  const w = img.width;
  const h = img.height;
  const all = { img, sx: 0, sy: 0, sw: w, sh: h };
  try {
    const c = makeCanvas(w, h);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const a = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (a[(y * w + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return all;
    return { img, sx: x0, sy: y0, sw: x1 - x0 + 1, sh: y1 - y0 + 1 };
  } catch {
    return all;
  }
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * `s` in lines no wider than `w` in `font`, at most `max` of them (the last one takes what is left and is
 * narrowed to fit when drawn). Japanese, which has no spaces, breaks between any two letters.
 */
function wrap(ctx, s, w, font, max) {
  ctx.font = font;
  const words = /\s/.test(s) ? s.split(/(?<=\s)/) : [...s];
  const lines = [''];
  for (const word of words) {
    const at = lines.length - 1;
    const tried = lines[at] + word;
    if (lines[at] && ctx.measureText(tried.trimEnd()).width > w && lines.length < max) lines.push(word.trimStart());
    else lines[at] = tried;
  }
  return lines.map((l) => l.trim());
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const inside = (r, m) => m.x >= r.x && m.x < r.x + r.w && m.y >= r.y && m.y < r.y + r.h;

export class PausePanel {
  constructor(host) {
    this.host = host;
    this.model = null;       // set by the page: what the keys and the lists hold and do
    this._art = null;
    this._artP = null;
    this._state = 0;         // 0 closed, 1 sliding in, 2 sliding out, 3 open
    this._frame = 0;
    this._wantOpen = false;
    this._artWait = 0;       // counts the waits for the pictures: one given up is not taken up by a later one
    this._page = 'main';
    this._rows = [];
    this._keys = [];
    this._title = '';
    this._hint = '';
    this._note = '';
    this._noteT = 0;
    this._scroll = 0;
    this._hover = null;      // { kind, i }
    this._flash = null;      // { kind, i, t }: the row or key clicked last
    this._ret = { seq: null, t: 0 };
    this._leftDown = false;
    this._drag = null;       // { kind: 'gauge', i } or { kind: 'thumb', y, top }
    this._wheel = 0;
    this._wheelPx = 0;       // on the flowchart: how far the wheel has turned, not yet scrolled
    this._touchPx = 0;       // how far a finger's stroke has moved the list, short of a row
    this._touchRows = 0;     // rows a finger's stroke has moved the list, not yet scrolled
    this._lines = new Map(); // url -> picture of a line, for the log
    this._bars = new Map();
    this._tabK = 0;          // how far the tab at the top of the window is out, 0..1
    this._flow = new FlowView();
    this._flowY = 0;         // how far down the flowchart is shown, in pixels; it glides to the scroll's place
    this._clock = 0;
    this._ensureArt();
  }

  // ---------------------------------------------------------------- from the page

  get visible() { return this._state !== 0 || this._wantOpen; }
  get open() { return this._state === 3; }

  show() {
    if (this._state === 1 || this._state === 3) return;
    if (!this._art) {
      this._awaitArt();
      return;
    }
    this._page = 'main';
    this._scroll = 0;
    this._hover = null;
    this._flash = null;
    this._drag = null;
    this._leftDown = false;
    this._note = '';
    this._ret = { seq: null, t: 0 };
    this.refresh();
    this._state = 1;
    this._frame = 0;
  }

  /**
   * The panel is wanted before its pictures are in: it opens when they are. Pictures that did not come are
   * asked for again after a while, not at once, and only for as long as the panel is still wanted.
   */
  _awaitArt() {
    if (this._wantOpen) return; // waiting already
    this._wantOpen = true;
    const turn = ++this._artWait;
    const ask = () => {
      this._ensureArt().catch(() => null).then(() => {
        if (turn !== this._artWait || !this._wantOpen) return;
        if (this._art) {
          this._wantOpen = false;
          this.show();
          return;
        }
        setTimeout(() => { if (turn === this._artWait && this._wantOpen) ask(); }, ART_RETRY_MS);
      });
    };
    ask();
  }

  /** Slides out. The page hears of it through `model.closed` when the panel is gone. */
  hide() {
    this._wantOpen = false;
    this._drag = null;
    if (this._state === 0 || this._state === 2) return;
    // from the flowchart (a jump to a place in it) the panel itself goes, with its first page on its screen
    if (this._page === 'flow') { this._page = 'main'; this._scroll = 0; this._hover = null; this._flash = null; this.refresh(); }
    this._state = 2;
    this._frame = 0;
  }

  /** Gone at once (the game was closed). */
  abort() {
    this._wantOpen = false;
    this._state = 0;
    this._drag = null;
    this._lines.clear();
  }

  /** Asks the page again for what the keys and the open list show. */
  refresh() {
    const m = this.model;
    if (!m) return;
    this._keys = m.keys();
    this._rows = m.rows(this._page);
    if (this._page === 'flow') this._flow.set(m.flow ? m.flow() : [], FULL.flow.w / FULL.flow.k);
    this._title = m.title(this._page);
    this._hint = m.hint(this._page);
    this._scroll = clamp(this._scroll, 0, this._maxScroll());
  }

  /** A line under the lists for a while ("saved", "imported"). */
  note(text) {
    this._note = String(text || '');
    this._noteT = 0;
  }

  /** Right click or Esc: out of a list into the first one, out of the first one into the game. */
  back() {
    if (this._wantOpen && this._state === 0) {
      // wanted, but its pictures have not come: the wait is given up and the game goes on
      this._wantOpen = false;
      if (this.model && this.model.closed) this.model.closed();
      return;
    }
    if (this._state !== 3) return;
    if (this._page !== 'main') this._goto('main');
    else if (this.model) this.model.resume();
  }

  _goto(page) {
    this._page = page;
    this._scroll = 0;
    this._wheelPx = 0;
    this._hover = null;
    this._flash = null;
    this._drag = null;
    this.refresh();
    if (page === 'flow') {
      // the chart opens where the game is
      const y = this._flow.focusY() - this._flowSeen() / 2;
      this._scroll = clamp(Math.round(y / this._pitch()), 0, this._maxScroll());
      this._flowY = this._flowTarget();
    }
  }

  // ---------------------------------------------------------------- the pointer

  /** The pointer in the panel's own 800 x 600; on the flowchart's page, in the window's 1024 x 666. */
  _mouse() {
    const m = this.host.mouse;
    if (m.x < 0 || m.y < 0) return null;
    if (this._full()) return { x: m.x, y: m.y };
    return { x: m.x - FRAME.x, y: m.y - this._panelTop() };
  }

  /** True while the flowchart has the whole window. */
  _full() { return this._page === 'flow' && this._state === 3; }

  /** True while nothing of the game shows: the page may hide the enlarged picture of the wide layout. */
  get covers() { return this._full(); }

  /** How much of the chart's height shows at once, in the chart's own pixels. */
  _flowSeen() { return FULL.flow.h / FULL.flow.k; }

  /** Acts at once, in the click itself: full screen, a file to pick and a file to save need that of a browser. */
  pointerDown(button) {
    if (this._state !== 3) return true;
    if (button === 2) { this.back(); return true; }
    if (button !== 0) return true;
    this._leftDown = true;
    const m = this._mouse();
    const h = m ? this._hit(m) : null;
    if (!h) return true;
    if (h.kind === 'return') {
      this._ret = { seq: 'press', t: 0 };
      if (this.model) this.model.resume();
    } else if (h.kind === 'key') {
      const k = this._keys[h.i];
      if (k && !k.disabled) {
        this._flash = { kind: 'key', i: h.i, t: 0 };
        // a key with a page behind it opens it, and from it goes back to the first one
        if (k.page) this._goto(this._page === k.page ? 'main' : k.page);
        else { k.act(); this.refresh(); }
      }
    } else if (h.kind === 'row') {
      const row = this._rows[h.i];
      if (!row || row.disabled || row.still) return true;
      if (row.gauge !== undefined) {
        if (this._gaugeSet(h.i, m, true)) this._drag = { kind: 'gauge', i: h.i };
        return true;
      }
      this._flash = { kind: 'row', i: h.i, t: 0 };
      if (row.page) this._goto(row.page);
      else if (row.act) { row.act(); this.refresh(); }
    } else if (h.kind === 'flow') {
      const act = this._flow.act(h.i);
      if (act) {
        this._flash = { kind: 'flow', i: h.i, t: 0 };
        act();
        this.refresh();
      }
    } else if (h.kind === 'up') {
      this._scrollBy(-1);
    } else if (h.kind === 'down') {
      this._scrollBy(1);
    } else if (h.kind === 'thumb') {
      this._drag = { kind: 'thumb', y: m.y, top: this._scroll };
    } else if (h.kind === 'track') {
      this._scrollBy(m.y < this._barGeom().thumb.y ? -this._perPage() : this._perPage());
    }
    return true;
  }

  pointerUp(button) {
    if (button !== 0) return;
    this._leftDown = false;
    this._drag = null;
  }

  /**
   * A finger's stroke on the page, `dy` of the window's pixels up since the last (`fresh` at its start): the
   * list goes with the finger, a row for every row's height it moves (the flowchart's rows drawn enlarged).
   */
  touchScroll(dy, fresh) {
    if (this._state !== 3) return true;
    if (fresh) this._touchPx = 0;
    const px = this._pitch() * (this._full() ? FULL.flow.k : 1);
    this._touchPx += dy;
    const n = Math.trunc(this._touchPx / px);
    if (n) { this._touchRows += n; this._touchPx -= n * px; }
    return true;
  }

  /**
   * True when a press where the pointer is takes hold of something a drag moves: a gauge, the scroll bar's
   * thumb. `still` (a finger held without moving): the scroll bar's arrows and track too, which a press
   * steps, so that holding one is not taken for the right button.
   */
  holdsAt(still = false) {
    if (this._state !== 3) return false;
    const m = this._mouse();
    const h = m ? this._hit(m) : null;
    if (!h) return false;
    if (h.kind === 'thumb') return true;
    if (still && (h.kind === 'up' || h.kind === 'down' || h.kind === 'track')) return true;
    const row = h.kind === 'row' ? this._rows[h.i] : null;
    return !!row && !row.disabled && !row.still && row.gauge !== undefined;
  }

  wheel(deltaY) {
    if (this._state !== 3) return true;
    // the flowchart, a long page, goes by how far the wheel turned: several notches can come between two frames
    if (this._page === 'flow') this._wheelPx += deltaY;
    else if (Math.abs(deltaY) > 1) this._wheel = deltaY > 0 ? 1 : -1;
    return true;
  }

  /**
   * True when the pointer is on the tab that hangs from the top of the window. A finger (the port's) has it
   * a little round its edges too: from the window's right edge, and down to just short of the SAVE lever of a
   * save panel open under it.
   */
  tabHit() {
    if (this.visible || this._tabK < 0.6) return false;
    const m = this.host.mouse;
    const r = this._tabRect();
    if (m.x >= r.x && m.x < r.x + r.w && m.y >= r.y && m.y < r.y + r.h) return true;
    return this.fingerAtTab();
  }

  /**
   * The port's: a finger's last tap was at the tab's corner, out or not. A finger points nowhere between
   * taps, so the tab comes down at a tap there (taken by the stage, so the line stays) and the next opens
   * the panel; a tap anywhere else sends it back up, as the mouse leaving the top edge does.
   */
  fingerAtTab() {
    if (!this.host.finger || this.visible || !this.model || !this.model.canOpen()) return false;
    const m = this.host.mouse;
    const r = this._tabRect();
    const T = L.tab;
    return m.x >= r.x - T.fingerPad && m.x < this.host.viewW && m.y >= r.y && m.y < r.y + T.fingerH;
  }

  _tabRect() {
    const T = L.tab;
    return { x: this.host.viewW - T.right - T.w, y: this.host.topInset, w: T.w, h: T.h };
  }

  // ---------------------------------------------------------------- what is where

  _perPage() {
    if (this._page === 'log') return L.log.rows;
    if (this._page === 'flow') return Math.floor(this._flowSeen() / this._pitch());
    // the first list and the settings have a row more than the others show; their rows are set closer instead
    if (this._page === 'main' || this._page === 'settings') return Math.max(L.list.rows, this._rows.length);
    return L.list.rows;
  }

  _pitch() {
    if (this._page === 'log') return L.log.pitch;
    if ((this._page === 'main' || this._page === 'settings') && this._rows.length > L.list.rows) return Math.floor((L.list.rows * L.list.pitch) / this._rows.length);
    return L.list.pitch;
  }

  /** How many steps the scroll bar counts: rows, or for the flowchart a row's height of it each. */
  _total() {
    if (this._page !== 'flow') return this._rows.length;
    return this._perPage() + Math.ceil(Math.max(0, this._flow.height - this._flowSeen()) / this._pitch());
  }

  _maxScroll() { return Math.max(0, this._total() - this._perPage()); }
  _scrolls() { return this._total() > this._perPage(); }

  /** Where the flowchart is shown from for the scroll's place. */
  _flowTarget() {
    return clamp(this._scroll * this._pitch(), 0, Math.max(0, this._flow.height - this._flowSeen()));
  }

  _scrollBy(n) {
    this._scroll = clamp(this._scroll + n, 0, this._maxScroll());
  }

  /** The row at place `k` of the list on screen. */
  _rowRect(k) {
    const w = L.list.w - (this._scrolls() ? L.scroll.w + L.scroll.gap : 0);
    const pitch = this._pitch();
    return { x: L.list.x, y: L.list.y + pitch * k, w, h: pitch - 5 };
  }

  _barGeom() {
    const S = L.scroll;
    const full = this._page === 'flow';
    const x = full ? FULL.bar.x : L.list.x + L.list.w - S.w;
    const y = full ? FULL.bar.y : L.list.y;
    const h = full ? FULL.bar.h : L.list.pitch * L.list.rows - 5;
    const track = { x, y: y + S.w + 3, w: S.w, h: h - 2 * (S.w + 3) };
    const n = this._total();
    const th = Math.max(26, Math.round(track.h * this._perPage() / Math.max(n, 1)));
    const max = this._maxScroll();
    const ty = track.y + (max ? Math.round((track.h - th) * this._scroll / max) : 0);
    return {
      up: { x, y, w: S.w, h: S.w }, down: { x, y: y + h - S.w, w: S.w, h: S.w }, track,
      thumb: { x, y: ty, w: S.w, h: th },
    };
  }

  _keyRect(i, part) {
    const B = L.band;
    const p = L.key[part];
    return { x: B.x + p.x, y: B.firstY + B.pitch * i + p.y, w: p.w, h: p.h };
  }

  _gaugeRect(k) {
    const r = this._rowRect(k);
    return { x: r.x + L.gauge.x, y: r.y + (r.h - L.gauge.h) / 2, w: L.gauge.w, h: L.gauge.h };
  }

  _hit(m) {
    if (this._full()) return this._hitFull(m);
    if (inside(L.ret, m)) return { kind: 'return' };
    for (let i = 0; i < this._keys.length; i++) if (inside(this._keyRect(i, 'hit'), m)) return { kind: 'key', i };
    if (!inside(L.screen, m)) return null;
    if (this._scrolls()) {
      const h = this._barHit(m);
      if (h) return h;
    }
    const n = Math.min(this._perPage(), this._rows.length - this._scroll);
    // a finger: a row takes the gap under it too (the port's)
    const pitch = this._pitch();
    const row = (k) => (this.host.finger ? { ...this._rowRect(k), h: pitch } : this._rowRect(k));
    for (let k = 0; k < n; k++) if (inside(row(k), m)) return { kind: 'row', i: this._scroll + k };
    return null;
  }

  /**
   * The scroll bar's piece under the pointer. A finger (the port's) also has a wider bar, out to the screen's
   * right edge, with taller arrows, where no piece of it is.
   */
  _barHit(m) {
    const b = this._barGeom();
    if (inside(b.up, m)) return { kind: 'up' };
    if (inside(b.down, m)) return { kind: 'down' };
    if (inside(b.thumb, m)) return { kind: 'thumb' };
    if (inside(b.track, m)) return { kind: 'track' };
    if (!this.host.finger) return null;
    const F = L.finger;
    const full = this._page === 'flow';
    const x = b.up.x - (full ? F.flowBarLeft : F.barLeft);
    const w = (full ? FULL.w : L.screen.x + L.screen.w) - x;
    const bottom = b.down.y + b.down.h;
    if (inside({ x, y: b.up.y, w, h: F.arrowH }, m)) return { kind: 'up' };
    if (inside({ x, y: bottom - F.arrowH, w, h: F.arrowH }, m)) return { kind: 'down' };
    if (inside({ x, y: b.thumb.y, w, h: b.thumb.h }, m)) return { kind: 'thumb' };
    if (inside({ x, y: b.up.y, w, h: bottom - b.up.y }, m)) return { kind: 'track' };
    return null;
  }

  /** What is under the pointer on the flowchart's page, `m` in the window's pixels. */
  _hitFull(m) {
    if (this._scrolls()) {
      const h = this._barHit(m);
      if (h) return h;
    }
    const F = FULL.flow;
    if (m.x < F.clipX || m.x >= FULL.bar.x - 8 || m.y < F.y || m.y >= F.y + F.h) return null;
    const id = this._flow.hit((m.x - F.x) / F.k, (m.y - F.y) / F.k + this._flowY);
    return id === null ? null : { kind: 'flow', i: id };
  }

  /** Sets a gauge row from where the pointer is; a little outside the gauge still counts while dragging. */
  _gaugeSet(i, m, strict) {
    const row = this._rows[i];
    const g = this._gaugeRect(i - this._scroll);
    if (strict && (m.x < g.x - 10 || m.x > g.x + g.w + 10)) return false;
    const v = clamp(Math.round(((m.x - g.x) / g.w) * L.gauge.segs) / L.gauge.segs, 0, 1);
    if (v !== row.gauge) {
      row.gauge = v;
      if (row.set) row.set(v);
    }
    return true;
  }

  // ---------------------------------------------------------------- per frame

  step() {
    this._clock++;
    // the tab comes down while the pointer is near the top of the window, or a finger's last tap was at it
    const m = this.host.mouse;
    const can = !this.visible && this.model && this.model.canOpen();
    const want = can && ((m.y >= 0 && m.y < this.host.topInset + L.tab.zone) || this.fingerAtTab()) ? 1 : 0;
    this._tabK = clamp(this._tabK + (want ? 0.2 : -0.2), 0, 1);

    if (this._state === 0) return;
    if (this._ret.seq) this._ret.t++;
    if (this._flash && ++this._flash.t > 14) this._flash = null;
    if (this._note && ++this._noteT > 210) this._note = '';

    if (this._state === 3) {
      if (this._wheel) { this._scrollBy(this._wheel); this._wheel = 0; }
      if (this._touchRows) { this._scrollBy(this._touchRows); this._touchRows = 0; }
      const notches = Math.trunc(this._wheelPx / WHEEL_STEP);
      if (notches) { this._scrollBy(notches); this._wheelPx -= notches * WHEEL_STEP; }
      if (this._page === 'flow') {
        const to = this._flowTarget();
        this._flowY += (to - this._flowY) * 0.35;
        if (Math.abs(to - this._flowY) < 0.5) this._flowY = to;
      }
      const pm = this._mouse();
      if (this._drag && this._leftDown && pm) {
        if (this._drag.kind === 'gauge') this._gaugeSet(this._drag.i, pm, false);
        else {
          const b = this._barGeom();
          const span = b.track.h - b.thumb.h;
          const max = this._maxScroll();
          if (span > 0 && max > 0) this._scroll = clamp(this._drag.top + Math.round(((pm.y - this._drag.y) / span) * max), 0, max);
        }
      }
      const h = pm && !this._drag ? this._hit(pm) : null;
      const wasRet = !!this._hover && this._hover.kind === 'return';
      const isRet = !!h && h.kind === 'return';
      if (isRet !== wasRet && this._ret.seq !== 'press') this._ret = { seq: isRet ? 'in' : 'out', t: 0 };
      this._hover = h;
    } else {
      this._wheel = 0;
      this._wheelPx = 0;
    }

    if (this._state === 1 && ++this._frame >= FRAME.openTops.length) { this._state = 3; this._frame = 0; }
    else if (this._state === 2 && ++this._frame >= FRAME.closeTops.length) {
      this._state = 0;
      this._frame = 0;
      this._lines.clear();
      if (this.model && this.model.closed) this.model.closed();
    }
  }

  _panelTop() {
    if (this._state === 1) return FRAME.openTops[Math.min(this._frame, FRAME.openTops.length - 1)];
    if (this._state === 2) return FRAME.closeTops[Math.min(this._frame, FRAME.closeTops.length - 1)];
    return FRAME.restTop;
  }

  // ---------------------------------------------------------------- drawing

  paint(ctx) {
    this._paintTab(ctx);
    if (this._state === 0 || !this._art) return;
    if (this._full()) { this._paintFull(ctx); return; }
    const { p1, chassis } = this._art;
    const top = this._panelTop();
    const q = (img, sx, sy, r, cell = false) => this.host.drawQuad(ctx, img, sx, sy, r.w, r.h, FRAME.x + r.x, top + r.y, r.w, r.h, cell);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    q(chassis, 0, 0, { x: 0, y: 0, w: W, h: H });
    if (p1) {
      // RETURN, as the save panel shows it: the cover lifts while it is pointed at
      const cells = FRAME.ret.cells;
      const n = cells.length;
      const k = Math.floor(this._ret.t / FRAME.hoverFrames);
      let cell = 0;
      if (this._ret.seq === 'in') cell = Math.min(k, n - 2);
      else if (this._ret.seq === 'out') cell = Math.max(n - 2 - k, 0);
      else if (this._ret.seq === 'press') cell = n - 1;
      q(p1, cells[cell][0] + FRAME.shift, cells[cell][1], L.ret, true);
    }
    ctx.translate(FRAME.x, top);
    for (let i = 0; i < this._keys.length; i++) this._paintLamp(ctx, i);
    ctx.beginPath();
    ctx.rect(L.screen.x, L.screen.y, L.screen.w, L.screen.h);
    ctx.clip();
    this._paintScreen(ctx);
    ctx.restore();
  }

  _paintTab(ctx) {
    if (this._tabK <= 0 || !this._art) return;
    const r = this._tabRect();
    const y = r.y - Math.round((1 - this._tabK) * r.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.globalAlpha = 1;
    this.host.drawQuad(ctx, this._art.tab, 0, this.tabHit() ? r.h : 0, r.w, r.h, r.x, y, r.w, r.h);
    ctx.restore();
  }

  /** A text on one line at (x, y), narrowed as the plates' lettering is and further when it has to fit. */
  _text(ctx, s, x, y, { size = 21, color = WHITE, align = 'left', maxW = 0, squeeze = 0.88, weight = 700, family = null } = {}) {
    ctx.font = `${weight} ${size}px ${family || SERIF}`;
    ctx.textBaseline = 'alphabetic';
    const w = ctx.measureText(s).width;
    let k = squeeze;
    if (maxW && w * k > maxW) k = maxW / w;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, 1);
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(s, 0, 0);
    ctx.restore();
    return w * k;
  }

  _paintLamp(ctx, i) {
    const k = this._keys[i];
    const r = this._keyRect(i, 'lamp');
    const hover = this._hover && this._hover.kind === 'key' && this._hover.i === i && !k.disabled;
    const flash = this._flash && this._flash.kind === 'key' && this._flash.i === i;
    const lit = k.lit || flash || (k.page && this._page === k.page);
    const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    let ink = '#2a281c';
    if (k.disabled) { g.addColorStop(0, '#5b5a48'); g.addColorStop(1, '#4b4a39'); ink = '#3a392c'; }
    else if (lit) { g.addColorStop(0, '#f3e174'); g.addColorStop(0.45, '#ffff9c'); g.addColorStop(1, '#d4c45c'); ink = '#17140a'; }
    else if (hover) { g.addColorStop(0, '#c2bc8c'); g.addColorStop(1, '#aaa268'); }
    else { g.addColorStop(0, '#96926f'); g.addColorStop(1, '#8f8858'); }
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // the housing's shade along the top and the left of the lamp
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(r.x, r.y, r.w, 1);
    ctx.fillRect(r.x, r.y, 1, r.h);
    this._text(ctx, k.text, r.x + r.w / 2 + (flash ? 0.5 : 0), r.y + 17 + (flash ? 0.5 : 0), { size: 16, color: ink, align: 'center', maxW: r.w - 8, squeeze: 0.92 });
    if (lit && !k.disabled) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 44);
      glow.addColorStop(0, 'rgba(255, 236, 130, 0.30)');
      glow.addColorStop(1, 'rgba(255, 236, 130, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(cx - 46, cy - 30, 92, 60);
      ctx.restore();
    }
  }

  /**
   * The screen's honeycomb, its head (warning stripes, the page's name, GAME SUSPENDED, a rule) and its foot
   * (a rule, what the buttons do, the last thing that happened). `S` is the screen, `right` where the lines end.
   */
  _paintFrame(ctx, { S, head: Hd, foot: F, right, grid, hintW: hintMax }) {
    ctx.drawImage(grid, S.x, S.y);
    ctx.drawImage(this._art.stripes, Hd.x, Hd.y);
    this._text(ctx, this._title, Hd.titleX, Hd.base, { size: 27, squeeze: 0.8, maxW: 300 });
    const words = panelWords(this.host.lang);
    const sw = this._text(ctx, words.suspended, right, Hd.base - 9, { size: 12, color: ORANGE, align: 'right', squeeze: 1 });
    if (Math.floor(this._clock / 36) % 2 === 0) {
      // the line under it runs from the words' start to four pixels short of their end
      const lw = Math.round(sw || 112);
      ctx.fillStyle = ORANGE;
      ctx.fillRect(right - lw, Hd.base + 1 - 9, lw - 4, 2);
    }
    this._text(ctx, words.edition, right, Hd.base + 6, { size: 9, color: ORANGE_DEEP, align: 'right', squeeze: 1 });
    ctx.fillStyle = ORANGE;
    ctx.fillRect(Hd.x, Hd.ruleY, right - Hd.x, 2);
    ctx.fillRect(Hd.x, Hd.ruleY + 4, 96, 1);

    ctx.fillStyle = ORANGE_DEEP;
    ctx.fillRect(Hd.x, F.ruleY, right - Hd.x, 1);
    const hintW = this._text(ctx, this._hint, Hd.x, F.base, { size: 13, color: ORANGE, squeeze: 0.95, weight: 400, maxW: hintMax });
    if (this._note) {
      this._text(ctx, this._note, right, F.base, { size: 15, color: AMBER, align: 'right', maxW: right - Hd.x - 40 - hintW });
    }
  }

  _paintScreen(ctx) {
    const S = L.screen;
    this._paintFrame(ctx, { S, head: L.head, foot: L.foot, right: S.x + S.w - 20, grid: this._art.grid, hintW: 250 });
    const n = Math.min(this._perPage(), this._rows.length - this._scroll);
    if (!this._rows.length && this.model) {
      this._text(ctx, this.model.empty(this._page), L.list.x + 16, L.list.y + 28, { size: 18, color: GREY });
    }
    for (let k = 0; k < n; k++) this._paintRow(ctx, k, this._rows[this._scroll + k]);
    if (this._scrolls()) this._paintScroll(ctx);
  }

  /** The flowchart's page over the whole window: the screen's dark and its frame, the chart, the scroll bar. */
  _paintFull(ctx) {
    if (!this._art.gridFull) this._art.gridFull = this._makeGrid(FULL.w, FULL.h, 14);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, FULL.w, FULL.h);
    this._paintFrame(ctx, { S: FULL_SCREEN, head: FULL.head, foot: FULL.foot, right: FULL.right, grid: this._art.gridFull, hintW: 420 });
    const F = FULL.flow;
    const top = Math.round(this._flowY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(F.clipX, F.y, FULL.bar.x - 8 - F.clipX, F.h);
    ctx.clip();
    ctx.translate(F.x, F.y);
    ctx.scale(F.k, F.k);
    ctx.translate(0, -top);
    const hover = this._hover && this._hover.kind === 'flow' ? this._hover.i : null;
    const flash = this._flash && this._flash.kind === 'flow' ? { id: this._flash.i, t: this._flash.t } : null;
    this._flow.paint(ctx, { sel: this._art.sel, from: top, to: top + this._flowSeen(), hover, flash, clock: this._clock });
    ctx.restore();
    if (this._scrolls()) this._paintScroll(ctx);
    ctx.restore();
  }

  _paintRow(ctx, k, row) {
    const i = this._scroll + k;
    const r = this._rowRect(k);
    if (this._page === 'hint') { this._paintHintRow(ctx, r, row); return; }
    const hover = this._hover && this._hover.kind === 'row' && this._hover.i === i && !row.disabled;
    const flash = this._flash && this._flash.kind === 'row' && this._flash.i === i;
    const ink = row.disabled ? GREY : WHITE;
    const mid = r.y + r.h / 2;

    if (this._page === 'log') {
      // a line of the log: who speaks, then the line's own picture, smaller
      ctx.fillStyle = ORANGE_DEEP;
      ctx.fillRect(r.x, r.y + r.h + 2, r.w, 1);
      ctx.fillStyle = ORANGE;
      ctx.fillRect(r.x, r.y + 3, 3, 12);
      let x = r.x + 10 + this._text(ctx, row.label, r.x + 10, r.y + 14, { size: 14, color: ORANGE, maxW: 170 });
      if (row.small) this._text(ctx, row.small, x + 12, r.y + 14, { size: 12, color: GREY, weight: 400, squeeze: 1, maxW: r.w - (x + 22 - r.x) });
      if (row.url) {
        // every line at one size: the picture is cut to its lettering, so a line of two rows takes the
        // row's whole height instead of being shrunk to the height of a line of one
        const pic = this._line(row.url);
        if (pic) {
          const top = r.y + LOG_PIC.top;
          const room = r.h + 2 - LOG_PIC.top;
          const s = Math.min(LOG_PIC.scale, room / pic.sh, (r.w - 14) / pic.sw);
          const h = pic.sh * s;
          ctx.drawImage(pic.img, pic.sx, pic.sy, pic.sw, pic.sh, r.x + 10, top + Math.max(0, (room - h) / 2), pic.sw * s, h);
        }
      } else if (row.text) {
        // a line as text (Japanese, or any line in the Font setting's face): one row, or two smaller ones
        const family = row.font || null;
        const weight = row.weight || 400;
        const maxW = r.w - 16;
        ctx.font = `${weight} 18px ${family || SERIF}`;
        if (ctx.measureText(row.text).width <= maxW) {
          this._text(ctx, row.text, r.x + 10, r.y + 37, { size: 18, weight, squeeze: 1, maxW, family });
        } else {
          wrap(ctx, row.text, maxW, `${weight} 15px ${family || SERIF}`, 2).forEach((line, j) => {
            this._text(ctx, line, r.x + 10, r.y + 31 + j * 16, { size: 15, weight, squeeze: 1, maxW, family });
          });
        }
      }
      return;
    }

    let rightEdge = r.x + r.w - 16;
    if (row.page) {
      // a list behind this row
      ctx.fillStyle = row.disabled ? GREY : ORANGE;
      ctx.beginPath();
      ctx.moveTo(rightEdge, mid);
      ctx.lineTo(rightEdge - 9, mid - 6);
      ctx.lineTo(rightEdge - 9, mid + 6);
      ctx.fill();
      rightEdge -= 18;
    }
    if (row.tag) {
      ctx.font = `700 11px ${SERIF}`;
      const tw = Math.ceil(ctx.measureText(row.tag).width) + 12;
      ctx.strokeStyle = row.tagColor || ORANGE;
      ctx.lineWidth = 1;
      ctx.strokeRect(rightEdge - tw + 0.5, mid - 8.5, tw, 17);
      this._text(ctx, row.tag, rightEdge - tw / 2, mid + 4, { size: 11, color: row.tagColor || ORANGE, align: 'center', squeeze: 1 });
      rightEdge -= tw + 10;
    }
    if (row.value !== undefined) {
      const vw = this._text(ctx, row.value, rightEdge, mid + 7, { size: 19, color: row.disabled ? GREY : AMBER, align: 'right', maxW: 250, family: row.valueFont || null });
      rightEdge -= vw + 14;
    }
    let labelMax = rightEdge - (r.x + 16);
    if (row.gauge !== undefined) {
      const g = this._gaugeRect(k);
      const G = L.gauge;
      const on = Math.round(row.gauge * G.segs);
      const sw = g.w / G.segs;
      for (let s = 0; s < G.segs; s++) {
        ctx.fillStyle = s < on ? ORANGE : '#3a2200';
        ctx.beginPath();
        ctx.moveTo(g.x + s * sw + 4, g.y);
        ctx.lineTo(g.x + s * sw + sw + 1, g.y);
        ctx.lineTo(g.x + s * sw + sw - 3, g.y + g.h);
        ctx.lineTo(g.x + s * sw, g.y + g.h);
        ctx.fill();
      }
      this._text(ctx, String(Math.round(row.gauge * 100)), r.x + r.w - 16, mid + 7, { size: 19, color: AMBER, align: 'right' });
      labelMax = g.x - 12 - (r.x + 16);
    }
    this._text(ctx, row.label, r.x + 16, mid + 7, { size: 21, color: ink, maxW: labelMax });

    if (hover || flash) {
      const bar = this._bar(flash && Math.floor(this._flash.t / 5) % 2 === 0 ? 1 : 0, r.w);
      const lineW = bar.width - (BAR.left[1] + BAR.mid[1] + BAR.right[1]) + BAR.lineW;
      this.host.drawQuad(ctx, bar, 0, 0, bar.width, BAR.h, r.x + (r.w - lineW) / 2 - BAR.lineFrom, Math.round(mid) - BAR.centre, bar.width, BAR.h);
    }
  }

  /**
   * A row of the hint: where the game is, a pick (its number, the menu's button, the item of the list it
   * opens, where it leads) or a few words. The numbers are joined down the page, as the steps of a way.
   */
  _paintHintRow(ctx, r, row) {
    const mid = r.y + r.h / 2;
    const right = r.x + r.w - 16;
    if (row.kind === 'note') {
      const lines = wrap(ctx, row.label, r.w - 32, `400 18px ${SERIF}`, 2);
      lines.forEach((s, j) => this._text(ctx, s, r.x + 16, mid + 6 + (j - (lines.length - 1) / 2) * 20, { size: 18, weight: 400, squeeze: 1, maxW: r.w - 32 }));
      return;
    }
    if (row.kind === 'place') {
      ctx.font = `700 11px ${SERIF}`;
      const tw = Math.ceil(ctx.measureText(row.tag).width) + 12;
      ctx.strokeStyle = ORANGE;
      ctx.lineWidth = 1;
      ctx.strokeRect(r.x + 10.5, mid - 8.5, tw, 17);
      this._text(ctx, row.tag, r.x + 10 + tw / 2, mid + 4, { size: 11, color: ORANGE, align: 'center', squeeze: 1 });
      this._text(ctx, row.label, r.x + 10 + tw + 12, mid + 7, { size: 21, maxW: right - (r.x + 22 + tw) });
      ctx.fillStyle = ORANGE_DEEP;
      ctx.fillRect(r.x, r.y + r.h + 2, r.w, 1);
      return;
    }
    const H = HINT_ROW;
    const bx = r.x + H.box.x;
    if (row.more) {
      ctx.fillStyle = ORANGE_DEEP;
      ctx.fillRect(bx + H.box.w / 2 - 1, mid + H.box.h / 2, 2, this._pitch() - H.box.h);
    }
    ctx.strokeStyle = ORANGE;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, mid - H.box.h / 2 + 0.5, H.box.w - 1, H.box.h - 1);
    this._text(ctx, String(row.n), bx + H.box.w / 2, mid + 6, { size: 16, color: AMBER, align: 'center', squeeze: 1 });
    const vx = bx + H.box.w + 12;
    const vw = this._text(ctx, row.verb, vx, mid + 6, { size: 15, color: ORANGE, squeeze: 0.92, maxW: H.verbMax });
    let toW = 0;
    if (row.to) {
      toW = this._text(ctx, row.to, right, mid + 6, { size: 16, color: row.end ? ORANGE : AMBER, align: 'right', maxW: H.toMax });
      const ax = right - toW - 10;
      ctx.fillStyle = row.end ? ORANGE : AMBER;
      ctx.beginPath();
      ctx.moveTo(ax + 6, mid);
      ctx.lineTo(ax, mid - 5);
      ctx.lineTo(ax, mid + 5);
      ctx.fill();
      toW += 18;
    }
    if (row.item) {
      const ix = vx + Math.max(vw, H.verbW) + 10;
      this._text(ctx, row.item, ix, mid + 7, { size: 21, maxW: right - toW - 10 - ix });
    }
  }

  _paintScroll(ctx) {
    const b = this._barGeom();
    const over = (kind) => this._hover && this._hover.kind === kind;
    ctx.lineWidth = 1;
    for (const [kind, r, dir] of [['up', b.up, -1], ['down', b.down, 1]]) {
      const live = dir < 0 ? this._scroll > 0 : this._scroll < this._maxScroll();
      const c = live ? (over(kind) ? AMBER : ORANGE) : ORANGE_DEEP;
      ctx.strokeStyle = c;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.fillStyle = c;
      ctx.beginPath();
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      ctx.moveTo(cx, cy + dir * 6);
      ctx.lineTo(cx - 6, cy - dir * 5);
      ctx.lineTo(cx + 6, cy - dir * 5);
      ctx.fill();
    }
    ctx.strokeStyle = ORANGE_DEEP;
    ctx.strokeRect(b.track.x + 0.5, b.track.y + 0.5, b.track.w - 1, b.track.h - 1);
    const t = b.thumb;
    ctx.fillStyle = over('thumb') || (this._drag && this._drag.kind === 'thumb') ? AMBER : ORANGE;
    ctx.fillRect(t.x + 2, t.y + 2, t.w - 4, t.h - 4);
    ctx.fillStyle = '#000';
    for (let y = t.y + 6; y < t.y + t.h - 5; y += 4) ctx.fillRect(t.x + 5, y, t.w - 10, 1);
  }

  /** The picture of a line of the log, asked for when first shown, with the box its lettering fills. */
  _line(url) {
    const have = this._lines.get(url);
    if (have !== undefined) return have;
    this._lines.set(url, null);
    Promise.resolve().then(() => this.host.loadLine(url)).catch(() => null).then((img) => {
      if (this._lines.get(url) !== null) return;   // the log was closed meanwhile
      if (img) { this._lines.set(url, inkBox(img)); return; }
      // it did not come: forgotten after two seconds, so that the log asks again if the line is still shown
      setTimeout(() => { if (this._lines.get(url) === null) this._lines.delete(url); }, 2000);
    }).catch(() => {});
    return null;
  }

  /** The choice window's bar, long enough for a row `w` wide: 0 the plain one, 1 the one with arrows. */
  _bar(which, w) {
    const tiles = Math.max(0, Math.round((w - BAR.lineW) / BAR.tile[1]));
    const key = `${which}:${tiles}`;
    let c = this._bars.get(key);
    if (c) return c;
    c = makeCanvas(BAR.left[1] + BAR.mid[1] + tiles * BAR.tile[1] + BAR.right[1], BAR.h);
    const g = c.getContext('2d');
    let at = 0;
    for (const [sx, sw] of [BAR.left, BAR.mid, ...Array(tiles).fill(BAR.tile), BAR.right]) {
      g.drawImage(this._art.sel, sx, BAR.rows[which], sw, BAR.h, at, 0, sw, BAR.h);
      at += sw;
    }
    this._bars.set(key, c);
    return c;
  }

  /** The language changed: RETURN's plate is lettered anew. */
  relang() {
    this._artP = null;
    this._ensureArt();
  }

  // ---------------------------------------------------------------- art

  _ensureArt() {
    if (this._artP) return this._artP;
    const p = (async () => {
      const load = (name) => Promise.resolve().then(() => this.host.loadArt(name)).catch(() => null);
      const [p1, p2, sel] = await Promise.all([load('savpnl1'), load('savpnl2'), load('select1')]);
      // a load that relang() has put another in place of leaves that one alone, and gives what it gives
      if (this._artP !== p) return this._artP;
      if (!p2 || !sel) { this._artP = null; return null; }
      if (document.fonts && document.fonts.load) await document.fonts.load(`700 20px ${SERIF}`).catch(() => {});
      if (this._artP !== p) return this._artP;
      const chassis = this._makeChassis(p2);
      this._art = { p1, sel, chassis, tab: this._makeTab(chassis), grid: this._makeGrid(), stripes: this._makeStripes() };
      return this._art;
    })();
    this._artP = p;
    return p;
  }

  /**
   * The save panel's picture turned into this panel's: PAUSE PANEL on the plate, and RETURN's frame four
   * more times where the levers were, each with a name of its own.
   */
  _makeChassis(p2) {
    const c = makeCanvas(W, H);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(p2, FRAME.shift, 0, W, H, 0, 0, W, H);

    // the inside of the screen lets the game show through, as in the save panel, but less: there are
    // lists to read here, and a face or a line of the game behind them gets in the way
    const D = FRAME.dim;
    const d = g.getImageData(D.x - FRAME.shift, D.y, D.w, D.h);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = SCREEN_ALPHA;
    g.putImageData(d, D.x - FRAME.shift, D.y);

    // the plate: its lettering goes, every column taking the colour it has just above the letters
    const P = L.plate;
    const plain = g.getImageData(P.x0, P.from, P.x1 - P.x0, 1);
    for (let y = P.y0; y < P.y1; y++) g.putImageData(plain, P.x0, y);
    g.font = `700 ${P.capPx}px ${SERIF}`;
    g.textBaseline = 'alphabetic';
    const words = panelWords(this.host.lang);
    const name = words.pausePlate;
    const k = Math.min(1, P.maxW / g.measureText(name).width);
    g.save();
    g.translate(P.left, P.base);
    g.scale(k, 1);
    g.fillStyle = 'rgba(252, 251, 228, 0.95)';   // the light edge the engraved letters have
    g.fillText(name, 1.2, 1);
    g.fillStyle = '#6b695b';
    g.fillText(name, 0, 0);
    g.restore();

    // the lamp keys: RETURN's strip of the panel, metal and frame and all, copied over the levers, from the
    // lowest up (see L.band)
    const B = L.band;
    const strip = g.getImageData(B.x, B.y, B.w, B.h);
    const K = L.key;
    const names = words.lamps;
    for (let i = B.count - 1; i >= 0; i--) {
      const y = B.firstY + B.pitch * i;
      g.putImageData(strip, B.x, y);
      // RETURN's lettering goes: each row takes the metal's colour from the strip's clean left edge
      for (let r = 0; r < K.label.h; r++) {
        const px = g.getImageData(B.x + 2, y + K.label.y + r, 1, 1).data;
        g.fillStyle = `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
        g.fillRect(B.x + K.label.x, y + K.label.y + r, K.label.w, 1);
      }
      g.font = `700 10.5px ${SERIF}`;
      g.fillStyle = '#d6d9dd';
      if ('letterSpacing' in g) g.letterSpacing = '0.6px';
      // a name too long for the frame's gap is set narrower
      const nw = g.measureText(names[i]).width;
      const nk = Math.min(1, (K.label.w - 6) / nw);
      g.save();
      g.translate(B.x + K.label.textX, y + K.label.base);
      g.scale(nk, 1);
      g.fillText(names[i], 0, 0);
      g.restore();
      const end = B.x + K.label.textX + Math.ceil(nw * nk) + 3;
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      // the frame's top line runs on from the name
      g.fillStyle = '#d2d5d9';
      g.fillRect(end, y + K.line.y, B.x + K.line.to - end, K.line.h);
    }
    return c;
  }

  /** The tab that hangs from the top of the window, cut from the panel's own metal; lit when pointed at. */
  _makeTab(chassis) {
    const T = L.tab;
    const c = makeCanvas(T.w, T.h * 2);
    const g = c.getContext('2d');
    const src = chassis.getContext('2d').getImageData(120, 560, 1, 16).data;   // the bottom rail's rows
    for (let v = 0; v < 2; v++) {
      const oy = v * T.h;
      g.save();
      g.translate(0, oy);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(T.w, 0);
      g.lineTo(T.w, T.h - 8);
      g.lineTo(T.w - 8, T.h);
      g.lineTo(8, T.h);
      g.lineTo(0, T.h - 8);
      g.closePath();
      g.save();
      g.clip();
      for (let y = 0; y < T.h; y++) {
        const i = (y % 16) * 4;
        g.fillStyle = `rgb(${src[i]}, ${src[i + 1]}, ${src[i + 2]})`;
        g.fillRect(0, y, T.w, 1);
      }
      g.restore();
      g.lineWidth = 2;
      g.strokeStyle = '#20241c';
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(214, 222, 196, 0.5)';
      g.beginPath();
      g.moveTo(2.5, 0);
      g.lineTo(2.5, T.h - 9);
      g.stroke();
      for (const x of [11, T.w - 11]) {
        g.fillStyle = '#2c3126';
        g.beginPath();
        g.arc(x, 9, 3, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#9aa38c';
        g.beginPath();
        g.arc(x - 0.6, 8.4, 1.5, 0, Math.PI * 2);
        g.fill();
      }
      g.font = `700 13px ${SERIF}`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      if ('letterSpacing' in g) g.letterSpacing = '2px';
      g.fillStyle = 'rgba(30, 34, 26, 0.9)';
      const tabName = panelWords(this.host.lang).pauseTab;
      g.fillText(tabName, T.w / 2 + 1.5, 18);
      g.fillStyle = v ? '#fff6a8' : '#e4e6d4';
      g.fillText(tabName, T.w / 2 + 1, 17);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      g.restore();
    }
    return c;
  }

  /** What lies behind the lists: a faint honeycomb and brackets in the corners, `m` in from them. */
  _makeGrid(w = L.screen.w, h = L.screen.h, m = 9) {
    const S = { w, h };
    const c = makeCanvas(S.w, S.h);
    const g = c.getContext('2d');
    g.strokeStyle = 'rgba(243, 152, 0, 0.07)';
    g.lineWidth = 1;
    const R = 22;
    const dx = R * 1.5;
    const dy = R * Math.sqrt(3);
    for (let col = -1; col * dx < S.w + R; col++) {
      for (let row = -1; row * dy < S.h + dy; row++) {
        const cx = col * dx;
        const cy = row * dy + (col & 1 ? dy / 2 : 0);
        g.beginPath();
        for (let a = 0; a < 6; a++) {
          const t = (Math.PI / 3) * a;
          const x = cx + R * Math.cos(t);
          const y = cy + R * Math.sin(t);
          if (a) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.closePath();
        g.stroke();
      }
    }
    g.strokeStyle = 'rgba(243, 152, 0, 0.55)';
    g.lineWidth = 2;
    const a = 16;
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [S.w - m, m, -1, 1], [m, S.h - m, 1, -1], [S.w - m, S.h - m, -1, -1]]) {
      g.beginPath();
      g.moveTo(x + sx * a, y);
      g.lineTo(x, y);
      g.lineTo(x, y + sy * a);
      g.stroke();
    }
    return c;
  }

  _makeStripes() {
    const Hd = L.head;
    const w = 44;
    const c = makeCanvas(w, Hd.h);
    const g = c.getContext('2d');
    g.fillStyle = ORANGE;
    g.fillRect(0, 0, w, Hd.h);
    g.fillStyle = '#000';
    for (let x = -Hd.h; x < w + Hd.h; x += 14) {
      g.beginPath();
      g.moveTo(x, Hd.h);
      g.lineTo(x + 7, Hd.h);
      g.lineTo(x + 7 + Hd.h * 0.6, 0);
      g.lineTo(x + Hd.h * 0.6, 0);
      g.fill();
    }
    return c;
  }
}
