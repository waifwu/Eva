/**
 * Lettering for the game's own pictures in the reader's language: the port's addition, not the original's.
 * When a language other than Japanese is chosen, these pictures are changed as they come in:
 *
 *   bg02m01, bg02m02  the line under the title and settings menus
 *   bg02m03           the album's "once more in slow motion" line
 *   msg0001           the album's mouse-wheel hint
 *   savpnl1           the RETURN button: 戻る on its plate becomes BACK
 *   savpnl3           the date row of a save slot: 年 月 日 become / / and a space
 *
 * In Russian and Spanish the English of the panels' pictures is lettered too:
 *
 *   savpnl1           RETURN over each look of the button, and SAVE, LOAD and VOID on the levers' caps
 *   savpnl2          the SAVE PANEL plate, the IRON MAIDEN plate beside it and RETURN
 *   savpnl3           DATE OF THE REAL WORLD on the slot bars
 *   album1            the ALBUM PANEL plate and its IRON MAIDEN plate
 *   cmnd1             the exploration menu: look, move, talk and think under the buttons' Japanese, and
 *                     SYSTEM, DISK, MEMORY and RESET on its SYSTEM panel
 *
 * The save slot's place name is drawn by the save panel itself (placeName below), since an English name
 * is wider than the Japanese strip it replaces.
 *
 * Every change is drawn here over the original picture in its own colours; no picture is added. The title
 * logo (BG02tl01, BG02tl02) is the exception: it is lettered anew on a picture of its size (title-logo.js).
 */

import { pictureWords, fingerHintWords } from './ui-words.js';
import { TITLE_NAMES, letterLogo } from './title-logo.js';

/** The lines, drawn in place of the pictures of the same size. */
// The two menu lines are heavy letters with a black shadow two pixels down and right; the album's two are
// lighter and have none.
// The menus' lines (bg02m01, bg02m02) have strokes about 4 px wide in Japanese. Tahoma's bold makes them
// 5.6 px and its regular 3.4, so they are set regular with an edge of `stroke` px round each letter.
const LINES = {
  bg02m01: { px: 23, weight: 400, stroke: 0.6, shadow: true },
  bg02m02: { px: 23, weight: 400, stroke: 0.6, shadow: true },
  bg02m03: { px: 25, weight: 400, shadow: false },
  msg0001: { px: 20, weight: 400, shadow: false },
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
const RETURN_TEXT = { font: `700 13px ${SERIF}`, cx: 56.5, cy: 50 };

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

// The plates' engraved names (the pause panel letters its own the same way): their lettering lies in these
// columns and rows, the row `from` above it is plain, and the new name stands on `base` from `left`. The
// plate's own metal starts at the row `top`: a name with an accent on a capital (ÁLBUM) is made small enough
// to stay under it.
const PLATES = {
  savpnl2: { x0: 30, x1: 302, y0: 25, y1: 58, top: 21, from: 22, base: 55, capPx: 41, maxW: 266, left: 35, key: 'savePlate' },
  album1: { x0: 173, x1: 412, y0: 220, y1: 251, top: 215, from: 219, base: 246, capPx: 41, maxW: 232, left: 177, key: 'albumPlate' },
};
const PLATE_INK = '#6b695b';
const PLATE_EDGE = 'rgba(252, 251, 228, 0.95)';

// The small IRON MAIDEN / SPECIAL EDITION plates: the inside of their frame, between the rivets, and the
// two lines' baselines.
const EDITION = {
  savpnl2: { x0: 314, x1: 437, y0: 30, y1: 54, bases: [41, 52], px: 12 },
  album1: { x0: 425, x1: 549, y0: 224, y1: 248, bases: [234, 246], px: 12 },
};
const EDITION_INK = '#4c4b42';

// RETURN over a lamp key's frame, as the pause panel's lamp keys have their names: from a corner `o`, the
// name lies in the rows and columns of `label`, the frame's top line in the rows of `line`; each row of the
// name's place takes the metal's colour from column `metal`.
const LAMP = {
  label: { x: 17, y: 14, w: 55, h: 11, textX: 20, base: 24 },
  line: { y: 19, h: 3, to: 72 },
  font: `700 10.5px ${SERIF}`, ink: '#d6d9dd', lineInk: '#d2d5d9',
};
const RETURN_LABEL = { o: [651, 446], metal: 653 };          // savpnl2
const CELL_LABEL = { dx: -4, dy: -2, metal: 2 };              // each of savpnl1's RETURN cells

// DATE OF THE REAL WORLD: orange on black in these columns, rows bar + 33..45
const DATE_LABEL = { x0: 291, x1: 492, dy0: 33, dy1: 46, base: 45, px: 18, rgb: [225, 136, 0] };

// savpnl1: the SAVE, LOAD and VOID levers, each a run of cells as the save panel reads them. On the first
// eight or nine cells the word stands on the cap, lower and flatter as the cap tips back; on each cell it
// is found as the pale pixels in columns x0..x1 with cap colour on both sides, within `reach`, in the same
// row. Between its bevels (columns face0..face1) the cap is one colour across each row.
const cellRun = (x0, y, w, n) => Array.from({ length: n }, (_, j) => [x0 + w * j, y]);
const LEVERS = [
  { w: 96, h: 179, cells: [...cellRun(0, 0, 96, 9), ...cellRun(0, 179, 96, 3)] },
  { w: 96, h: 185, cells: [...cellRun(288, 179, 96, 6), ...cellRun(0, 364, 96, 6)] },
  { w: 96, h: 176, cells: [...cellRun(576, 364, 96, 3), ...cellRun(0, 549, 96, 9)] },
];
const CAP = { x0: 20, x1: 74, face0: 19, face1: 66, reach: 22, minPixels: 12, shade: 0.15 };

// cmnd1, the exploration menu (stage.js CMND): rows look, move, talk and think of 272 x 128 cells, idle,
// pointed at and pressed, and then the SYSTEM panel three times down column 816. Under a button's Japanese
// its word stands in rows 75..91 of the cell, six lower when pressed; the rows just above and below it are
// plain plate. A lit plate glows in the middle, so the word is lifted along columns, and the new word
// darkens the plate by as much as the old one did. It is the hint's word for the verb (main.js), in a
// typewriter face like the original's, a pixel higher to leave room for the descenders of р, у and д.
const MONO = '"Courier New", Courier, "Liberation Mono", "Nimbus Mono PS", monospace';
const SANS = 'Arial, Helvetica, "Liberation Sans", sans-serif';
const CMND_CELL = { w: 272, h: 128, rows: 4, looks: 3, pressed: 2, pressedDy: 6 };
const CMND_WORD = { x0: 64, x1: 206, y0: 70, y1: 96, cx: 133, base: 90, font: `700 23px ${MONO}`, maxW: 128, thin: 1.5 };
// The SYSTEM panel's labels, each lifted along its rows inside a box clear of the frames round SYSTEM and
// RESET and of the lamps under DISK and MEMORY, and lettered in its own ink, centred on cx, on `base`. The
// original's letters are thinner than a browser's: the edges of the new ones are taken down (coverage to the
// power LABEL_THIN, or CMND_WORD.thin on the buttons), which keeps their cores, and the ink is as light as
// the original's letters are on average.
const LABEL_THIN = 1.6;
const SYSTEM_PANEL = { x: 816, h: 144, n: 3 };
const SYSTEM_LABELS = [
  { key: 'system', x0: 11, x1: 77, y0: 24, y1: 39, cx: 44, base: 37, px: 15, maxW: 60, ink: [116, 115, 102] },
  { key: 'disk', x0: 90, x1: 131, y0: 16, y1: 28, cx: 110, base: 26, px: 11, maxW: 38, ink: [80, 79, 70] },
  { key: 'memory', x0: 82, x1: 136, y0: 44, y1: 56, cx: 109, base: 54, px: 11, maxW: 50, ink: [80, 79, 70] },
  { key: 'reset', x0: 86, x1: 134, y0: 75, y1: 90, cx: 110, base: 88, px: 15, maxW: 46, ink: [229, 10, 10] },
];

const NAMES = new Set([...Object.keys(LINES), 'savpnl1', 'savpnl3']);
// lettered only in the languages whose words name the panels' plates (ui-words.js: Russian, Spanish, Portuguese)
const NAMES_WHOLE = new Set(['savpnl2', 'album1', 'cmnd1']);
const lettersPanels = (lang) => !!pictureWords(lang).savePlate;

/** The picture name a picture URL asks for, lower case, or ''. */
export function pictureName(url) {
  const m = /\/api\/img\/([^?#]+)/.exec(String(url || ''));
  if (!m) return '';
  try { return decodeURIComponent(m[1]).trim().toLowerCase(); } catch { return ''; }
}

/** True when `name` is a picture this module letters for `lang`. */
export function letters(name, lang) {
  if (lang === 'ja') return false;
  return NAMES.has(name) || TITLE_NAMES.has(name) || (NAMES_WHOLE.has(name) && lettersPanels(lang));
}

/**
 * The picture `img` (an ImageBitmap) with its lettering in `lang`, as a new ImageBitmap of the same size;
 * `img` itself when there is nothing to change or it cannot be done.
 */
export async function letter(name, img, lang = 'en') {
  try {
    const words = pictureWords(lang);
    const ru = lettersPanels(lang);   // the panels' English is lettered too
    let c = null;
    if (TITLE_NAMES.has(name)) c = letterLogo(name, img, lang);
    else if (LINES[name]) c = line({ ...LINES[name], text: words.lines[name] }, img.width, img.height);
    else if (name === 'savpnl1') {
      c = relabelReturn(img, words.back);
      if (ru) {
        relabelCells(c, words.ret);
        relabelLevers(c, words.levers);
      }
    } else if (name === 'savpnl3') {
      c = redate(img);
      if (ru) relabelDate(c, words.date);
    } else if (ru && (name === 'savpnl2' || name === 'album1')) {
      c = makeCanvas(img.width, img.height);
      c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
      plate(c, PLATES[name], words[PLATES[name].key]);
      edition(c, EDITION[name], words.edition);
      if (name === 'savpnl2') lampName(c, RETURN_LABEL.o, RETURN_LABEL.metal, words.ret);
    } else if (ru && name === 'cmnd1' && img.width === 1024 && img.height === 512) {
      c = makeCanvas(img.width, img.height);
      c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
      relabelCommands(c, words.verbs);
      relabelSystem(c, words.system);
    }
    if (!c) return img;
    return await createImageBitmap(withClearColours(c, img), { premultiplyAlpha: 'none' });
  } catch {
    return img;
  }
}

/**
 * The album's hint for a finger (the port's), as a canvas of msg0001's size `w` x `h`: lettered as that line
 * is in English and Russian, in `lang`, Japanese included.
 */
export function fingerHint(lang, w, h) {
  return line({ ...LINES.msg0001, text: fingerHintWords(lang) }, w, h);
}

/**
 * The canvas `c` as straight-alpha pixels, with the colours a canvas does not keep put back. A canvas keeps
 * no colour under alpha 0 and only a rounded one under a low alpha, but the stage samples a picture between
 * its texels in straight alpha, as the original's Direct3D does: a see-through texel left black darkens the
 * edge of what is beside it, as a dark seam down the left of the save panel's levers. Where the lettering left
 * a pixel as it was in `img`, the game's picture, it gets that pixel back as the picture has it; any other
 * see-through pixel takes the colour of the visible ones around it.
 */
function withClearColours(c, img) {
  const { width: w, height: h } = c;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  const p = d.data;
  const orig = img && img.width === w && img.height === h ? straightPixels(img) : null;
  const src = p.slice();
  for (let i = 0; i < p.length; i += 4) {
    const a = src[i + 3];
    if (a === 255) continue;
    if (orig && orig[i + 3] === a) {
      // under a low alpha a canvas rounds the colour to a step of 255 / alpha
      const slack = a ? Math.ceil(255 / a) + 1 : 255;
      if (Math.abs(orig[i] - src[i]) <= slack && Math.abs(orig[i + 1] - src[i + 1]) <= slack
        && Math.abs(orig[i + 2] - src[i + 2]) <= slack) {
        p[i] = orig[i];
        p[i + 1] = orig[i + 1];
        p[i + 2] = orig[i + 2];
        continue;
      }
    }
    if (a) continue;
    const x = (i >> 2) % w;
    const y = Math.floor((i >> 2) / w);
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        const j = (yy * w + xx) * 4;
        const k = src[j + 3];
        r += src[j] * k;
        g += src[j + 1] * k;
        b += src[j + 2] * k;
        n += k;
      }
    }
    if (!n) continue;
    p[i] = r / n;
    p[i + 1] = g / n;
    p[i + 2] = b / n;
  }
  return d;
}

let readGl;
let readGlIdle = null;
// The context is there for a handful of pictures, read when a language is first shown: it is let go a while
// after the last one, and made again when the next is read.
const READ_GL_KEEP_MS = 10000;

function letReadGlGo() {
  readGlIdle = null;
  const gl = readGl;
  readGl = undefined;
  try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* gone already */ }
}

/**
 * The straight-alpha pixels of the bitmap `img`, colours under alpha 0 included, read back through WebGL (a
 * canvas would drop those colours); null when that cannot be done.
 */
function straightPixels(img) {
  try {
    // one the browser took away (a phone's page out of sight) is not waited for: a new one is made
    if (readGl === undefined || (readGl && readGl.isContextLost())) {
      readGl = document.createElement('canvas').getContext('webgl', { premultipliedAlpha: false }) || null;
    }
    const gl = readGl;
    if (!gl || gl.isContextLost()) return null;
    clearTimeout(readGlIdle);
    readGlIdle = setTimeout(letReadGlGo, READ_GL_KEEP_MS);
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
      const out = new Uint8Array(img.width * img.height * 4);
      // the first row uploaded is the framebuffer's row 0, which readPixels returns first
      gl.readPixels(0, 0, img.width, img.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return gl.getError() === gl.NO_ERROR ? out : null;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(tex);
    }
  } catch {
    return null;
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

function line({ text, px, weight, stroke = 0, shadow }, w, h) {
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
  g.lineWidth = stroke;
  g.lineJoin = 'round';
  const put = (colour, dx, dy) => {
    g.fillStyle = colour;
    g.fillText(text, x + dx, y + dy);
    if (stroke) {
      g.strokeStyle = colour;
      g.strokeText(text, x + dx, y + dy);
    }
  };
  if (shadow) for (const [dx, dy] of [[1, 2], [2, 1], [2, 2]]) put('#000', dx, dy);
  put(rgb(LINE_RGB), 0, 0);
  return c;
}

// ---------------------------------------------------------------- RETURN's plate

/**
 * Each cell's two characters are lifted off the plate (every row of the box is filled in from its left
 * and right ends, which keeps the plate's shading and a lid's edge across it), and BACK is darkened in by
 * as much as the characters darkened the plate there: the same weight under a lid as without one.
 */
function relabelReturn(img, text) {
  const c = makeCanvas(img.width, img.height);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const B = RETURN_BOX;
  const bw = B.x1 - B.x0 + 1;
  const bh = B.y1 - B.y0;
  const mask = textMask(text, RETURN_TEXT.font, bw, bh, RETURN_TEXT.cx - B.x0, RETURN_TEXT.cy - B.y0, bw - 5);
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

/**
 * Coverage (0..1) of `text` centred on (cx, cy) in a w x h box, narrowed to `maxW` if it is wider; with
 * `onBase`, centred on cx and standing on row cy.
 */
function textMask(text, font, w, h, cx, cy, maxW = Infinity, onBase = false) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  const k = Math.min(1, maxW / Math.max(1, g.measureText(text).width));
  g.translate(cx, 0);
  g.scale(k, 1);
  g.fillText(text, 0, onBase ? cy : cy + capHeight(g) / 2);
  const d = g.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = d[i * 4 + 3] / 255;
  return out;
}

// ---------------------------------------------------------------- the Russian and Spanish panel lettering

/** A plate's engraved name: its old lettering goes, every column taking the colour it has just above. */
function plate(c, P, text) {
  if (!P || !text) return;
  const g = c.getContext('2d', { willReadFrequently: true });
  const plain = g.getImageData(P.x0, P.from, P.x1 - P.x0, 1);
  for (let y = P.y0; y < P.y1; y++) g.putImageData(plain, P.x0, y);
  g.save();
  g.font = `700 ${P.capPx}px ${SERIF}`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const m = g.measureText(text);
  const s = Math.min(1, (P.base - P.top) / (m.actualBoundingBoxAscent || 1));
  const k = Math.min(1, P.maxW / (m.width * s));
  g.translate(P.left, P.base);
  g.scale(k * s, s);
  g.fillStyle = PLATE_EDGE;     // the light edge the engraved letters have
  g.fillText(text, 1.2, 1);
  g.fillStyle = PLATE_INK;
  g.fillText(text, 0, 0);
  g.restore();
}

/** The small edition plate: its two lines go (each row runs from its left end to its right) and two come. */
function edition(c, E, lines) {
  if (!E || !lines) return;
  const g = c.getContext('2d', { willReadFrequently: true });
  const w = E.x1 - E.x0 + 1;
  const d = g.getImageData(E.x0 - 1, E.y0, w + 2, E.y1 - E.y0);
  const p = d.data;
  const rw = (w + 2) * 4;
  for (let y = 0; y < E.y1 - E.y0; y++) {
    const l = y * rw;
    const r = l + rw - 4;
    for (let x = 1; x <= w; x++) {
      const t = x / (w + 1);
      for (let k = 0; k < 3; k++) p[l + x * 4 + k] = Math.round(p[l + k] * (1 - t) + p[r + k] * t);
    }
  }
  g.putImageData(d, E.x0 - 1, E.y0);
  g.save();
  g.font = `700 ${E.px}px ${SERIF}`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const room = w - 4;
  const cx = E.x0 + w / 2;
  lines.forEach((text, i) => {
    const tw = g.measureText(text).width;
    const k = Math.min(1, room / tw);
    g.save();
    g.translate(cx - (tw * k) / 2, E.bases[i]);
    g.scale(k, 1);
    g.fillStyle = 'rgba(252, 251, 228, 0.8)';
    g.fillText(text, 0.6, 0.6);
    g.fillStyle = EDITION_INK;
    g.fillText(text, 0, 0);
    g.restore();
  });
  g.restore();
}

/** A lamp key's name over its frame's top line, from corner `o`; the line runs on after the name. */
function lampName(c, o, metalX, text) {
  const g = c.getContext('2d', { willReadFrequently: true });
  const K = LAMP;
  const [ox, oy] = o;
  for (let r = 0; r < K.label.h; r++) {
    const px = g.getImageData(metalX, oy + K.label.y + r, 1, 1).data;
    g.fillStyle = `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
    g.fillRect(ox + K.label.x, oy + K.label.y + r, K.label.w, 1);
  }
  g.save();
  g.font = K.font;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  if ('letterSpacing' in g) g.letterSpacing = '0.6px';
  const tw = g.measureText(text).width;
  const k = Math.min(1, (K.label.w - 6) / tw);
  g.translate(ox + K.label.textX, oy + K.label.base);
  g.scale(k, 1);
  g.fillStyle = K.ink;
  g.fillText(text, 0, 0);
  g.restore();
  const end = ox + K.label.textX + Math.ceil(tw * k) + 3;
  g.fillStyle = K.lineInk;
  g.fillRect(end, oy + K.line.y, ox + K.line.to - end, K.line.h);
}

/** RETURN over every look of the button in savpnl1. */
function relabelCells(c, text) {
  for (const [cx, cy] of RETURN_CELLS) {
    if (cx + 112 > c.width || cy + 80 > c.height) continue;
    lampName(c, [cx + CELL_LABEL.dx, cy + CELL_LABEL.dy], cx + CELL_LABEL.metal, text);
  }
}

/** DATE OF THE REAL WORLD on both slot bar looks. */
function relabelDate(c, text) {
  const g = c.getContext('2d');
  const D = DATE_LABEL;
  for (const base of DATE_BARS) {
    g.fillStyle = '#000';
    g.fillRect(D.x0, base + D.dy0, D.x1 - D.x0, D.dy1 - D.dy0);
    g.save();
    g.font = `700 ${D.px}px ${SERIF}`;
    g.textAlign = 'left';   // the date marks before this centre theirs
    g.textBaseline = 'alphabetic';
    const tw = g.measureText(text).width;
    const k = Math.min(1, (D.x1 - D.x0 - 4) / tw);
    g.translate((D.x0 + D.x1) / 2 - (tw * k) / 2, base + D.base);
    g.scale(k, 1);
    g.fillStyle = rgb(D.rgb);
    g.fillText(text, 0, 0);
    g.restore();
  }
}

/** The levers' words, `words` in SAVE, LOAD, VOID order, on every cell of each lever that shows one. */
function relabelLevers(c, words) {
  if (!words) return;
  const g = c.getContext('2d', { willReadFrequently: true });
  LEVERS.forEach((L, i) => {
    if (!words[i]) return;
    for (const [x, y] of L.cells) {
      if (x + L.w <= c.width && y + L.h <= c.height) leverCell(g, x, y, L.w, L.h, words[i]);
    }
  });
}

/**
 * One lever cell: the old word goes (each of its rows takes the cap's colour in that row) and `text` fills
 * the same box, each row in the old word's own colour there, a little shade around it as the old one had.
 */
function leverCell(g, cx, cy, w, h, text) {
  const d = g.getImageData(cx, cy, w, h);
  const p = d.data;
  const at = (x, y) => (y * w + x) * 4;
  const hi = (i) => Math.max(p[i], p[i + 1], p[i + 2]);
  const sat = (i) => hi(i) - Math.min(p[i], p[i + 1], p[i + 2]);
  const cap = (i) => sat(i) > 55 && hi(i) > 60;
  const nearCap = (x, y, dir) => {
    for (let k = 1; k <= CAP.reach; k++) {
      const xx = x + dir * k;
      if (xx < 0 || xx >= w) return false;
      if (cap(at(xx, y))) return true;
    }
    return false;
  };
  // the old word
  const word = new Uint8Array(w * h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = CAP.x0; x < CAP.x1; x++) {
      const i = at(x, y);
      if (sat(i) >= 48 || hi(i) <= 105 || !nearCap(x, y, -1) || !nearCap(x, y, 1)) continue;
      word[y * w + x] = 1;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (n < CAP.minPixels) return;
  const near = (x, y) => {
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) if (word[yy * w + xx]) return true;
    }
    return false;
  };
  // each row's cap colour (the middle value of the face away from the word) and word colour (the brighter
  // half of its pixels)
  const ry0 = Math.max(0, y0 - 1);
  const ry1 = Math.min(h - 1, y1 + 1);
  const face = [];
  const ink = [];
  for (let y = ry0; y <= ry1; y++) {
    const bg = [[], [], []];
    const fg = [];
    for (let x = CAP.face0; x <= CAP.face1; x++) {
      const i = at(x, y);
      if (word[y * w + x]) fg.push([p[i], p[i + 1], p[i + 2]]);
      else if (!near(x, y)) for (let k = 0; k < 3; k++) bg[k].push(p[i + k]);
    }
    face[y] = bg[0].length ? bg.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) : null;
    if (fg.length) {
      fg.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]));
      const top = fg.slice(0, Math.max(1, fg.length >> 1));
      ink[y] = [0, 1, 2].map((k) => top.reduce((s, c) => s + c[k], 0) / top.length);
    }
  }
  const fill = (rows) => {
    let last = null;
    for (let y = ry0; y <= ry1; y++) if (rows[y]) last = rows[y]; else rows[y] = last;
    last = null;
    for (let y = ry1; y >= ry0; y--) if (rows[y]) last = rows[y]; else rows[y] = last;
  };
  fill(face);
  fill(ink);
  if (!face[ry0] || !ink[ry0]) return;
  // the new word, stretched to the old one's box, with a pixel of room around it for the shade
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const mw = bw + 4;
  const mh = ry1 - ry0 + 1;
  const m = makeCanvas(mw, mh);
  const mg = m.getContext('2d', { willReadFrequently: true });
  mg.font = `700 100px ${SERIF}`;
  mg.textAlign = 'left';
  mg.textBaseline = 'alphabetic';
  const t = mg.measureText(text);
  const L = t.actualBoundingBoxLeft || 0;
  const tw = L + (t.actualBoundingBoxRight || t.width);
  const A = t.actualBoundingBoxAscent || 72;
  const th = A + (t.actualBoundingBoxDescent || 0);
  const kx = bw / tw;
  const ky = bh / th;
  mg.setTransform(kx, 0, 0, ky, 2 + L * kx, y0 - ry0 + A * ky);
  mg.fillStyle = '#fff';
  mg.fillText(text, 0, 0);
  const ma = mg.getImageData(0, 0, mw, mh).data;
  const alpha = (x, y) => (x < 0 || y < 0 || x >= mw || y >= mh ? 0 : ma[(y * mw + x) * 4 + 3] / 255);
  for (let y = ry0; y <= ry1; y++) {
    for (let mx = 0; mx < mw; mx++) {
      const x = x0 - 2 + mx;
      if (x < 0 || x >= w) continue;
      const my = y - ry0;
      const a = alpha(mx, my);
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s = Math.max(s, alpha(mx + dx, my + dy));
      const dark = 1 - CAP.shade * s;
      const i = at(x, y);
      for (let k = 0; k < 3; k++) p[i + k] = Math.round(face[y][k] * dark * (1 - a) + ink[y][k] * a);
    }
  }
  g.putImageData(d, cx, cy);
}

// ---------------------------------------------------------------- the exploration menu

const lumAt = (p, i) => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];

/** A test for a letter's pixel: well darker than the lightest within `reach` of it on its row. */
function darker(k, reach) {
  return (p, x, y, w) => {
    let top = 0;
    for (let xx = Math.max(0, x - reach); xx <= Math.min(w - 1, x + reach); xx++) top = Math.max(top, lumAt(p, (y * w + xx) * 4));
    return lumAt(p, (y * w + x) * 4) < k * top;
  };
}

/**
 * The pixels of the box `d` (ImageData) that `isInk` marks, and the pixels round each, are filled in along
 * rows, or along columns with `down`: each run of them from the plain pixels at its two ends, or from the
 * one it has where it meets the box's edge. A run with no plain pixel on its line (the top row of letters
 * set close together) is filled the other way. Returns the marks.
 */
function lift(d, isInk, down) {
  const { width: w, height: h, data: p } = d;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (isInk(p, x, y, w)) ink[y * w + x] = 1;
  const fill = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ink[y * w + x]) continue;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) fill[yy * w + xx] = 1;
      }
    }
  }
  fillRuns(p, fill, w, h, down);
  fillRuns(p, fill, w, h, !down);
  return ink;
}

/** lift's filling along rows, or along columns with `down`; a pixel filled in is plain from then on. */
function fillRuns(p, fill, w, h, down) {
  const lines = down ? w : h;
  const len = down ? h : w;
  const at = down ? (l, i) => i * w + l : (l, i) => l * w + i;
  for (let l = 0; l < lines; l++) {
    for (let i = 0; i < len;) {
      if (!fill[at(l, i)]) { i++; continue; }
      let j = i;
      while (j < len && fill[at(l, j)]) j++;
      const a = i > 0 ? at(l, i - 1) * 4 : -1;
      const b = j < len ? at(l, j) * 4 : -1;
      const from = a < 0 ? b : a;   // a run filling the whole line waits for the other way
      const to = b < 0 ? a : b;
      for (let n = i; from >= 0 && n < j; n++) {
        const t = (n - i + 1) / (j - i + 1);
        const o = at(l, n);
        for (let k = 0; k < 3; k++) p[o * 4 + k] = Math.round(p[from + k] * (1 - t) + p[to + k] * t);
        fill[o] = 0;
      }
      i = j;
    }
  }
}

/** Each button's English word, in all three of its looks, becomes `verbs[row]`. */
function relabelCommands(c, verbs) {
  if (!verbs) return;
  const g = c.getContext('2d', { willReadFrequently: true });
  const W = CMND_WORD;
  const bw = W.x1 - W.x0;
  const bh = W.y1 - W.y0;
  for (let row = 0; row < CMND_CELL.rows; row++) {
    if (!verbs[row]) continue;
    // one mask for the three looks, so the word does not move by a pixel when the button lights up
    const mask = textMask(verbs[row], W.font, bw, bh, W.cx - W.x0, W.base - W.y0, W.maxW, true);
    for (let look = 0; look < CMND_CELL.looks; look++) {
      const x0 = look * CMND_CELL.w + W.x0;
      const y0 = row * CMND_CELL.h + W.y0 + (look === CMND_CELL.pressed ? CMND_CELL.pressedDy : 0);
      const d = g.getImageData(x0, y0, bw, bh);
      const p = d.data;
      const was = p.slice();
      const ink = lift(d, darker(0.88, 12), true);
      let ratio = 1;
      for (let i = 0; i < bw * bh; i++) {
        const plain = lumAt(p, i * 4);
        if (ink[i] && plain > 40) ratio = Math.min(ratio, lumAt(was, i * 4) / plain);
      }
      ratio = Math.max(0.12, Math.min(0.8, ratio));
      for (let i = 0; i < bw * bh; i++) {
        const k = 1 - mask[i] ** W.thin * (1 - ratio);
        for (let j = 0; j < 3; j++) p[i * 4 + j] = Math.round(p[i * 4 + j] * k);
      }
      g.putImageData(d, x0, y0);
    }
  }
}

/** The SYSTEM panel's labels, on each of its three looks, become `words[key]`. */
function relabelSystem(c, words) {
  if (!words) return;
  const g = c.getContext('2d', { willReadFrequently: true });
  for (const L of SYSTEM_LABELS) {
    const text = words[L.key];
    if (!text) continue;
    const w = L.x1 - L.x0;
    const h = L.y1 - L.y0;
    const mask = textMask(text, `400 ${L.px}px ${SANS}`, w, h, L.cx - L.x0, L.base - L.y0, L.maxW, true);
    for (let n = 0; n < SYSTEM_PANEL.n; n++) {
      const x0 = SYSTEM_PANEL.x + L.x0;
      const y0 = n * SYSTEM_PANEL.h + L.y0;
      const d = g.getImageData(x0, y0, w, h);
      const p = d.data;
      lift(d, darker(0.88, 10), false);
      for (let i = 0; i < w * h; i++) {
        const a = mask[i] ** LABEL_THIN;
        for (let j = 0; j < 3; j++) p[i * 4 + j] = Math.round(p[i * 4 + j] * (1 - a) + L.ink[j] * a);
      }
      g.putImageData(d, x0, y0);
    }
  }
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
