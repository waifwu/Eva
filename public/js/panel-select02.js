/**
 * `select02`: the row of boxes under the title picture (Start, Load, ...) and the lists of the System
 * Settings screen. Each item is a box of its own cut from the picture `select2`; the item under the pointer
 * carries a bar, and the chosen one flashes between the two bar pictures for 31 frames before the script
 * goes on (object at renderer + 0x1304; sub_00414440, sub_00414650, sub_004149a0, sub_004156e0).
 * The port draws its own light in place of the blue bar pictures: the inner edge of the box glows in the
 * orange of the rest of its panels, and the chosen box flashes brighter with the original's timing.
 * The port's too: a label sits in the middle of its box, a whole box answers the pointer, and the boxes of a
 * row stand side by side (a box narrows to the row's step if its label still fits, else the row spreads).
 *
 * Coordinates in the original count up from the bottom of the window; they are turned round here.
 */

import { menuLabel } from './ui-words.js';

const WIN_H = 666;
const PIECE_H = 59;
const INSET = 0.998;             // side by side, a piece counts for 99.8 % of its width
const ALPHA_PATCH = { x0: 14, y0: 12, x1: 255, y1: 46, alpha: 119 }; // the inside of a box is made this see-through (0x415a50)
const FRAME = { left: [0, 32], mid: [32, 116], tile: [108, 8], right: [148, 32], overlap: 0.3 };
// The well inside a box, from its top-left corner (ends exclusive): columns 13 up to 19 into the right piece,
// rows 11..47; the light rim of the art lies just outside it.
const WELL = { left: 13, intoRight: 19, top: 11, bottom: 48 };
// The light on the box under the pointer (`hover`) and the bright half of the chosen box's flash (`flash`).
const GLOW = {
  hover: { line: 'rgba(255, 170, 30, 1)', halo: 'rgba(243, 152, 0, 1)', blur: 10, passes: 3, tint: 'rgba(243, 152, 0, 0.06)' },
  flash: { line: 'rgba(255, 226, 150, 1)', halo: 'rgba(255, 190, 60, 1)', blur: 14, passes: 4, tint: 'rgba(255, 170, 40, 0.24)' },
};
// The lettering as the game shows it: measured on screenshots of the running game, the labels are Tahoma
// in a 26-pixel cell (an em of 21.54) with each letter set one pixel closer to the last ("Settings" 70.9
// wide, "System Settings" 139.3, capitals 16 high).
const TEXT = { fontPx: 21.54, spacing: -1, pad: 8 }; // pad: the least room left and right of a label in its box
const CJK = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
// The port's gauge in a box (System Settings, Volume): the pause panel's, 20 steps of 5 % in its orange, the
// label left of it and the level right of it. The boxes of such a list grow to hold all three side by side.
// `grab`: how far outside the gauge a press still takes it.
const GAUGE = { w: 200, h: 16, segs: 20, gap: 20, numW: 44, on: '#f39800', off: '#3a2200', grab: 10 };
const FONT_LATIN = 'Tahoma, Verdana, "DejaVu Sans", Arial';

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

/**
 * Length of a text in Shift-JIS bytes, which is how the original measures its labels. Cyrillic counts one
 * byte a letter here: the port draws it at Latin widths, not as the full-width letters Shift-JIS has.
 */
function sjisBytes(s) {
  let n = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    n += c < 0x80 || (c >= 0xff61 && c <= 0xff9f) || (c >= 0x400 && c <= 0x4ff) ? 1 : 2;
  }
  return n;
}

export class Select02 {
  constructor(host) {
    this.host = host;
    this.x0 = 200;
    this.y0 = 180;
    this.pitch = 64;
    this.style = { a: 0, b: 0, c: 0 };
    this.msgName = 'BG02m01';
    this.msg = null;
    this.art = null;
    this.cur = null;             // the open menu
    this._glows = new Map();     // drawn glows, by size and kind
    this._measure = document.createElement('canvas').getContext('2d');
    this._opens = 0;             // bumped by abort(): an open that was waiting for the picture is dropped
    this._artAt = 0;             // when the picture may next be asked for again (paint)
    this._wantArt();
  }

  _wantArt() {
    if (this._artAsked) return this._artAsked;
    this._artAsked = this.host.loadArt('select2').then((img) => {
      if (!img) { this._artAsked = null; return; }
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      const P = ALPHA_PATCH;
      const w = Math.min(P.x1, img.width - 1) - P.x0 + 1;
      const d = x.getImageData(P.x0, P.y0, w, P.y1 - P.y0 + 1);
      for (let i = 3; i < d.data.length; i += 4) d.data[i] = P.alpha;
      x.putImageData(d, P.x0, P.y0);
      this.art = c;
    });
    return this._artAsked;
  }

  preload() { return Promise.all([this._wantArt(), this.message(this.msgName)]); }

  // ---------------------------------------------------------------- script commands

  locate(x, y) { this.x0 = Number(x) || 0; this.y0 = Number(y) || 0; }
  setStyle(a, b, c) { this.style = { a: a | 0, b: Number(b) || 0, c: Number(c) || 0 }; }

  /** The language changed: the line under the boxes comes again, and an open menu's labels change. */
  relang() {
    if (this.msgName) this.message(this.msgName);
    if (this.cur) this.setLabels(this.cur.source);
  }

  /** select02.message NAME: the picture shown under the boxes while the menu is open. */
  async message(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    this.msgName = clean;
    const img = await this.host.loadArt(clean);
    if (this.msgName === clean) this.msg = img;
  }

  /**
   * Opens the menu and resolves with the number of the chosen item (1 for the first), or 999 for a right
   * click when `cancel` is allowed. It opens at once, with no animation. `now`, the port's, hears of a left
   * click on an item in the click itself, with the item's number: what a browser allows only there.
   * `gauges`, the port's too: for each item null or { value 0..1, set(v) }; such an item carries a gauge,
   * which a click or a drag sets at once, and the list stays up.
   */
  async open(labels, { cancel = false, now = null, gauges = null } = {}) {
    this.abort();
    const ticket = this._opens;
    await this._wantArt();
    // dropped while its picture was coming: it stays unanswered, as a menu dropped once open does
    if (ticket !== this._opens) return new Promise(() => {});
    const source = labels.slice(0, 40).map((s) => String(s ?? ''));
    const items = source.map((s) => menuLabel(s, this.host.lang));
    return new Promise((resolve) => {
      this.cur = {
        source, items, cancel, resolve, now, nowAt: -1,
        gauges: gauges ? source.map((_, i) => (gauges[i] ? { value: clamp01(gauges[i].value), set: gauges[i].set } : null)) : null,
        drag: -1,
        bc: items.reduce((m, s) => Math.max(m, sjisBytes(s)), 0),
        x0: this.x0, y0: this.y0, style: { ...this.style }, pitch: this.pitch,
        hover: -1, click: null, result: 0, blink: -1,
      };
    });
  }

  get active() { return !!this.cur; }

  setLabels(labels) {
    const m = this.cur;
    if (!m) return;
    m.source = labels.slice(0, 40).map((s) => String(s ?? ''));
    m.items = m.source.map((s) => menuLabel(s, this.host.lang));
    m.bc = m.items.reduce((v, s) => Math.max(v, sjisBytes(s)), 0);
    m.lay = null;
  }

  abort() {
    this._opens++;
    this.cur = null;
  }

  // ---------------------------------------------------------------- layout

  /**
   * Width of a label as it is drawn: letter by letter, each one pixel closer to the last. With `adv`, a
   * layout's kept letter widths, a letter is measured only the first time it is met.
   */
  _labelWidth(x, label, adv = null) {
    let w = 0;
    let n = 0;
    for (const ch of label) { w += adv ? this._advance(x, ch, adv) : x.measureText(ch).width; n++; }
    return n ? w + TEXT.spacing * (n - 1) : 0;
  }

  /** A letter's width in the font `ctx` is set to, measured once for a layout and kept in its `adv`. */
  _advance(ctx, ch, adv) {
    let w = adv.get(ch);
    if (w === undefined) {
      w = ctx.measureText(ch).width;
      adv.set(ch, w);
    }
    return w;
  }

  /**
   * How wide the boxes are, how far apart the boxes of a row stand and how big the lettering is. The original
   * sizes every box by the longest label in Shift-JIS bytes. A box too narrow for its label grows. A row
   * (style 1) keeps the original's step, as the title row has it: a wider box narrows to the step and the
   * lettering of that menu shrinks until the longest label fits (to 80 % at most, past that the row spreads).
   */
  _layout(m) {
    // measured again once a web font has come in, or the labels would sit by the fallback's widths
    // (a face added to the page counts too: the letters' kept widths are measured with the layout's faces)
    const key = `${this._font()}|${document.fonts ? `${document.fonts.status}|${document.fonts.size}` : ''}`;
    if (m.lay && m.lay.key === key) return m.lay;
    const x = this._measure;
    const measure = (px) => {
      x.font = this._font(px);
      return m.items.map((s) => this._labelWidth(x, s));
    };
    const room = (k) => this._well(this._framePieces(k)).w - 2 * TEXT.pad;
    let px = TEXT.fontPx;
    let widths = measure(px);
    let k = m.bc >= 14 ? m.bc - 13 : 0;
    while (room(k) < Math.max(0, ...widths, this._gaugeRoom(m, widths))) k++;
    let pitch = 0;
    if (m.style.a === 1) {
      pitch = m.style.b + 200;
      // the original's own row overlaps by under a pixel (a 195.4-wide box every 195); that much stays
      while (k > 0 && this._boxWidth(k) > pitch + 1) k--;
      const floor = TEXT.fontPx * 0.8;
      while (Math.max(0, ...widths) > room(k) && px > floor) {
        px = Math.max(floor, px - 0.25);
        widths = measure(px);
      }
      while (room(k) < Math.max(0, ...widths)) k++;
      pitch = Math.max(pitch, Math.ceil(this._boxWidth(k) - 1));
    }
    const frame = this._framePieces(k);
    // what paint measures in the lettering's font is kept with the layout, so a frame measures nothing
    // again: the height of a capital, each Japanese label's own rise, and every letter's width
    m.lay = { key, px, widths, frame, well: this._well(frame), w: this._boxWidth(k), pitch, cap: null, rise: [], adv: new Map() };
    return m.lay;
  }

  /** How wide the well's inside must be for the gauge items: the longest of their labels, a gauge, a level. */
  _gaugeRoom(m, widths) {
    if (!m.gauges) return 0;
    const label = Math.max(0, ...widths.filter((_, i) => m.gauges[i]));
    return label + GAUGE.gap + GAUGE.w + GAUGE.gap + GAUGE.numW;
  }

  /** Where item i's gauge is, in the window: right of its label, the level right of it. */
  _gaugeRect(m, i) {
    const { well } = this._layout(m);
    const it = this._item(m, i);
    const right = it.x + well.x + well.w - TEXT.pad - GAUGE.numW - GAUGE.gap;
    return { x: right - GAUGE.w, y: it.y + well.y + (well.h - GAUGE.h) / 2, w: GAUGE.w, h: GAUGE.h };
  }

  /** Sets item i's gauge from the pointer; a press must be on it (or near), a drag counts anywhere. */
  _gaugeSet(m, i, strict) {
    const g = this._gaugeRect(m, i);
    const { x } = this.host.mouse;
    if (strict && (x < g.x - GAUGE.grab || x > g.x + g.w + GAUGE.grab)) return false;
    const v = clamp01(Math.round(((x - g.x) / g.w) * GAUGE.segs) / GAUGE.segs);
    const gauge = m.gauges[i];
    if (v !== gauge.value) {
      gauge.value = v;
      if (gauge.set) gauge.set(v);
    }
    return true;
  }

  _boxWidth(k) {
    const f = this._framePieces(k);
    const last = f[f.length - 1];
    return last[2] + last[1];
  }

  /** Top-left corner of item i's box, y down (sub_00414440). */
  _item(m, i) {
    const { a, c } = m.style;
    let x;
    let up;
    if (a === 1) {
      x = this._layout(m).pitch * i + m.x0 + 22;
      up = m.y0 + 10;
    } else if (a === 2) {
      x = 220 * Math.floor(i / 7) + m.x0 + 22;
      up = m.y0 + c + 10 + (768 - 7 * m.pitch) / 2 + m.pitch * (i % 7);
    } else {
      const n = m.items.length;
      const base = (59 * n + 59 + 59 - m.pitch * n) / 2 + (m.pitch - 28) / 2 + 4;
      x = 200 * i + m.x0 + 22;
      up = m.y0 + m.pitch + base + 10;
    }
    return { x, y: WIN_H - up - PIECE_H, up };
  }

  /** The item whose box is under the pointer, or -1. */
  _hoverAt(m) {
    const { x, y } = this.host.mouse;
    if (x < 0 || y < 0) return -1;
    const { w } = this._layout(m);
    for (let i = 0; i < m.items.length; i++) {
      const it = this._item(m, i);
      if (x >= it.x && x < it.x + w && y >= it.y && y < it.y + PIECE_H) return i;
    }
    return -1;
  }

  // ---------------------------------------------------------------- input and stepping

  /** 0 = left button, 2 = right button. The click is acted on in the next frame, as the original polls it. */
  pointerDown(button) {
    const m = this.cur;
    if (!m) return false;
    if (!this.art) return true;   // nothing is drawn yet: a press picks nothing
    if (m.blink < 0 && !m.click) {
      const at = button === 0 && m.gauges ? this._hoverAt(m) : -1;
      if (at >= 0 && m.gauges[at]) {
        // a box with a gauge is not picked: the gauge takes the press, and a drag goes on setting it
        if (this._gaugeSet(m, at, true)) m.drag = at;
        return true;
      }
      m.click = button === 2 ? 'right' : 'left';
      if (button === 0 && m.now) {
        // the item acted on now is the one picked, wherever the pointer is by the next frame
        m.nowAt = this._hoverAt(m);
        if (m.nowAt >= 0) m.now(m.nowAt + 1);
      }
    }
    return true;
  }

  pointerUp(button) {
    if (button === 0 && this.cur) this.cur.drag = -1;
  }

  /** True when a press where the pointer is takes a gauge, which a drag then goes on setting. */
  holdsAt() {
    const m = this.cur;
    if (!m || !this.art || !m.gauges || m.blink >= 0 || m.click) return false;
    const at = this._hoverAt(m);
    if (at < 0 || !m.gauges[at]) return false;
    const g = this._gaugeRect(m, at);
    const { x } = this.host.mouse;
    return x >= g.x - GAUGE.grab && x <= g.x + g.w + GAUGE.grab;
  }

  step() {
    const m = this.cur;
    if (!m) return;
    if (m.drag >= 0 && m.blink < 0) this._gaugeSet(m, m.drag, false);
    if (m.blink >= 0) {
      // the bar shows the second picture for 10 frames, the first for 10, the second for 10, the first
      // for one, and the menu closes in the frame after that
      if (++m.blink >= 31) this._finish(m);
      return;
    }
    const click = m.click;
    m.click = null;
    // the item under the pointer is found first, so a click counts where the pointer is now
    m.hover = click === 'left' && m.nowAt >= 0 ? m.nowAt : this._hoverAt(m);
    m.nowAt = -1;
    if (click === 'left' && m.hover >= 0) {
      m.result = m.hover + 1;
      m.blink = 0;
      return;
    }
    if (click === 'right' && m.cancel) {
      m.result = 999;            // no bar is shown for a cancel, but the wait is the same
      m.blink = 0;
    }
  }

  _finish(m) {
    if (this.cur !== m) return;
    this.cur = null;
    this.x0 = 200;               // the place goes back to its default; style and message stay (0x4157c4)
    this.y0 = 180;
    m.resolve(m.result);
  }

  // ---------------------------------------------------------------- painting

  /** Pieces side by side from `x`, each drawn up to where the next one starts. */
  _chain(ctx, pieces, x, y, sy) {
    const art = this.art;
    for (let k = 0; k < pieces.length; k++) {
      const [sx, sw, at] = pieces[k];
      const from = Math.ceil(x + at);
      const to = k + 1 < pieces.length ? Math.ceil(x + pieces[k + 1][2]) : Math.ceil(x + at + sw);
      if (to <= from) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(from, y - 1, to - from, PIECE_H + 2);
      ctx.clip();
      this.host.drawQuad(ctx, art, sx, sy, sw, PIECE_H, x + at, y, sw, PIECE_H);
      ctx.restore();
    }
  }

  /** The pieces of a box with k middle tiles. */
  _framePieces(k) {
    const out = [[FRAME.left[0], FRAME.left[1], 0]];
    let at = FRAME.left[1] * INSET - FRAME.overlap;
    out.push([FRAME.mid[0], FRAME.mid[1], at]);
    at += FRAME.mid[1] * INSET;
    for (let i = 0; i < k; i++) { out.push([FRAME.tile[0], FRAME.tile[1], at]); at += FRAME.tile[1] * INSET; }
    out.push([FRAME.right[0], FRAME.right[1], at]);
    return out;
  }

  /** The well of a box drawn with `frame` pieces: x, y and size from the box's top-left corner. */
  _well(frame) {
    const right = frame[frame.length - 1][2];
    const x = WELL.left;
    return { x, y: WELL.top, w: Math.ceil(right + WELL.intoRight) - x, h: WELL.bottom - WELL.top };
  }

  /** The light on a well of w x h, glowing in from its edges; drawn once per size and kind. */
  _glow(w, h, kind) {
    const key = `${w}x${h}:${kind}`;
    let c = this._glows.get(key);
    if (c) return c;
    const g = GLOW[kind];
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = g.tint;
    x.fillRect(0, 0, w, h);
    // A frame around the well, out of sight, whose shadow falls inward over the edges.
    const pad = 40;
    x.save();
    x.beginPath();
    x.rect(0, 0, w, h);
    x.clip();
    x.shadowColor = g.halo;
    x.shadowBlur = g.blur;
    x.fillStyle = '#000';
    for (let i = 0; i < g.passes; i++) {
      x.beginPath();
      x.rect(-pad, -pad, w + 2 * pad, h + 2 * pad);
      x.rect(0, 0, w, h);
      x.fill('evenodd');
    }
    x.restore();
    x.strokeStyle = g.line;
    x.lineWidth = 1;
    x.strokeRect(0.5, 0.5, w - 1, h - 1);
    this._glows.set(key, c);
    return c;
  }

  _font(px = TEXT.fontPx) { return `${px}px ${FONT_LATIN}, ${this.host.font}`; }

  paint(ctx) {
    const m = this.cur;
    if (!m) return;
    if (!this.art) {
      // the menu's picture did not come: it is asked for again, once a second, for as long as a menu is up
      const t = performance.now();
      if (t >= this._artAt) {
        this._artAt = t + 1000;
        this._wantArt();
      }
      return;
    }
    const n = m.items.length;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    const lay = this._layout(m);
    const { frame, well } = lay;
    for (let i = 0; i < n; i++) {
      const it = this._item(m, i);
      this._chain(ctx, frame, it.x, it.y, 0);
    }
    const msg = this.msg;
    if (msg) {
      const x = m.x0 + Math.floor(msg.width / 2);
      const y = WIN_H - (m.y0 - msg.height + 8) - msg.height;
      this.host.drawQuad(ctx, msg, 0, 0, msg.width, msg.height, x, y, msg.width, msg.height);
    }

    // the light goes under the lettering; the chosen box flashes bright, plain, bright, plain (10 frames each)
    const lit = m.blink >= 0 ? m.result - 1 : m.hover;
    if (lit >= 0 && lit < n) {
      const bright = m.blink >= 0 && Math.floor(m.blink / 10) % 2 === 0;
      const it = this._item(m, lit);
      ctx.drawImage(this._glow(well.w, well.h, bright ? 'flash' : 'hover'), it.x + well.x, it.y + well.y);
    }

    ctx.font = this._font(lay.px);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    // Latin lettering is centred on its capitals, so the labels of a row share one line whatever their
    // ascenders and descenders; a label in Japanese is centred on its own outline
    if (lay.cap === null) lay.cap = ctx.measureText('H').actualBoundingBoxAscent;
    const cap = lay.cap;
    for (let i = 0; i < n; i++) {
      // in the middle of the well, both ways, on whole pixels
      const label = m.items[i];
      const it = this._item(m, i);
      const wx = it.x + well.x;
      const wy = it.y + well.y;
      let rise = cap;
      if (CJK.test(label)) {
        if (lay.rise[i] === undefined) {
          const box = ctx.measureText(label);
          lay.rise[i] = box.actualBoundingBoxAscent - box.actualBoundingBoxDescent;
        }
        rise = lay.rise[i];
      }
      const gauge = m.gauges && m.gauges[i];
      const x = Math.round(gauge ? wx + TEXT.pad : wx + (well.w - lay.widths[i]) / 2);
      const base = Math.round(wy + (well.h + rise) / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(wx, wy, well.w, well.h);
      ctx.clip();
      this._letters(ctx, label, x, base, lay.adv);
      if (gauge) {
        this._paintGauge(ctx, this._gaugeRect(m, i), gauge.value);
        const level = String(Math.round(gauge.value * 100));
        this._letters(ctx, level, Math.round(wx + well.w - TEXT.pad - this._labelWidth(ctx, level, lay.adv)), Math.round(wy + (well.h + cap) / 2), lay.adv);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /** Lettering as the labels are set: letter by letter, each one pixel closer to the last. */
  _letters(ctx, s, x, base, adv) {
    let pen = x;
    for (const ch of s) {
      ctx.fillText(ch, pen, base);
      pen += this._advance(ctx, ch, adv) + TEXT.spacing;
    }
  }

  /** A gauge as the pause panel draws its own: slanted steps, lit up to the level. */
  _paintGauge(ctx, g, value) {
    const on = Math.round(value * GAUGE.segs);
    const sw = g.w / GAUGE.segs;
    const fill = ctx.fillStyle;
    for (let s = 0; s < GAUGE.segs; s++) {
      ctx.fillStyle = s < on ? GAUGE.on : GAUGE.off;
      ctx.beginPath();
      ctx.moveTo(g.x + s * sw + 4, g.y);
      ctx.lineTo(g.x + s * sw + sw + 1, g.y);
      ctx.lineTo(g.x + s * sw + sw - 3, g.y + g.h);
      ctx.lineTo(g.x + s * sw, g.y + g.h);
      ctx.fill();
    }
    ctx.fillStyle = fill;
  }
}
