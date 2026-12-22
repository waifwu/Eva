/**
 * The title logo in English and Russian: the port's addition, not the original's. Spanish shows the English
 * one, since the Spanish translation keeps the game's English name.
 *
 * The logo is two pictures. BG02tl01 (889 x 256) holds a small NEON GENESIS EVANGELION, 新世紀エヴァンゲリオン
 * under it and 鋼鉄のガールフレンド (with the reading of 鋼鉄 over it) in large letters; BG02tl02 (278 x 95) holds
 * 特別編 with its reading. The title screen turns and zooms each on its own, and the start page lays them out
 * as pictures of these sizes, so the lettered logo is drawn on pictures of the same sizes, its lines where
 * the Japanese ones are.
 *
 * The letters are drawn as the pictures draw theirs: a heavy serif, set narrow; the title in white with a grey
 * edge three pixels deep down and to the right and a thin black line round it all, 特別編's words in white
 * with a gold glow. The readings over the kanji have nothing to read in a translation and are left out. In
 * Russian the small English line over the series name stays the original's own; in English the series name
 * is that line, so it takes its place and the line is not repeated.
 */

const SERIF = '"Times New Roman", Times, "PT Serif", "Noto Serif", "Liberation Serif", "DejaVu Serif", serif';

const WORDS = {
  en: { gloss: null, series: 'NEON GENESIS EVANGELION', title: 'GIRLFRIEND OF STEEL', edition: ['SPECIAL', 'EDITION'] },
  ru: { gloss: 'keep', series: 'ЕВАНГЕЛИОН НОВОГО ПОКОЛЕНИЯ', title: 'СТАЛЬНАЯ ПОДРУЖКА', edition: ['ОСОБОЕ', 'ИЗДАНИЕ'] },
};

// BG02tl01: the rows and columns the lines' letters take in the picture (their grey edge and black line
// included). The small English line is rows 17..30; the series name rows 35..74 between x 141 and 780; the
// title rows 103..236 between x 37 and 863, with the reading of 鋼鉄 over it in rows 87..100.
const MAIN = {
  gloss: { y0: 0, y1: 32 },
  series: { en: { x0: 120, x1: 800, y0: 22, y1: 74 }, ru: { x0: 120, x1: 800, y0: 36, y1: 74 }, edge: 2 },
  title: { x0: 37, x1: 863, y0: 96, y1: 233, edge: 3 },
};
// BG02tl02: 特別編 is rows 23..77 between x 18 and 251, its reading rows 8..19, its glow rows 3..86. The two
// words take the rows of 特別編 and a little more above it, not those of the reading: on the title screen the
// reading lies over the foot of the title, the kanji do not.
const EDITION = { x0: 22, x1: 256, y0: 16, y1: 83, gap: 6 };

// Letters narrower than this share of their own width are set smaller instead.
const MIN_SQUEEZE = 0.5;

export const TITLE_NAMES = new Set(['bg02tl01', 'bg02tl02']);
// the languages that show another's logo
const LOGO_OF = { es: 'en', pt: 'en' };

/** The logo picture `name` lettered in `lang` on a canvas of the picture's size; null when there is none. */
export function letterLogo(name, img, shown) {
  const lang = LOGO_OF[shown] || shown;
  const words = WORDS[lang];
  if (!words) return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  if (name === 'bg02tl01') {
    // the picture's own layout, scaled to the size it comes in (every picture set has it at 889 x 256)
    const k = img.width / 889;
    const ky = img.height / 256;
    if (words.gloss === 'keep') {
      const y1 = Math.round(MAIN.gloss.y1 * ky);
      g.drawImage(img, 0, 0, img.width, y1, 0, 0, img.width, y1);
    }
    const s = MAIN.series[lang];
    steel(g, words.series, box(s, k, ky), MAIN.series.edge * k);
    steel(g, words.title, box(MAIN.title, k, ky), MAIN.title.edge * k);
    return c;
  }
  if (name === 'bg02tl02') {
    const k = img.width / 278;
    const ky = img.height / 95;
    const b = box(EDITION, k, ky);
    const gap = EDITION.gap * ky;
    const rowH = (b.y1 - b.y0 - gap) / 2;
    // the two words at one size, their capitals as high as a row (a letter's tail goes into the gap)
    const glow = rowH * 0.22;
    const fits = words.edition.map((w) => fit(g, w, b.x1 - b.x0 - 2 * glow, rowH, { caps: true }));
    const one = { px: Math.min(...fits.map((f) => f.px)), sx: Math.min(...fits.map((f) => f.sx)) };
    gold(g, words.edition[0], { ...b, y1: b.y0 + rowH }, glow, one);
    gold(g, words.edition[1], { ...b, y0: b.y1 - rowH }, glow, one);
    return c;
  }
  return null;
}

const box = (b, k, ky) => ({ x0: b.x0 * k, x1: b.x1 * k, y0: b.y0 * ky, y1: b.y1 * ky });

/**
 * The size and narrowing that set `text` in a room `w` x `h` (its letters' own height and width, edge left
 * out): as high as the room, narrowed to its width, and smaller when it would have to be narrowed more than
 * MIN_SQUEEZE. With `caps` the capitals fill the height and a letter's tail hangs below it. `set` (a size and
 * a narrowing) is taken as it is.
 */
function fit(g, text, w, h, { caps = false, set = null } = {}) {
  g.font = `700 100px ${SERIF}`;
  const m = g.measureText(text);
  const asc = m.actualBoundingBoxAscent / 100;
  const inkH = caps ? asc : (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;
  let px = set ? set.px : h / inkH;
  let sx = set ? set.sx : Math.min(1, w / (m.width * px / 100));
  if (!set && sx < MIN_SQUEEZE) {
    px *= sx / MIN_SQUEEZE;
    sx = MIN_SQUEEZE;
  }
  return { px, sx, inkH: inkH * px, asc: asc * px };
}

/** White letters with a grey edge `edge` px deep down and to the right and a thin black line round them. */
function steel(g, text, b, edge) {
  const d = Math.max(1, Math.round(edge));
  const line = Math.max(1, edge * 0.6);
  const f = fit(g, text, b.x1 - b.x0 - d - 2 * line, b.y1 - b.y0 - d - 2 * line);
  // the letters' ink stands on the bottom of the room, less the edge, and is centred across it
  const cx = (b.x0 + b.x1 - d) / 2;
  const base = b.y1 - d - line - (f.inkH - f.asc);
  const at = (dx, dy, paint) => {
    g.save();
    g.translate(cx + dx, base + dy);
    g.scale(f.sx, 1);
    g.font = `700 ${f.px}px ${SERIF}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    paint();
    g.restore();
  };
  // the black line round the face and its edge
  for (let i = 0; i <= d; i++) {
    at(i, i, () => {
      g.lineJoin = 'round';
      g.lineWidth = (line * 2) / f.sx;
      g.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      g.strokeText(text, 0, 0);
    });
  }
  // the edge, darker the deeper, then the face
  for (let i = d; i >= 1; i--) {
    const shade = i === 1 ? 150 : 92;
    at(i, i, () => { g.fillStyle = `rgb(${shade}, ${shade}, ${shade})`; g.fillText(text, 0, 0); });
  }
  at(0, 0, () => {
    const grad = g.createLinearGradient(0, -f.asc, 0, f.inkH - f.asc);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#e6e6e6');
    g.fillStyle = grad;
    g.fillText(text, 0, 0);
  });
}

/** White letters with a gold glow `glow` px wide round them, as 特別編's, at the size `set`. */
function gold(g, text, b, glow, set) {
  const f = fit(g, text, 0, b.y1 - b.y0, { caps: true, set });
  const cx = (b.x0 + b.x1) / 2;
  const base = b.y1 - (f.inkH - f.asc);
  const at = (paint) => {
    g.save();
    g.translate(cx, base);
    g.scale(f.sx, 1);
    g.font = `700 ${f.px}px ${SERIF}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    paint();
    g.restore();
  };
  at(() => {
    g.shadowColor = 'rgba(214, 160, 32, 0.95)';
    g.shadowBlur = glow;
    g.fillStyle = 'rgba(255, 236, 170, 1)';
    for (let i = 0; i < 3; i++) g.fillText(text, 0, 0);
  });
  at(() => {
    const grad = g.createLinearGradient(0, -f.asc, 0, f.inkH - f.asc);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#fff4d6');
    g.fillStyle = grad;
    g.fillText(text, 0, 0);
  });
}
