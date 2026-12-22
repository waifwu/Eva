/**
 * The English and Brazilian Portuguese lines' pictures. Their text is data/lines.json (`en`, `pt`), and they
 * are lettered here as the game's own English pictures were, in the letters cut from those
 * (data/en/letters.json), so that a line is changed by changing its text. Portuguese accents are in that map.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LETTERS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'en', 'letters.json');

// The game's pictures: a row is 44 px high, two are 65, the second 26 px under the first, which stands 6 higher
// than one alone. The game places the faces by these heights.
const ROW_H = 44;
const TWO_ROWS_H = 65;
const ROW_TOPS = { 1: [0], 2: [-6, 20] };
const LEFT = 5;   // empty pixels beside the text
const RIGHT = 6;
// The stage squeezes a picture wider than 756 px to fit (subtitleGeometry, stage-core.js). Up to this width that
// is hardly seen; a longer line is broken into two rows.
const ONE_ROW_W = 800;

function readLetters() {
  const json = JSON.parse(fs.readFileSync(LETTERS_PATH, 'utf-8'));
  for (const l of Object.values(json.letters)) l.ink = Buffer.from(l.ink, 'base64');
  return json;
}

let letters = null;

/** Where each letter of a row stands, and how wide the row is. */
function layRow(text) {
  letters ??= readLetters();
  const placed = [];
  let pen = 0;
  let before = '';
  for (const ch of text) {
    if (ch === ' ') {
      pen += letters.space;
    } else {
      const l = letters.letters[ch];
      if (!l) throw new Error(`data/en/letters.json has no "${ch}", in the line "${text}"`);
      pen += letters.pairs[before + ch] || 0;
      placed.push({ l, x: pen + l.x });
      pen += l.next;
    }
    before = ch;
  }
  return { placed, width: pen };
}

/** One row, or the two whose widths are nearest each other, after a stop or a comma where that is near enough. */
function breakRows(text) {
  const whole = layRow(text);
  if (whole.width + LEFT + RIGHT <= ONE_ROW_W) return [whole];
  let best = null;
  for (let at = text.indexOf(' '); at > 0; at = text.indexOf(' ', at + 1)) {
    const rows = [layRow(text.slice(0, at)), layRow(text.slice(at + 1))];
    const width = Math.max(rows[0].width, rows[1].width);
    const wide = width * (/[.,!?♪]/.test(text[at - 1]) && width + LEFT + RIGHT <= ONE_ROW_W ? 1 : 1.3);
    if (!best || wide < best.wide) best = { rows, wide };
  }
  return best ? best.rows : [whole];
}

/** The picture of `text`: white letters on nothing, as { width, height, rgba }. */
export function drawEnglishLine(text) {
  const rows = breakRows(String(text).trim());
  const inner = Math.max(...rows.map((r) => r.width));
  const width = Math.ceil(inner) + LEFT + RIGHT;
  const height = rows.length > 1 ? TWO_ROWS_H : ROW_H;
  const rgba = Buffer.alloc(width * height * 4);
  rows.forEach((row, n) => {
    const left = LEFT + (inner - row.width) / 2;
    const top = ROW_TOPS[rows.length][n];
    for (const { l, x } of row.placed) {
      const x0 = Math.round(left + x);
      for (let i = 0; i < l.ink.length; i++) {
        if (!l.ink[i]) continue;
        const px = x0 + (i % l.w);
        const py = top + l.y + Math.floor(i / l.w);
        if (px < 0 || px >= width || py < 0 || py >= height) continue;
        const at = (py * width + px) * 4;
        rgba[at] = rgba[at + 1] = rgba[at + 2] = 255;
        rgba[at + 3] = Math.max(rgba[at + 3], l.ink[i]);
      }
    }
  });
  return { width, height, rgba };
}
