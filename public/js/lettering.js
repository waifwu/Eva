/**
 * English lettering for the game's own pictures that carry Japanese: the port's addition, not the
 * original's. When a language other than Japanese is chosen, these pictures are changed as they come in:
 *
 *   bg02m01, bg02m02  the line under the title and settings menus
 *   bg02m03           the album's "once more in slow motion" line
 *   msg0001           the album's mouse-wheel hint
 *   savpnl1           the RETURN button: 戻る on its plate becomes BACK
 *   savpnl3           the date row of a save slot: 年 月 日 become / / and a space
 *
 * The save slot's place name is drawn by the save panel itself (placeName below), since an English name
 * is wider than the Japanese strip it replaces.
 *
 * Every change is drawn here over the original picture in its own colours; no picture is added.
 */

/** The lines, drawn in place of the pictures of the same size. */
// The two menu lines are heavy letters with a black shadow two pixels down and right; the album's two are
// lighter and have none.
const LINES = {
  bg02m01: { text: 'Choose a button and click it', px: 23, weight: 700, shadow: true },
  bg02m02: { text: 'Choose the setting to change and click it', px: 23, weight: 700, shadow: true },
  bg02m03: { text: 'Once more in slow motion', px: 25, weight: 400, shadow: false },
  msg0001: { text: 'Turn the mouse wheel to zoom the picture in and out', px: 20, weight: 400, shadow: false },
};

// The lines' colour, measured on the pictures: light cyan, its edges blended toward black.
const LINE_RGB = [161, 245, 255];
const LINE_FONT = 'Tahoma, Verdana, "Segoe UI", Arial, sans-serif';

const SERIF = '"Times New Roman", Times, "Liberation Serif", serif';

// savpnl1: RETURN's twelve cells (112 x 80), seven from (0, 725) and five from (0, 805). In each the
// plate's two characters lie in x 40..73, y 43..57 of the cell; the box below is a little larger, and its
// left and right columns are plate on every cell, lid or no lid.
const RETURN_CELLS = [...Array.from({ length: 7 }, (_, j) => [112 * j, 725]), ...Array.from({ length: 5 }, (_, j) => [112 * j, 805])];
const RETURN_BOX = { x0: 37, x1: 77, y0: 42, y1: 59 };
const RETURN_TEXT = { text: 'BACK', font: `700 13px ${SERIF}`, cx: 56.5, cy: 50 };

// savpnl3: the date row of the two slot bar looks (bars at y 603 and 675; the third is a copy of the
// first). 年, 月 and 日 sit between the digit pairs, on black, in rows 49..67 of the bar.
const DATE_BARS = [603, 675];
const DATE_ROWS = { y0: 48, y1: 68 };
const DATE_MARKS = [
  { x0: 318, x1: 339, text: '/' },   // 年, between year and month
  { x0: 365, x1: 385, text: '/' },   // 月, between month and day
  { x0: 411, x1: 430, text: '' },    // 日, between day and hour: a space
];
const DATE_RGB = [241, 146, 0];      // the colon's orange
const DATE_FONT = `700 19px ${SERIF}`;
const DATE_CY = 58;

const NAMES = new Set([...Object.keys(LINES), 'savpnl1', 'savpnl3']);

/** The picture name a picture URL asks for, lower case, or ''. */
export function pictureName(url) {
  const m = /\/api\/img\/([^?#]+)/.exec(String(url || ''));
  if (!m) return '';
  try { return decodeURIComponent(m[1]).trim().toLowerCase(); } catch { return ''; }
}

/** True when `name` is a picture this module letters for `lang`. */
export function letters(name, lang) {
  return lang !== 'ja' && NAMES.has(name);
}

/**
 * The picture `img` (an ImageBitmap) with its lettering in English, as a new ImageBitmap of the same size;
 * `img` itself when there is nothing to change or it cannot be done.
 */
export async function letter(name, img) {
  try {
    let c = null;
    if (LINES[name]) c = line(LINES[name], img.width, img.height);
    else if (name === 'savpnl1') c = relabelReturn(img);
    else if (name === 'savpnl3') c = redate(img);
    if (!c) return img;
    return await createImageBitmap(c, { premultiplyAlpha: 'none' });
  } catch {
    return img;
  }
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const rgb = (c, k = 1, a = 1) => `rgba(${Math.round(c[0] * k)}, ${Math.round(c[1] * k)}, ${Math.round(c[2] * k)}, ${a})`;

/** Cap height of a font, for centring capitals and lower case alike on a row. */
function capHeight(g) {
  const m = g.measureText('H');
  return m.actualBoundingBoxAscent || parseFloat(g.font) * 0.72;
}

// ---------------------------------------------------------------- the cyan lines

function line({ text, px, weight, shadow }, w, h) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  const room = w - 16;
  let size = px;
  g.font = `${weight} ${size}px ${LINE_FONT}`;
  while (size > 12 && g.measureText(text).width > room) {
    size -= 0.5;
    g.font = `${weight} ${size}px ${LINE_FONT}`;
  }
  const tw = g.measureText(text).width;
  const x = Math.round((w - tw) / 2 - (shadow ? 1 : 0));
  // the Japanese lines run from about row 4 to row h - 4: centre the capitals there
  const y = Math.round((h - 2) / 2 + capHeight(g) / 2);
  g.textBaseline = 'alphabetic';
  if (shadow) {
    g.fillStyle = '#000';
    for (const [dx, dy] of [[1, 2], [2, 1], [2, 2]]) g.fillText(text, x + dx, y + dy);
  }
  g.fillStyle = rgb(LINE_RGB);
  g.fillText(text, x, y);
  return c;
}

// ---------------------------------------------------------------- RETURN's plate

/**
 * Each cell's two characters are lifted off the plate (every row of the box is filled in from its left
 * and right ends, which keeps the plate's shading and a lid's edge across it), and BACK is darkened in by
 * as much as the characters darkened the plate there: the same weight under a lid as without one.
 */
function relabelReturn(img) {
  const c = makeCanvas(img.width, img.height);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const B = RETURN_BOX;
  const bw = B.x1 - B.x0 + 1;
  const bh = B.y1 - B.y0;
  const mask = textMask(RETURN_TEXT.text, RETURN_TEXT.font, bw, bh, RETURN_TEXT.cx - B.x0, RETURN_TEXT.cy - B.y0);
  for (const [cx, cy] of RETURN_CELLS) {
    const x0 = cx + B.x0;
    const y0 = cy + B.y0;
    if (x0 + bw > img.width || y0 + bh > img.height) continue;
    const d = g.getImageData(x0, y0, bw, bh);
    const p = d.data;
    const bg = new Float32Array(bw * bh * 3);
    let ratio = 1;
    for (let y = 0; y < bh; y++) {
      const l = (y * bw) * 4;
      const r = (y * bw + bw - 1) * 4;
      for (let x = 0; x < bw; x++) {
        const t = x / (bw - 1);
        const i = (y * bw + x) * 4;
        let lum = 0;
        let bgLum = 0;
        for (let k = 0; k < 3; k++) {
          const v = p[l + k] * (1 - t) + p[r + k] * t;
          bg[(y * bw + x) * 3 + k] = v;
          lum += p[i + k];
          bgLum += v;
        }
        if (bgLum > 60) ratio = Math.min(ratio, lum / bgLum);
      }
    }
    ratio = Math.max(0.15, Math.min(0.8, ratio));
    for (let i = 0; i < bw * bh; i++) {
      const a = mask[i];
      const k = 1 - a * (1 - ratio);
      for (let j = 0; j < 3; j++) p[i * 4 + j] = Math.round(bg[i * 3 + j] * k);
    }
    g.putImageData(d, x0, y0);
  }
  return c;
}

// ---------------------------------------------------------------- the date row

function redate(img) {
  const c = makeCanvas(img.width, img.height);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  for (const base of DATE_BARS) {
    if (base + DATE_ROWS.y1 > img.height) continue;
    for (const m of DATE_MARKS) {
      g.fillStyle = '#000';
      g.fillRect(m.x0, base + DATE_ROWS.y0, m.x1 - m.x0, DATE_ROWS.y1 - DATE_ROWS.y0);
      if (!m.text) continue;
      g.font = DATE_FONT;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillStyle = rgb(DATE_RGB);
      // twice, a pixel apart: as heavy as the digits beside it
      const y = base + DATE_CY + capHeight(g) / 2;
      g.fillText(m.text, (m.x0 + m.x1) / 2, y);
      g.fillText(m.text, (m.x0 + m.x1) / 2 + 1, y);
    }
  }
  return c;
}

/** Coverage (0..1) of `text` centred on (cx, cy) in a w x h box. */
function textMask(text, font, w, h, cx, cy) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  g.fillText(text, cx, cy + capHeight(g) / 2);
  const d = g.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = d[i * 4 + 3] / 255;
  return out;
}

// ---------------------------------------------------------------- save slot place names

const NAME_FONT = 'Tahoma, Verdana, "Segoe UI", Arial, sans-serif';
const NAME_PX = 14;
const NAME_MIN_PX = 10;

/**
 * Draws a place name the way the strips of savpnl3 show it: in `color` on black, 16 px high, from (x, y),
 * at most `maxW` wide (the font is made smaller for a long name).
 */
export function placeName(g, text, color, x, y, maxW) {
  if (!text) return;
  g.save();
  let px = NAME_PX;
  g.font = `700 ${px}px ${NAME_FONT}`;
  while (px > NAME_MIN_PX && g.measureText(text).width > maxW - 4) {
    px -= 0.5;
    g.font = `700 ${px}px ${NAME_FONT}`;
  }
  const w = Math.min(maxW, Math.ceil(g.measureText(text).width) + 4);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(x, y, w, 16);
  g.textBaseline = 'alphabetic';
  g.fillStyle = rgb(color);
  g.fillText(text, x + 1, y + Math.round(8 + capHeight(g) / 2));
  g.restore();
}

/** The colour of a savpnl3 name strip: its most common bright colour. */
export function stripColor(img, x, y, w, h) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const count = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 250 || Math.max(d[i], d[i + 1], d[i + 2]) < 200) continue;
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    count.set(k, (count.get(k) || 0) + 1);
  }
  let best = 0xffffff;
  let n = 0;
  for (const [k, v] of count) if (v > n) { n = v; best = k; }
  return [(best >> 16) & 255, (best >> 8) & 255, best & 255];
}
