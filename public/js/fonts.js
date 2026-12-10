/**
 * The Font setting of the Pause Panel's Settings page.
 *
 * `original` keeps the game's own lettering: the line pictures of the 2006 edition and of the Russian
 * and Spanish patches, and the gothic face the original asks Windows for. The others letter the story's text (the line, the
 * Japanese line under it, the choice windows and the log) in a face of the computer's, the English, Russian
 * and Spanish lines from their text as read from those pictures (data/lines.json). The panels and the title menus keep
 * the game's look whatever is picked.
 *
 * Each list names faces for Latin and Cyrillic first and Japanese ones after them, so that every script finds
 * a face that has it (a Japanese face draws Cyrillic as wide as a kanji), and ends with the generic family.
 */
export const FONT_KEYS = ['original', 'sans', 'serif', 'rounded'];

const FAMILIES = {
  sans: '"Helvetica Neue", Helvetica, Arial, "Segoe UI", "Noto Sans", "DejaVu Sans", '
    + '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, "Noto Sans CJK JP", sans-serif',
  serif: 'Georgia, "Times New Roman", Times, "Noto Serif", "DejaVu Serif", '
    + '"Hiragino Mincho ProN", "Yu Mincho", "MS PMincho", "Noto Serif CJK JP", serif',
  // Arial Rounded comes with macOS and Office; it has no Cyrillic, which then comes from the plain sans faces
  rounded: '"Arial Rounded MT Bold", "Varela Round", Nunito, "Helvetica Neue", Arial, "Segoe UI", "DejaVu Sans", '
    + '"Hiragino Maru Gothic ProN", "Hiragino Sans", "Yu Gothic", Meiryo, sans-serif',
};

/** The faces of a font choice, for a canvas or CSS `font`; null for the original's own lettering. */
export function fontFamily(key) {
  return FAMILIES[key] || null;
}

/** Kana and kanji: a text with them is Japanese. */
export const JAPANESE = /[\u3040-\u309f\u30a0-\u30fa\u3400-\u9fff]/;

/**
 * The weight to letter `text` at. Arial Rounded comes in bold only, so a rounded text that is not Japanese is
 * set bold: its Cyrillic, from the plain sans faces, is then as heavy as its Latin letters and stops.
 */
export function fontWeight(key, text) {
  return key === 'rounded' && !JAPANESE.test(String(text || '')) ? 700 : 400;
}
