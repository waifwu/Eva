/**
 * The save / load panel (`savepanel.open` / `savepanel.select` / `savepanel.close`), class frmSavePanel01 of the
 * original (ctor 0x410e60, per frame 0x411720).
 *
 * An 800 x 600 panel slides down from above the window, holds three levers (SAVE, LOAD, DELETE), a RETURN
 * button, a scroll bar and five of the 99 slot bars at a time. Everything is drawn from three pictures:
 * savpnl1 (levers and RETURN), savpnl2 (the panel) and savpnl3 (scroll bar, bar art, place pictures, place
 * names and digits). No font is used: a slot bar is put together from pieces of savpnl3.
 *
 * Everything is counted in frames of `step()`. The host draws with `drawQuad`, which samples the way the
 * original's Direct3D does, so no half-pixel offsets are added here.
 */
import { SAVE_PLACES, SAVE_PLACES_EN } from './panel-data.js';
import { SAVE_PLACES_IN } from './ui-words.js';
import { placeName, stripColor } from './lettering.js';

const WIN_W = 1024;
const WIN_H = 666;

// Cells of savpnl1 for one lever: `n` cells of width `w` side by side from (x0, y).
const run = (x0, y, w, n) => Array.from({ length: n }, (_, j) => [x0 + w * j, y]);

const SAVE = {
  // The panel is centred on a 580-px box (sub_00432b80): x 112, top 23 at a window height of 666.
  x: (WIN_W - 800) / 2,
  // Top edge of the panel on the frames it is drawn while sliding in and out: 10 steps of the cosine ease
  // (sub_00437e60) between y-up 768 and 43, worked out for a 666-px window. The open slide is followed by
  // state "open" (top 23, input live), the close slide by nothing drawn.
  openTops: [-702, -702, -685, -633, -553, -452, -340, -228, -127, -47, 5, 23],
  closeTops: [23, 23, 6, -46, -126, -227, -339, -451, -552, -632, -684, -702],
  restTop: 23,
  // At init the inside of savpnl2 is made 80 % see-through: its alpha is set to 204 in this rectangle
  // (0x4110d9). Taken as a rectangle of the picture.
  dim: { x: 55, y: 88, w: 572, h: 457, alpha: 204 },
  // Every cell rectangle the original reads from its tables is sampled one pixel to the right (0x40fd3c).
  shift: 1,
  // Levers and RETURN (savpnl1), drawn normally. `at` is the offset from the panel's top-left corner.
  levers: [
    { code: 801, at: { x: 688, y: 29 }, w: 96, h: 179, cells: [...run(0, 0, 96, 9), ...run(0, 179, 96, 3)] },
    { code: 802, at: { x: 688, y: 151 }, w: 96, h: 185, cells: [...run(288, 179, 96, 6), ...run(0, 364, 96, 6)] },
    { code: 803, at: { x: 688, y: 272 }, w: 96, h: 176, cells: [...run(576, 364, 96, 3), ...run(0, 549, 96, 9)] },
    { code: 999, at: { x: 656, y: 448 }, w: 112, h: 80, cells: [...run(0, 725, 112, 7), ...run(0, 805, 112, 5)] },
  ],
  // Scroll bar pieces (savpnl3), all drawn additively.
  up: { code: 101, at: { x: 69, y: 98 }, w: 31, h: 31, cells: [[744, 0], [744, 31], [744, 62]] },
  track: { at: { x: 69, y: 133 }, w: 31, h: 358, cells: [[744, 186]] },
  thumb: { at: { x: 71, y: 135 }, w: 27, h: 118, cells: [[744, 544]] },
  down: { code: 102, at: { x: 69, y: 495 }, w: 31, h: 31, cells: [[744, 93], [744, 124], [744, 155]] },
  thumbRange: 236,    // thumb offset = min(236, floor(t * 238 / 94)) (0x40ff25)
  thumbSpan: 238,
  dragUnit: 2,        // trunc(358 - 118) / 94: one row per 2 px of pointer movement while dragging the thumb
  // Slot bars: 500 x 71, five rows 90 px apart from (113, 98); codes 201..299.
  bar: { at: { x: 113, y: 98 }, w: 500, h: 71, pitch: 90, rows: 5 },
  slots: 99,
  maxTop: 94,         // index of the top visible slot runs 0..94
  page: 5,            // rows per click on the track
  arrowRepeat: 8,     // frames between steps while an arrow is held (+0x504)
  trackRepeat: 12,    // frames between pages while the track is held (+0x508)
  hoverFrames: 2,     // frames per cell of the pointed-at animations (sub_0040d9e0(2, 4))
  // The port's, for a finger: the scroll bar's pieces answer over the panel's margin left of the slots too,
  // from x 30 to just short of the slot bars (x 113), and the arrows above and below it, where nothing else is.
  // The arrows are 31 px across, about 17 on a phone.
  finger: { x: 30, w: 79, upY: 70, upH: 61, downY: 493, downH: 67 },
};

// What the port's pause panel takes over from this one: the place, the slide, the see-through inside and RETURN.
export const PANEL_FRAME = {
  x: SAVE.x, openTops: SAVE.openTops, closeTops: SAVE.closeTops, restTop: SAVE.restTop,
  dim: SAVE.dim, shift: SAVE.shift, hoverFrames: SAVE.hoverFrames, ret: SAVE.levers[3],
};

// How a slot bar is put together (sub_00411c20), in the bar's own 500 x 72 piece; one piece per look.
const BAR = {
  w: 500,
  h: 72,
  texW: 512,                    // the pieces sit in a 512-wide texture, 72 px apart (b512x512)
  baseY: [747, 603, 675],       // savpnl3 bar art: idle = cell 55 (a copy of 53), pointed at = 53, chosen = 54
  idleAlpha: 187,               // alpha of the whole idle piece (0x411e49)
  bigDigit: { x: 144, y: 819, w: 20, h: 28 },   // digit d at x + 20d (already one right of the cell)
  smallDigit: { x: 1, y: 819, w: 13, h: 21 },   // digit d at x + 13d
  number: [{ x: 12, y: 3 }, { x: 32, y: 3 }],   // slot number, two digits, always
  thumb: { at: { x: 60, y: 2 }, w: 124, h: 67, perColumn: 9 },
  name: { x: 775, at: { x: 190, y: 2 }, h: 16 },
  nameRoom: 304,                                // the port's English names: the free width of that row
  dateY: 47,
  dateX: [291, 339, 385, 430, 462],             // year (last two digits), month, day, hour, minute
  noPlace: 58,                                  // the table's last row is empty: place picture 0, no name
};

// savpnl3: at init the original copies bar cell 53 over bar cell 55 (0x411354).
const BAR_COPY = { x: 0, y: 603, w: 500, h: 72, toY: 747 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// A plain copy of a rectangle, alpha included, as the original's blit mode 0 does.
function blit(ctx, img, sx, sy, w, h, dx, dy) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, w, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h);
  ctx.restore();
}

function setAlpha(ctx, x, y, w, h, alpha) {
  const d = ctx.getImageData(x, y, w, h);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = alpha;
  ctx.putImageData(d, x, y);
}

export class SavePanel {
  constructor(host) {
    this.host = host;
    this._artP = null;       // Promise of { p1, p2, p3 } while loading or loaded
    this._art = null;
    this._bars = new Map();  // slot -> { key, canvas }: composed bars
    this._incoming = {};     // headers from setHeaders, picked up at open and select (sub_00410480)
    this._hdr = new Array(SAVE.slots + 1).fill(null);

    this._state = 0;         // 0 closed, 1 opening, 2 closing, 3 open
    this._frame = 0;         // frame of the slide
    this._gen = 0;           // bumped by close and abort: an open still loading art then does nothing
    this._aborts = 0;        // bumped by abort: an open still loading art then never settles
    this._title = false;     // c1 of savepanel.open (panel+0x510)
    this._pending = null;    // the waiting savepanel.select
    this._top = 0;           // top visible slot; set once, kept for the session (ctor 0x410f17)
    this._sel = -1;          // chosen slot index, -1 none

    // The controls in drawing and pointing order: 4 levers, up arrow, track, thumb, down arrow, 99 bars.
    const ctl = (def, extra) => ({ def, seq: null, t: 0, frozen: false, frozenCell: 0, ...extra });
    this._levers = SAVE.levers.map((d) => ctl(d, { kind: 'lever', code: d.code }));
    this._up = ctl(SAVE.up, { kind: 'arrow', code: 101 });
    this._track = ctl(SAVE.track, { kind: 'track' });
    this._thumb = ctl(SAVE.thumb, { kind: 'thumb' });
    this._down = ctl(SAVE.down, { kind: 'arrow', code: 102 });
    this._slotBars = Array.from({ length: SAVE.slots }, (_, i) =>
      ctl({ w: SAVE.bar.w, h: SAVE.bar.h, cells: [0, 1, 2] }, { kind: 'bar', code: 201 + i, slot: i }));
    this._ctrls = [...this._levers, this._up, this._track, this._thumb, this._down, ...this._slotBars];
    this._hover = null;

    this._lock = null;       // control pressed last frame; its code is acted on this frame
    this._leftDown = false;
    this._leftLatch = false;
    this._rightLatch = false;
    this._wheel = 0;
    this._repeat = null;     // { dir, n } while an arrow is held
    this._trackN = 0;
    this._drag = null;       // { y } while the thumb is held
    this._touchPx = 0;       // how far a finger's stroke has moved the list, short of a row
    this._touchRows = 0;     // rows a finger's stroke has moved the list, not yet scrolled
  }

  // ---------------------------------------------------------------- script side

  setHeaders(map) {
    this._incoming = map || {};
  }

  /** savepanel.open: the script goes on once the panel has started (not when the slide ends). */
  async open(isTitle) {
    const gen = ++this._gen;
    const aborts = this._aborts;
    await this._ensureArt();
    if (aborts !== this._aborts) await new Promise(() => {});   // dropped by abort(): never settles
    if (gen !== this._gen) return;
    this._title = !!isTitle;
    this._pending = null;
    this._applyHeaders();
    // Every control back to its first cell, nothing pointed at, no slot chosen (0x410dcc).
    for (const c of this._ctrls) { c.seq = null; c.t = 0; c.frozen = false; c.frozenCell = 0; }
    this._hover = null;
    this._sel = -1;
    this._clearInput();
    this._evalButtons();
    // The slide always starts from above the window, whatever the panel was doing.
    this._state = 1;
    this._frame = 0;
  }

  /** savepanel.close: disarm and slide out; the script does not wait for the slide. */
  close() {
    this._gen++;
    this._pending = null;    // cannot be waiting in the original: the script thread is the one closing
    this._clearInput();
    if (this._state === 0) return;
    this._state = 2;
    this._frame = 0;
  }

  /** savepanel.select: waits for SAVE / LOAD / DELETE / RETURN or a right click. */
  select() {
    this._applyHeaders();
    this._hover = null;
    this._clearInput();
    this._evalButtons();     // also puts a lever pressed last time back on its first cell
    return new Promise((resolve) => { this._pending = { resolve }; });
  }

  abort() {
    this._gen++;
    this._aborts++;
    this._pending = null;
    this._state = 0;
    this._frame = 0;
    this._clearInput();
  }

  /** FSystem 1 / 6. */
  free() {
    this._artP = null;
    this._art = null;
    this._bars.clear();
  }

  /** FSystem 2 / 7. */
  preload() {
    return this._ensureArt();
  }

  get visible() { return this._state !== 0; }

  get armed() { return !!this._pending; }

  // ---------------------------------------------------------------- input from the host

  pointerDown(button) {
    if (!this._pending || this._state === 0) return false;
    if (button === 0) {
      this._leftDown = true;
      this._leftLatch = true;
      return true;
    }
    if (button === 2) {
      this._rightLatch = true;
      return true;
    }
    return false;
  }

  pointerUp(button) {
    if (button !== 0) return false;
    const used = this._leftDown;
    this._leftDown = false;
    this._repeat = null;     // a held arrow or thumb lets go with the button
    this._drag = null;
    return used;
  }

  /**
   * True when a press where the pointer is takes the scroll bar's thumb, which a drag then moves. `still` (a
   * finger held without moving): an arrow or the track too, which go on scrolling while held, as with a mouse.
   */
  holdsAt(still = false) {
    if (!this._pending || this._state === 0) return false;
    const m = this.host.mouse;
    if (!(m.x >= 0 && m.y >= 0)) return false;
    if (hit(this._hitRect(this._thumb), m)) return true;
    return still && [this._up, this._track, this._down].some((c) => hit(this._hitRect(c), m));
  }

  /**
   * What holdsAt found is held now, as by a mouse's button held down: the thumb is dragged, an arrow or the
   * track is pressed. A finger's stroke or hold, which pointerUp ends as it ends a press.
   */
  hold() {
    this._leftDown = true;
    if (hit(this._hitRect(this._thumb), this.host.mouse)) this._drag = { y: this.host.mouse.y };
    else this._leftLatch = true;
  }

  /**
   * A finger's stroke on the panel, `dy` of the window's pixels up since the last (`fresh` at its start): the
   * list goes with the finger, a row for every 90 px it moves.
   */
  touchScroll(dy, fresh) {
    if (!this._pending || this._state === 0) return false;
    if (fresh) this._touchPx = 0;
    this._touchPx += dy;
    const n = Math.trunc(this._touchPx / SAVE.bar.pitch);
    if (n) { this._touchRows += n; this._touchPx -= n * SAVE.bar.pitch; }
    return true;
  }

  /** One row per frame at most, in the direction of the last turn (0x5012cc); tiny deltas are ignored. */
  wheel(deltaY) {
    if (!this._pending || this._state === 0) return false;
    if (Math.abs(deltaY) <= 1) return true;
    this._wheel = deltaY > 0 ? 1 : -1;   // the browser's positive delta is a turn down
    return true;
  }

  // ---------------------------------------------------------------- per frame

  step() {
    if (this._state === 0) { this._clearLatches(); return; }
    for (const c of this._ctrls) if (c.seq) c.t++;

    if (this._pending && this._rightLatch) this._deliver(999, null, null); // any state, no animation

    if (this._pending) {
      // The scroll bar polls the button itself, in every state the panel is drawn (sub_004108b0).
      this._pollScroll();
      // Pointing and clicking only while open (sub_00417130, sub_00417470).
      if (this._state === 3) {
        if (this._lock) {
          // the press shown last frame is acted on now, without a new hover check
          const c = this._lock;
          this._lock = null;
          this._act(c);
        } else {
          this._updateHover();
          if (this._leftLatch && this._hover) {
            const c = this._hover;
            c.seq = 'press';
            c.t = 0;
            this._lock = c;
          }
        }
      }
    }
    this._clearLatches();

    if (this._state === 1 && ++this._frame >= SAVE.openTops.length) { this._state = 3; this._frame = 0; }
    else if (this._state === 2 && ++this._frame >= SAVE.closeTops.length) { this._state = 0; this._frame = 0; }
  }

  _pollScroll() {
    const m = this.host.mouse;
    const inside = m.x >= 0 && m.y >= 0;
    if (this._wheel) { this._scroll(this._wheel); this._wheel = 0; }
    if (this._touchRows) { this._scroll(this._touchRows); this._touchRows = 0; }

    // An arrow keeps stepping while the button is down, wherever the pointer goes (the report names only
    // the button).
    if (this._repeat) {
      if (!this._leftDown) this._repeat = null;
      else if (++this._repeat.n >= SAVE.arrowRepeat) { this._repeat.n = 0; this._scroll(this._repeat.dir); }
    }

    const thumb = this._hitRect(this._thumb);
    if (this._drag) {
      if (!this._leftDown) this._drag = null;
      else if (inside) {
        // One row per 2 px moved, one row per frame at most; movement past the ends is used up too.
        const dy = m.y - this._drag.y;
        if (dy >= SAVE.dragUnit) { this._drag.y += SAVE.dragUnit; this._scroll(1); }
        else if (dy <= -SAVE.dragUnit) { this._drag.y -= SAVE.dragUnit; this._scroll(-1); }
      }
    } else if (this._leftLatch && inside && hit(thumb, m)) {
      this._drag = { y: m.y };
    }

    // Track held: a page at once, then one every 12 frames, towards the pointer. The pointer is compared
    // with the thumb's top edge (the edge the original uses is not known). The button only has to be down
    // with the pointer over the track; where it went down does not matter (the track polls the button).
    if (this._leftDown && !this._drag && inside && hit(this._hitRect(this._track), m) && !hit(thumb, m)) {
      if (this._trackN === 0) this._scroll(m.y < thumb.y ? -SAVE.page : SAVE.page);
      this._trackN = (this._trackN + 1) % SAVE.trackRepeat;
    } else {
      this._trackN = 0;
    }
  }

  // The pointed-at control changes: the old one plays its way back, the new one its way in. The first
  // control in order under the pointer wins (the SAVE lever's picture overlaps LOAD's, LOAD's DELETE's).
  _updateHover() {
    const m = this.host.mouse;
    let h = null;
    if (m.x >= 0 && m.y >= 0) {
      for (const c of this._ctrls) {
        if (c.kind === 'track' || c.kind === 'thumb') continue;   // single pictures, not buttons
        const r = this._hitRect(c);
        if (r && hit(r, m)) { h = c; break; }
      }
    }
    if (h === this._hover) return;
    const old = this._hover;
    // A control still on its first cell (just reset) has nothing to play back.
    if (old && !old.frozen && old.seq) { old.seq = 'out'; old.t = 0; }
    if (h && !h.frozen) { h.seq = 'in'; h.t = 0; }
    this._hover = h;
  }

  // What a click does, one frame after the control went down (sub_004115c0 and the panel's own codes).
  _act(c) {
    if (c.kind === 'arrow') {
      const dir = c.code === 101 ? -1 : 1;
      this._scroll(dir);
      this._repeat = { dir, n: 0 };
    } else if (c.kind === 'bar') {
      if (c.slot !== this._sel) {
        if (this._sel >= 0) this._release(this._slotBars[this._sel]);
        this._sel = c.slot;
        c.frozen = true;
        c.frozenCell = 2;
        c.seq = null;
        this._evalButtons();
      }
    } else if (c.code === 999) {
      this._deliver(999, null, null);
    } else if (this._live(c.code)) {
      const used = !!this._hdr[this._sel + 1];
      this._deliver(c.code, this._sel + 1, used ? 0 : 1);
    }
    // a click on a lever that is not live does nothing
  }

  _deliver(number, slot, empty) {
    const p = this._pending;
    this._pending = null;
    this._lock = null;
    this._repeat = null;
    this._drag = null;
    if (p) p.resolve({ number, slot, empty });
  }

  _scroll(n) {
    this._top = clamp(this._top + n, 0, SAVE.maxTop);
    // A chosen slot scrolled out of the five rows is let go (0x410d57).
    if (this._sel >= 0 && (this._sel < this._top || this._sel >= this._top + SAVE.bar.rows)) {
      this._release(this._slotBars[this._sel]);
      this._sel = -1;
      this._evalButtons();
    }
  }

  _release(c) {
    c.frozen = false;
    c.frozenCell = 0;
    c.seq = null;
  }

  // Which levers work (sub_00410090): none without a chosen slot; SAVE never from the title; LOAD and
  // DELETE only on a used slot. A lever that does not work stays on its first cell without animating.
  _live(code) {
    if (this._sel < 0) return false;
    const used = !!this._hdr[this._sel + 1];
    if (code === 801) return !this._title;
    if (code === 802 || code === 803) return used;
    return true;
  }

  _evalButtons() {
    for (const c of this._levers) {
      if (c.code === 999) continue;
      if (this._live(c.code)) {
        // a working lever is put back on its first cell at once
        c.frozen = false;
        c.seq = null;
      } else if (!c.frozen) {
        // the pointed-at lever plays its way back before it stops (sub_00410000)
        if (c === this._hover && c.seq) { c.seq = 'out'; c.t = 0; } else c.seq = null;
        c.frozen = true;
        c.frozenCell = 0;
      }
    }
  }

  _applyHeaders() {
    for (let s = 1; s <= SAVE.slots; s++) this._hdr[s] = this._incoming[s] || null;
  }

  _clearLatches() {
    this._leftLatch = false;
    this._rightLatch = false;
  }

  _clearInput() {
    this._clearLatches();
    this._leftDown = false;
    this._wheel = 0;
    this._lock = null;
    this._repeat = null;
    this._drag = null;
    this._trackN = 0;
  }

  // ---------------------------------------------------------------- geometry

  _panelTop() {
    if (this._state === 1) return SAVE.openTops[Math.min(this._frame, SAVE.openTops.length - 1)];
    if (this._state === 2) return SAVE.closeTops[Math.min(this._frame, SAVE.closeTops.length - 1)];
    return SAVE.restTop;
  }

  /** Where a control is on the window now, or null when it is not shown. */
  _rect(c) {
    const top = this._panelTop();
    const d = c.def;
    if (c.kind === 'bar') {
      const row = c.slot - this._top;
      if (row < 0 || row >= SAVE.bar.rows) return null;
      return { x: SAVE.x + SAVE.bar.at.x, y: top + SAVE.bar.at.y + SAVE.bar.pitch * row, w: d.w, h: d.h };
    }
    let y = top + d.at.y;
    if (c.kind === 'thumb') y += Math.min(SAVE.thumbRange, Math.floor((this._top * SAVE.thumbSpan) / SAVE.maxTop));
    return { x: SAVE.x + d.at.x, y, w: d.w, h: d.h };
  }

  /** Where a control answers the pointer: where it is drawn; for a finger, the scroll bar's pieces a margin wider. */
  _hitRect(c) {
    const r = this._rect(c);
    if (!r || !this.host.finger || (c.kind !== 'arrow' && c.kind !== 'track' && c.kind !== 'thumb')) return r;
    const F = SAVE.finger;
    const x = SAVE.x + F.x;
    const top = this._panelTop();
    if (c.code === 101) return { x, y: top + F.upY, w: F.w, h: F.upH };
    if (c.code === 102) return { x, y: top + F.downY, w: F.w, h: F.downH };
    return { x, y: r.y, w: F.w, h: r.h };
  }

  /**
   * The cell a control shows: hover-in walks 0..N-2, hover-out N-2..0, 2 frames a cell; press N-1. Read
   * literally, hover-out always starts from N-2, even when the pointer leaves halfway through hover-in.
   */
  _cell(c) {
    const n = c.def.cells.length;
    if (n === 1) return 0;
    if (c.frozen && c.seq !== 'out') return c.frozenCell;
    const k = Math.floor(c.t / SAVE.hoverFrames);
    if (c.seq === 'in') return Math.min(k, n - 2);
    if (c.seq === 'out') return Math.max(n - 2 - k, 0);
    if (c.seq === 'press') return n - 1;
    return 0;
  }

  // ---------------------------------------------------------------- drawing

  paint(ctx) {
    if (this._state === 0 || !this._art) return;
    const { p1, p2, p3 } = this._art;
    const q = (img, sx, sy, r, cell = false) => this.host.drawQuad(ctx, img, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h, cell);
    const top = this._panelTop();
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (p2) q(p2, SAVE.shift, 0, { x: SAVE.x, y: top, w: 800, h: 600 });
    if (p1) {
      for (const c of this._levers) {
        const [sx, sy] = c.def.cells[this._cell(c)];
        q(p1, sx + SAVE.shift, sy, this._rect(c), true);
      }
    }
    // The scroll bar and the bars are added onto what is under them (SRCALPHA, ONE).
    ctx.globalCompositeOperation = 'lighter';
    if (p3) {
      for (const c of [this._up, this._track, this._thumb, this._down]) {
        const [sx, sy] = c.def.cells[this._cell(c)];
        q(p3, sx + SAVE.shift, sy, this._rect(c));
      }
      for (let row = 0; row < SAVE.bar.rows; row++) {
        const c = this._slotBars[this._top + row];
        if (!c) continue;
        const bar = this._barCanvas(c.slot);
        // The composed texture is not one of the original's tables, so it is not shifted.
        q(bar, 0, BAR.h * this._cell(c), this._rect(c));
      }
    }
    ctx.restore();
  }

  // The three looks of a slot bar (idle, pointed at, chosen), stacked 72 px apart like the original's
  // 72-px rows of b512x512 (how its three looks are laid out there is not known), composed again only
  // when the slot's header changes. Only a few are kept.
  _barCanvas(slot) {
    const h = this._hdr[slot + 1];
    const lang = this.host.lang;
    // the port's names in English, Russian or Spanish; Japanese shows the strip of savpnl3
    const names = lang === 'ja' ? null : SAVE_PLACES_IN[lang] || SAVE_PLACES_EN;
    const key = (h ? [h.place, h.year, h.month, h.day, h.hour, h.minute].join(',') : '-') + `:${lang}`;
    const cached = this._bars.get(slot);
    if (cached && cached.key === key) {
      this._bars.delete(slot);
      this._bars.set(slot, cached);
      return cached.canvas;
    }
    const p3 = this._art.p3;
    // a new canvas each time, so a host that keeps a texture per picture sees the change
    const canvas = makeCanvas(BAR.texW, BAR.h * 3);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const s = SAVE.shift;
    const two = (v, d, x, y) => {
      const n = ((Math.trunc(v) % 100) + 100) % 100;
      blit(g, p3, d.x + d.w * Math.floor(n / 10), d.y, d.w, d.h, x, y);
      blit(g, p3, d.x + d.w * (n % 10), d.y, d.w, d.h, x + d.w, y);
    };
    for (let k = 0; k < 3; k++) {
      const oy = BAR.h * k;
      blit(g, p3, s, BAR.baseY[k], BAR.w, BAR.h, 0, oy);
      two(slot + 1, BAR.bigDigit, BAR.number[0].x, oy + BAR.number[0].y);
      if (h) {
        // place index clamped to the table (sub_004314c0); the empty last row shows picture 0 and no name
        const p = clamp(Math.trunc(h.place), 0, BAR.noPlace);
        const row = SAVE_PLACES[p];
        const pic = row ? row[1] : 0;
        const T = BAR.thumb;
        blit(g, p3, T.w * Math.floor(pic / T.perColumn) + s, T.h * (pic % T.perColumn), T.w, T.h, T.at.x, oy + T.at.y);
        if (row && names) {
          // the port's name, in the colour of the place's Japanese strip, on the free top row
          placeName(g, names[p], this._placeColor(p), BAR.name.at.x, oy + BAR.name.at.y, BAR.nameRoom);
        } else if (row) {
          blit(g, p3, BAR.name.x + s, BAR.name.h * p, row[2], BAR.name.h, BAR.name.at.x, oy + BAR.name.at.y);
        }
        const vals = [h.year % 100, h.month, h.day, h.hour, h.minute];
        vals.forEach((v, i) => two(v, BAR.smallDigit, BAR.dateX[i], oy + BAR.dateY));
      }
      if (k === 0) setAlpha(g, 0, oy, BAR.w, BAR.h, BAR.idleAlpha);
    }
    this._bars.set(slot, { key, canvas });
    if (this._bars.size > 12) this._bars.delete(this._bars.keys().next().value);
    return canvas;
  }

  /** The colour of a place's name strip in savpnl3. */
  _placeColor(p) {
    if (!this._placeColors) this._placeColors = new Map();
    let c = this._placeColors.get(p);
    if (!c) {
      c = this._art && this._art.p3 ? stripColor(this._art.p3, BAR.name.x + SAVE.shift, BAR.name.h * p, SAVE_PLACES[p][2], BAR.name.h) : [255, 255, 255];
      this._placeColors.set(p, c);
    }
    return c;
  }

  /** The language changed: the pictures with lettering come again, and the bars are put together anew. */
  relang() {
    this._artP = null;
    this._ensureArt().then(() => this._bars.clear());
  }

  // ---------------------------------------------------------------- art

  _ensureArt() {
    if (this._artP) return this._artP;
    const p = (async () => {
      const load = (name) => Promise.resolve().then(() => this.host.loadArt(name)).catch(() => null);
      const [b1, b2, b3] = await Promise.all([load('savpnl1'), load('savpnl2'), load('savpnl3')]);
      const art = { p1: b1 || null, p2: b2 ? this._prepPanel(b2) : null, p3: b3 ? this._prepParts(b3) : null };
      if (this._artP === p) {
        this._art = art;
        // a picture that did not come is asked for again the next time the panel is wanted
        if (!b1 || !b2 || !b3) this._artP = null;
      }
      return art;
    })();
    this._artP = p;
    return p;
  }

  // savpnl2 with its inside made see-through.
  _prepPanel(img) {
    const c = makeCanvas(img.width, img.height);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = SAVE.dim;
    setAlpha(g, d.x, d.y, d.w, d.h, d.alpha);
    return c;
  }

  // savpnl3 with bar cell 53 copied over cell 55.
  _prepParts(img) {
    const c = makeCanvas(img.width, img.height);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    blit(g, img, BAR_COPY.x, BAR_COPY.y, BAR_COPY.w, BAR_COPY.h, BAR_COPY.x, BAR_COPY.toY);
    return c;
  }
}

function hit(r, m) {
  return !!r && m.x >= r.x && m.x < r.x + r.w && m.y >= r.y && m.y < r.y + r.h;
}
