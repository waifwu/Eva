/**
 * `select02`: the row of boxes under the title picture (Start, Load, ...) and the lists of the System
 * Settings screen. Each item is a box of its own cut from the picture `select2`; the item under the pointer
 * carries a bar, and the chosen one flashes between the two bar pictures for 31 frames before the script
 * goes on (object at renderer + 0x1304; sub_00414440, sub_00414650, sub_004149a0, sub_004156e0).
 *
 * Coordinates in the original count up from the bottom of the window; they are turned round here.
 */

const WIN_H = 666;
const PIECE_H = 59;
const INSET = 0.998;             // side by side, a piece counts for 99.8 % of its width
const ALPHA_PATCH = { x0: 14, y0: 12, x1: 255, y1: 46, alpha: 119 }; // the inside of a box is made this see-through (0x415a50)
const FRAME = { left: [0, 32], mid: [32, 116], tile: [108, 8], right: [148, 32], overlap: 0.3 };
const BAR = { left: [0, 64], mid: [64, 52], tile: [64, 8], right: [116, 64], back: 0.5, rows: [59, 118] };
// The lettering as the game shows it: measured on screenshots of the running game, the labels are Tahoma
// in a 26-pixel cell (an em of 21.54) with each letter set one pixel closer to the last ("Settings" 70.9
// wide, "System Settings" 139.3, capitals 16 high).
const TEXT = { w: 242, h: 32, ascent: 23, fontPx: 21.54, spacing: -1 };
const FONT_LATIN = 'Tahoma, Verdana, "DejaVu Sans", Arial';

/** Length of a text in Shift-JIS bytes, which is how the original measures its labels. */
function sjisBytes(s) {
  let n = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    n += c < 0x80 || (c >= 0xff61 && c <= 0xff9f) ? 1 : 2;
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
   * click when `cancel` is allowed. It opens at once, with no animation.
   */
  async open(labels, { cancel = false } = {}) {
    this.abort();
    await this._wantArt();
    const items = labels.slice(0, 40).map((s) => String(s ?? ''));
    return new Promise((resolve) => {
      this.cur = {
        items, cancel, resolve,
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
    m.items = labels.slice(0, 40).map((s) => String(s ?? ''));
    m.bc = m.items.reduce((v, s) => Math.max(v, sjisBytes(s)), 0);
  }

  abort() { this.cur = null; }

  // ---------------------------------------------------------------- layout

  /** Top-left corner of item i's box, y down (sub_00414440). */
  _item(m, i) {
    const { a, b, c } = m.style;
    let x;
    let up;
    if (a === 1) {
      x = (b + 200) * i + m.x0 + 22;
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

  /** Where the text of item i starts: 22 right of and 10 above the box's corner, 32 high. */
  _text(m, i) {
    const it = this._item(m, i);
    return { x: it.x + 22, y: WIN_H - (it.up + 10) - TEXT.h };
  }

  _hoverAt(m) {
    const { x, y } = this.host.mouse;
    if (x < 0 || y < 0) return -1;
    const w = 10 * m.bc;
    for (let i = 0; i < m.items.length; i++) {
      const t = this._text(m, i);
      // edges included; the rectangle is 31.936 high counted up from the text's bottom edge
      if (x >= t.x && x <= t.x + w && y <= t.y + TEXT.h && y >= t.y + TEXT.h - 31.936) return i;
    }
    return -1;
  }

  // ---------------------------------------------------------------- input and stepping

  /** 0 = left button, 2 = right button. The click is acted on in the next frame, as the original polls it. */
  pointerDown(button) {
    const m = this.cur;
    if (!m) return false;
    if (m.blink < 0 && !m.click) m.click = button === 2 ? 'right' : 'left';
    return true;
  }

  step() {
    const m = this.cur;
    if (!m) return;
    if (m.blink >= 0) {
      // the bar shows the second picture for 10 frames, the first for 10, the second for 10, the first
      // for one, and the menu closes in the frame after that
      if (++m.blink >= 31) this._finish(m);
      return;
    }
    const click = m.click;
    m.click = null;
    // the item under the pointer is found first, so a click counts where the pointer is now
    m.hover = this._hoverAt(m);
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

  _framePieces(bc) {
    const k = bc >= 14 ? bc - 13 : 0;
    const out = [[FRAME.left[0], FRAME.left[1], 0]];
    let at = FRAME.left[1] * INSET - FRAME.overlap;
    out.push([FRAME.mid[0], FRAME.mid[1], at]);
    at += FRAME.mid[1] * INSET;
    for (let i = 0; i < k; i++) { out.push([FRAME.tile[0], FRAME.tile[1], at]); at += FRAME.tile[1] * INSET; }
    out.push([FRAME.right[0], FRAME.right[1], at]);
    return out;
  }

  _barPieces(bc) {
    const k = bc >= 10 ? bc - 9 : 0;
    const out = [[BAR.left[0], BAR.left[1], 0]];
    let at = BAR.left[1] * INSET;
    out.push([BAR.mid[0], BAR.mid[1], at]);
    at += BAR.mid[1] * INSET;
    for (let i = 0; i < k; i++) { out.push([BAR.tile[0], BAR.tile[1], at]); at += BAR.tile[1] * INSET; }
    out.push([BAR.right[0], BAR.right[1], at - BAR.back]);
    return out;
  }

  _font() { return `${TEXT.fontPx}px ${FONT_LATIN}, ${this.host.font}`; }

  paint(ctx) {
    const m = this.cur;
    if (!m || !this.art) return;
    const n = m.items.length;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    const frame = this._framePieces(m.bc);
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

    ctx.font = this._font();
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const bar = this._barPieces(m.bc);
    const lit = m.blink >= 0 ? m.result - 1 : m.hover;
    const variant = m.blink >= 0 && Math.floor(m.blink / 10) % 2 === 0 ? 1 : 0;
    for (let i = 0; i < n; i++) {
      const t = this._text(m, i);
      ctx.save();
      ctx.beginPath();
      ctx.rect(t.x, t.y, TEXT.w, TEXT.h + 1);
      ctx.clip();
      ctx.translate(t.x + 0.5, t.y + 0.5 + TEXT.ascent);
      let pen = 0;
      for (const ch of m.items[i]) {
        ctx.fillText(ch, pen, 0);
        pen += ctx.measureText(ch).width + TEXT.spacing;
      }
      ctx.restore();
      if (i === lit) {
        const it = this._item(m, i);
        this._chain(ctx, bar, it.x - 18, it.y + 2, BAR.rows[variant]);
      }
    }
    ctx.restore();
  }
}
