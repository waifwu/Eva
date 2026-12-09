/**
 * The flowchart page of the pause panel: the story from the prologue down to the endings, with its choices.
 *
 * It is drawn in the panel's own manner, on its screen: line work in the orange of the save panel's display,
 * white lettering, the chapter list's tags. A choice is the game's choice window in small, its frame cut from
 * the window's own picture (select1) as the stage cuts it, with the items under it as the window's orange
 * bars; the item picked in the game being played carries the arrows the window shows on a picked row.
 *
 * The page hands it a list of steps (see main.js, pauseModel.flow); this lays them out one under another,
 * paints them, and says which one is under the pointer.
 */

// The pause panel's colours and lettering.
const ORANGE = '#f39800';
const ORANGE_DEEP = '#8a4f00';
const AMBER = '#ffbe3c';
const WHITE = '#f4f4ec';
const GREY = '#6a6a62';
const SERIF = '"Times New Roman", Times, "Hiragino Mincho ProN", "Yu Mincho", "MS PMincho", serif';
const SQUEEZE = 0.88;

// The choice window's frame in select1: rows of 32 px cut from its 59-px picture at these heights, a row being
// a left piece, a middle piece, 8-px tiles and a right piece (stage.js, MENU). The plate is one row of items,
// put together at the picture's size and shown at half of it.
const FRAME = { rows: [0, 12, 27], rowH: 32, left: [0, 32], mid: [32, 313], tile: [305, 8], right: [345, 32], scale: 0.5 };

// Sizes, in the panel's pixels.
const S = {
  gap: 20,          // the line from one step down to the next
  chapter: { w: 344, h: 30 },
  plate: { w: 388, h: 48 },
  colGap: 12,       // between items side by side
  colMax: 156,
  item: { size: 13, line: 15, pad: 7, min: 30 },
  drop: 10,         // from a plate, or to the line under the items, down to the line across them
  stop: { label: 64, gap: 12 },
  ending: { head: 15 },
  edge: 8,          // room kept at the sides
};

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const font = (size, weight = 700) => `${weight} ${size}px ${SERIF}`;

/** A box with two corners cut, as the panel's screen frames things. */
function cutBox(ctx, x, y, w, h, c = 6) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

/** The choice window's bar: a band with all four corners cut. */
function barBox(ctx, x, y, w, h, c = 5) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export class FlowView {
  constructor() {
    this.steps = [];
    this.height = 0;
    this.width = 0;
    this._plates = new Map();
    this._m = makeCanvas(1, 1).getContext('2d');
  }

  // ---------------------------------------------------------------- lettering

  _measure(s, size, weight = 700) {
    this._m.font = font(size, weight);
    return this._m.measureText(String(s)).width * SQUEEZE;
  }

  /** Lines of `s` no wider than `w`: by words, or by characters in Japanese, which has no spaces. */
  _wrap(s, w, size, most = 3) {
    const text = String(s || '');
    const words = /\s/.test(text) ? text.split(/(\s+)/).filter((p) => p.length) : [...text];
    const lines = [];
    let line = '';
    for (const p of words) {
      const next = line + p;
      if (line && this._measure(next.trimEnd(), size) > w) {
        lines.push(line.trim());
        line = p.trimStart();
      } else {
        line = next;
      }
    }
    if (line.trim()) lines.push(line.trim());
    if (lines.length > most) {
      // what does not fit goes on the last line, which is then set narrower
      const head = lines.slice(0, most - 1);
      head.push(lines.slice(most - 1).join(/\s/.test(text) ? ' ' : ''));
      return head;
    }
    return lines.length ? lines : [''];
  }

  _text(ctx, s, x, y, { size = 16, color = WHITE, align = 'left', maxW = 0, weight = 700 } = {}) {
    ctx.font = font(size, weight);
    ctx.textBaseline = 'alphabetic';
    const w = ctx.measureText(String(s)).width;
    let k = SQUEEZE;
    if (maxW && w * k > maxW) k = maxW / w;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, 1);
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(String(s), 0, 0);
    ctx.restore();
    return w * k;
  }

  // ---------------------------------------------------------------- layout

  /** Lays the steps out for a page `width` wide. */
  set(steps, width) {
    this.steps = steps || [];
    this.width = width;
    const cx = width / 2;
    let y = 6;
    for (const st of this.steps) {
      st.y = y;
      if (st.kind === 'chapter') {
        st.box = { x: cx - S.chapter.w / 2, y, w: S.chapter.w, h: S.chapter.h };
        y += S.chapter.h;
      } else {
        st.plate = { x: cx - S.plate.w / 2, y, w: S.plate.w, h: S.plate.h };
        y += S.plate.h + S.drop * 2;
        if (st.kind === 'plan') y = this._layPlan(st, y);
        else y = this._layItems(st, y);
      }
      st.bottom = y;
      // a game gone on past a choice is marked on the line under it, which is drawn longer to hold the mark
      y += S.gap + (st.here === 'after' && !st.endings ? 14 : 0);
    }
    this.height = y - S.gap + 10;
  }

  /** Items side by side; under the climax's, the endings they lead to. */
  _layItems(st, y) {
    const n = st.items.length;
    const room = this.width - S.edge * 2;
    const w = Math.min(S.colMax, (room - (n - 1) * S.colGap) / n);
    const left = this.width / 2 - (n * w + (n - 1) * S.colGap) / 2;
    const I = S.item;
    let lines = 1;
    for (const it of st.items) {
      it.lines = st.reached ? this._wrap(it.label, w - 14, I.size) : [''];
      lines = Math.max(lines, it.lines.length);
    }
    const h = Math.max(I.min, I.pad * 2 + lines * I.line);
    st.items.forEach((it, i) => { it.box = { x: left + i * (w + S.colGap), y, w, h }; });
    y += h;
    if (st.endings) {
      y += S.drop * 2;
      let el = 1;
      for (const e of st.endings) {
        e.lines = this._wrap(e.label, w - 14, I.size, 3);
        el = Math.max(el, e.lines.length);
      }
      const eh = I.pad * 2 + S.ending.head + el * I.line;
      st.endings.forEach((e, i) => { e.box = { x: left + i * (w + S.colGap), y, w, h: eh }; });
      y += eh;
    } else {
      y += S.drop * 2;
    }
    return y;
  }

  /** The date plan: a row of the three places for each stop. */
  _layPlan(st, y) {
    const room = this.width - S.edge * 2 - S.stop.label;
    const w = Math.min(S.colMax - 14, (room - 2 * S.colGap) / 3);
    const gridW = 3 * w + 2 * S.colGap;
    const left = this.width / 2 - (gridW + S.stop.label) / 2 + S.stop.label;
    const I = S.item;
    let lines = 1;
    const labels = st.places.map((p) => this._wrap(p, w - 14, I.size - 0.5, 2));
    for (const l of labels) lines = Math.max(lines, l.length);
    const h = Math.max(I.min, I.pad * 2 + lines * I.line);
    st.rows = st.cells.map((row, r) => {
      const ry = y + r * (h + S.stop.gap);
      return row.map((cell, c) => ({ ...cell, lines: st.reached ? labels[c] : [''], box: { x: left + c * (w + S.colGap), y: ry, w, h } }));
    });
    st.stopX = left - 10;
    y += 3 * h + 2 * S.stop.gap + S.drop * 2;
    return y;
  }

  // ---------------------------------------------------------------- what is where

  /** The step (and the ending in it) at (x, y) of the page, when it can be clicked. */
  hit(x, y) {
    const inside = (r) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    for (let i = 0; i < this.steps.length; i++) {
      const st = this.steps[i];
      if (st.act && inside(st.box || st.plate)) return `${i}`;
      if (st.endings) for (let j = 0; j < st.endings.length; j++) if (st.endings[j].act && inside(st.endings[j].box)) return `${i}:${j}`;
    }
    return null;
  }

  act(id) {
    const [i, j] = String(id).split(':');
    const st = this.steps[+i];
    if (!st) return null;
    return j === undefined ? st.act : st.endings?.[+j]?.act || null;
  }

  /** How far down the page the step the game is at is, to show it first; or the last one reached. */
  focusY() {
    let at = null;
    for (const st of this.steps) {
      if (st.here) at = st;
      if (st.endings) for (const e of st.endings) if (e.here) return e.box.y + e.box.h / 2;
    }
    if (!at) for (const st of this.steps) if (st.reached) at = st;
    if (!at) return 0;
    if (at.here === 'after') return at.bottom;
    const r = at.box || at.plate;
    return r.y + r.h / 2;
  }

  // ---------------------------------------------------------------- drawing

  /**
   * Paints the page with its top at y = 0 of `ctx`; `from`..`to` is the part that shows. `hover` and `flash`
   * are what hit() gave for the pointer and for the last click; `clock` counts frames.
   */
  paint(ctx, { sel, from, to, hover, flash, clock }) {
    const blink = Math.floor(clock / 36) % 2 === 0;
    const flashOn = flash && Math.floor(flash.t / 5) % 2 === 0;
    const cx = this.width / 2;
    ctx.save();
    ctx.lineCap = 'butt';
    for (let i = 0; i < this.steps.length; i++) {
      const st = this.steps[i];
      const next = this.steps[i + 1];
      // the line down to the next step
      if (next) this._down(ctx, cx, st.bottom, next.y, next.reached);
      if (st.here === 'after') this._afterMark(ctx, st, next, blink);
      if (st.bottom < from - 4 || st.y > to + 4) continue;
      const lit = (id) => (hover === id) || (flashOn && flash.id === id);
      if (st.kind === 'chapter') this._chapter(ctx, st, lit(`${i}`), blink);
      else {
        this._plate(ctx, st, sel, lit(`${i}`), blink);
        if (st.kind === 'plan') this._planGrid(ctx, st);
        else this._itemsRow(ctx, st, lit, i, blink);
      }
    }
    ctx.restore();
  }

  _down(ctx, x, y0, y1, lit) {
    ctx.fillStyle = lit ? ORANGE : ORANGE_DEEP;
    ctx.fillRect(x - 1, y0, 2, y1 - y0);
    // a chevron halfway, pointing on
    const m = Math.round((y0 + y1) / 2);
    ctx.beginPath();
    ctx.moveTo(x - 5, m - 3);
    ctx.lineTo(x, m + 2);
    ctx.lineTo(x + 5, m - 3);
    ctx.lineTo(x + 5, m);
    ctx.lineTo(x, m + 5);
    ctx.lineTo(x - 5, m);
    ctx.closePath();
    ctx.fill();
  }

  /** The blinking mark by the step the game is at. */
  _hereMark(ctx, r, blink) {
    if (!blink) return;
    ctx.fillStyle = AMBER;
    const y = r.y + r.h / 2;
    ctx.beginPath();
    ctx.moveTo(r.x - 7, y);
    ctx.lineTo(r.x - 16, y - 6);
    ctx.lineTo(r.x - 16, y + 6);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * The mark once the game has gone on past a choice: on the line down from it, before whatever comes next;
   * under the climax's choice, on the line from the item picked down to its ending.
   */
  _afterMark(ctx, st, next, blink) {
    let x = this.width / 2;
    let y0 = st.bottom;
    let y1 = next ? next.y : st.bottom + S.gap;
    const now = st.items ? st.items.find((it) => it.now) : null;
    if (st.endings) {
      if (!now) return;
      const j = st.items.indexOf(now);
      x = now.box.x + now.box.w / 2;
      y0 = now.box.y + now.box.h;
      y1 = st.endings[j].box.y;
    }
    const y = Math.round((y0 + y1) / 2);
    // the chevron on the line is at the middle: the mark stands just left of it
    this._hereMark(ctx, { x, y: y - 6, w: 0, h: 12 }, blink);
  }

  _chapter(ctx, st, lit, blink) {
    const r = st.box;
    cutBox(ctx, r.x, r.y, r.w, r.h);
    ctx.fillStyle = lit ? 'rgba(80, 46, 0, 0.85)' : 'rgba(0, 0, 0, 0.62)';
    ctx.fill();
    ctx.lineWidth = st.here || lit ? 2 : 1;
    ctx.strokeStyle = st.here || lit ? AMBER : st.reached ? ORANGE : ORANGE_DEEP;
    ctx.stroke();
    let x = r.x + 10;
    const mid = r.y + r.h / 2;
    if (st.tag) {
      ctx.font = font(10.5);
      const tw = Math.ceil(ctx.measureText(st.tag).width) + 10;
      ctx.lineWidth = 1;
      ctx.strokeStyle = st.reached ? (st.tagColor || ORANGE) : ORANGE_DEEP;
      ctx.strokeRect(x + 0.5, mid - 7.5, tw, 15);
      this._text(ctx, st.tag, x + tw / 2 + 0.5, mid + 4, { size: 10.5, color: st.reached ? (st.tagColor || ORANGE) : ORANGE_DEEP, align: 'center', maxW: tw - 6 });
      x += tw + 10;
    }
    this._text(ctx, st.label, x, mid + 6, { size: 16, color: st.reached ? WHITE : GREY, maxW: r.x + r.w - 10 - x });
    if (st.here) this._hereMark(ctx, r, blink);
  }

  /** The choice window's frame, `w` x `h`, put together from select1 the way the stage does it. */
  _plateArt(sel, w, h) {
    const key = `${w}x${h}`;
    let c = this._plates.get(key);
    if (c || !sel) return c || null;
    const k = FRAME.scale;
    const W = Math.round(w / k);
    const H = FRAME.rowH * 3;
    c = makeCanvas(W, H);
    const g = c.getContext('2d');
    const tiles = Math.max(0, Math.ceil((W - FRAME.left[1] - FRAME.mid[1] - FRAME.right[1]) / FRAME.tile[1]));
    FRAME.rows.forEach((sy, row) => {
      let at = 0;
      const dy = row * FRAME.rowH;
      for (const [sx, sw] of [FRAME.left, FRAME.mid, ...Array(tiles).fill(FRAME.tile)]) {
        g.drawImage(sel, sx, sy, sw, FRAME.rowH, at, dy, sw, FRAME.rowH);
        at += sw;
      }
      g.drawImage(sel, FRAME.right[0], sy, FRAME.right[1], FRAME.rowH, W - FRAME.right[1], dy, FRAME.right[1], FRAME.rowH);
    });
    const out = makeCanvas(w, h);
    const o = out.getContext('2d');
    o.imageSmoothingEnabled = true;
    o.imageSmoothingQuality = 'high';
    o.drawImage(c, 0, 0, W, H, 0, 0, w, h);
    this._plates.set(key, out);
    return out;
  }

  _plate(ctx, st, sel, lit, blink) {
    const r = st.plate;
    const art = this._plateArt(sel, r.w, r.h);
    if (art) {
      // a window not come to yet is drawn dimmed, as the boxes of chapters not read are
      ctx.globalAlpha = st.reached || lit ? 1 : 0.45;
      ctx.drawImage(art, r.x, r.y);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = 'rgba(30, 30, 30, 0.92)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    const inner = { x: r.x + 8, y: r.y + 7, w: r.w - 16, h: r.h - 14 };
    if (lit) {
      ctx.fillStyle = 'rgba(243, 152, 0, 0.22)';
      ctx.fillRect(inner.x, inner.y, inner.w, inner.h);
      ctx.lineWidth = 1;
      ctx.strokeStyle = AMBER;
      ctx.strokeRect(inner.x + 0.5, inner.y + 0.5, inner.w - 1, inner.h - 1);
    }
    const mid = r.y + r.h / 2;
    let x = inner.x + 8;
    if (st.tag) {
      ctx.font = font(10.5);
      const tw = Math.ceil(ctx.measureText(st.tag).width) + 10;
      ctx.lineWidth = 1;
      ctx.strokeStyle = st.reached ? ORANGE : ORANGE_DEEP;
      ctx.strokeRect(x + 0.5, mid - 7.5, tw, 15);
      this._text(ctx, st.tag, x + tw / 2 + 0.5, mid + 4, { size: 10.5, color: st.reached ? ORANGE : ORANGE_DEEP, align: 'center', maxW: tw - 6 });
      x += tw + 10;
    }
    this._text(ctx, st.title, x, mid + 6, { size: 17, color: st.reached ? WHITE : GREY, maxW: inner.x + inner.w - 8 - x });
    // past the climax's choice with the answer not known: the mark stays by the choice
    const past = st.here === 'after' && st.endings && !st.items.some((it) => it.now);
    if (st.here === true || past) this._hereMark(ctx, r, blink);
  }

  /**
   * One of the window's items: the bar is lit with the window's arrows when the game being played picked it,
   * orange when it was picked in some game, dark when it never was.
   */
  _item(ctx, it, reached) {
    const r = it.box;
    barBox(ctx, r.x, r.y, r.w, r.h);
    ctx.fillStyle = it.now ? 'rgba(64, 36, 0, 0.8)' : 'rgba(0, 0, 0, 0.6)';
    ctx.fill();
    if (it.now) {
      ctx.save();
      ctx.shadowColor = 'rgba(243, 152, 0, 0.9)';
      ctx.shadowBlur = 7;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffa31a';
      ctx.stroke();
      ctx.restore();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 236, 190, 0.55)';
      barBox(ctx, r.x + 2.5, r.y + 2.5, r.w - 5, r.h - 5, 4);
      ctx.stroke();
      // the arrows of the window's picked row, outside the bar and pointing at it
      ctx.fillStyle = ORANGE;
      const y = r.y + r.h / 2;
      for (const [x0, d] of [[r.x - 2, -1], [r.x + r.w + 2, 1]]) {
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + d * 7, y - 7);
        ctx.lineTo(x0 + d * 7, y + 7);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      ctx.lineWidth = it.ever ? 1.5 : 1;
      ctx.strokeStyle = it.ever ? ORANGE : ORANGE_DEEP;
      ctx.stroke();
    }
    if (!reached) return;
    const I = S.item;
    const lines = it.lines || [''];
    const top = r.y + (r.h - lines.length * I.line) / 2 + I.line - 3.5;
    lines.forEach((ln, k) => {
      this._text(ctx, ln, r.x + r.w / 2, top + k * I.line, { size: I.size, color: it.now || it.ever ? WHITE : GREY, align: 'center', maxW: r.w - 12 });
    });
  }

  /** Lines from the plate down to a row of boxes: across above them, then down into each. */
  _fanOut(ctx, cx, y0, boxes, litIndex) {
    const yBus = y0 + S.drop;
    const xs = boxes.map((b) => b.x + b.w / 2);
    ctx.fillStyle = ORANGE_DEEP;
    ctx.fillRect(cx - 1, y0, 2, S.drop);
    ctx.fillRect(Math.min(...xs) - 1, yBus - 1, Math.max(...xs) - Math.min(...xs) + 2, 2);
    xs.forEach((x, i) => ctx.fillRect(x - 1, yBus, 2, boxes[i].y - yBus));
    if (litIndex >= 0) {
      const x = xs[litIndex];
      ctx.fillStyle = ORANGE;
      ctx.fillRect(cx - 1, y0, 2, S.drop + 1);
      ctx.fillRect(Math.min(cx, x) - 1, yBus - 1, Math.abs(x - cx) + 2, 2);
      ctx.fillRect(x - 1, yBus, 2, boxes[litIndex].y - yBus);
    }
  }

  /** Lines from a row of boxes down to one point under them. */
  _fanIn(ctx, cx, boxes, y1, litIndex) {
    const yTop = Math.max(...boxes.map((b) => b.y + b.h));
    const yBus = y1 - S.drop;
    const xs = boxes.map((b) => b.x + b.w / 2);
    ctx.fillStyle = ORANGE_DEEP;
    xs.forEach((x, i) => ctx.fillRect(x - 1, boxes[i].y + boxes[i].h, 2, yBus - (boxes[i].y + boxes[i].h)));
    ctx.fillRect(Math.min(...xs) - 1, yBus - 1, Math.max(...xs) - Math.min(...xs) + 2, 2);
    ctx.fillRect(cx - 1, yBus, 2, y1 - yBus);
    if (litIndex >= 0) {
      const x = xs[litIndex];
      const b = boxes[litIndex];
      ctx.fillStyle = ORANGE;
      ctx.fillRect(x - 1, b.y + b.h, 2, yBus - (b.y + b.h));
      ctx.fillRect(Math.min(cx, x) - 1, yBus - 1, Math.abs(x - cx) + 2, 2);
      ctx.fillRect(cx - 1, yBus, 2, y1 - yBus);
    }
    return yTop;
  }

  _itemsRow(ctx, st, lit, i, blink) {
    const cx = this.width / 2;
    const boxes = st.items.map((it) => it.box);
    const now = st.items.findIndex((it) => it.now);
    this._fanOut(ctx, cx, st.plate.y + st.plate.h, boxes, now);
    if (st.endings) {
      // each item straight down into its ending
      st.items.forEach((it, j) => {
        const e = st.endings[j];
        const x = it.box.x + it.box.w / 2;
        ctx.fillStyle = it.now ? ORANGE : ORANGE_DEEP;
        ctx.fillRect(x - 1, it.box.y + it.box.h, 2, e.box.y - (it.box.y + it.box.h));
      });
      st.endings.forEach((e, j) => this._ending(ctx, e, lit(`${i}:${j}`), blink));
    } else {
      this._fanIn(ctx, cx, boxes, st.bottom, now);
    }
    for (const it of st.items) this._item(ctx, it, st.reached);
  }

  _ending(ctx, e, lit, blink) {
    const r = e.box;
    cutBox(ctx, r.x, r.y, r.w, r.h);
    ctx.fillStyle = lit ? 'rgba(80, 46, 0, 0.85)' : 'rgba(0, 0, 0, 0.62)';
    ctx.fill();
    ctx.lineWidth = e.here || lit ? 2 : 1;
    ctx.strokeStyle = e.here || lit ? AMBER : e.reached ? ORANGE : ORANGE_DEEP;
    ctx.stroke();
    const I = S.item;
    this._text(ctx, e.head, r.x + r.w / 2, r.y + I.pad + 10, { size: 11, color: e.reached ? ORANGE : ORANGE_DEEP, align: 'center', maxW: r.w - 12 });
    const lines = e.lines || [''];
    const top = r.y + I.pad + S.ending.head + (r.h - I.pad * 2 - S.ending.head - lines.length * I.line) / 2 + I.line - 3.5;
    lines.forEach((ln, k) => {
      this._text(ctx, ln, r.x + r.w / 2, top + k * I.line, { size: I.size, color: e.reached ? WHITE : GREY, align: 'center', maxW: r.w - 12 });
    });
    if (e.here) this._hereMark(ctx, r, blink);
  }

  /** The date plan's grid: the stops down, the places across, the plan picked joined by a line. */
  _planGrid(ctx, st) {
    const cx = this.width / 2;
    const rows = st.rows;
    const path = st.path || [];
    this._fanOut(ctx, cx, st.plate.y + st.plate.h, rows[0].map((c) => c.box), path[0] ?? -1);
    // from the place of one stop to the place of the next
    ctx.fillStyle = ORANGE;
    for (let r = 0; r < 2; r++) {
      const a = path[r];
      const b = path[r + 1];
      if (!(a >= 0 && b >= 0)) continue;
      const ra = rows[r][a].box;
      const rb = rows[r + 1][b].box;
      const xa = ra.x + ra.w / 2;
      const xb = rb.x + rb.w / 2;
      const yMid = Math.round((ra.y + ra.h + rb.y) / 2);
      ctx.fillRect(xa - 1, ra.y + ra.h, 2, yMid - (ra.y + ra.h));
      ctx.fillRect(Math.min(xa, xb) - 1, yMid - 1, Math.abs(xb - xa) + 2, 2);
      ctx.fillRect(xb - 1, yMid, 2, rb.y - yMid);
    }
    this._fanIn(ctx, cx, rows[2].map((c) => c.box), st.bottom, path[2] ?? -1);
    rows.forEach((row, r) => {
      const b = row[0].box;
      this._text(ctx, st.stops[r], st.stopX, b.y + b.h / 2 + 4, { size: 11, color: st.reached ? ORANGE : ORANGE_DEEP, align: 'right', maxW: S.stop.label - 8 });
      for (const cell of row) this._item(ctx, cell, st.reached);
    });
  }
}
