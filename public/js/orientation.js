/**
 * A phone's game: the whole screen, and landscape. The game's window is landscape, 1024 x 666, and a phone is
 * held upright. On a touch screen, Start asks for the whole screen and for landscape (holdLandscape, called in
 * Start's click: a browser allows both only in one), which Android's browsers grant; a phone that drops out of
 * the whole screen (another app opened, the back gesture) is taken back into it at the next touch, unless the
 * player turned Full Screen off. Where the screen stays upright all the same (an iPhone allows neither, and a
 * phone out of the whole screen lets go of landscape), the game is drawn turned a quarter right in it
 * (styles.css, html.landscape-only), so that it is landscape whichever way the phone is held. The stage then
 * makes its arithmetic of points and places in the turned game's terms (layoutPoint, layoutRect).
 */

const root = document.documentElement;
const upright = matchMedia('(orientation: portrait)');
let wholeScreen = false; // a phone's game: the whole screen, until the player turns Full Screen off

/** The part of the page that is turned (styles.css). */
const turnedPart = () => document.querySelector('.stage-wrapper');

/** What takes the whole screen: the game's frame, as the Full Screen setting has it (main.js). */
const wholePart = () => document.querySelector('.viewport-frame');

/** True once Start was pressed on a touch screen. */
const phone = () => root.classList.contains('landscape-only');

/** True while the game is drawn turned. */
export const turned = () => phone() && upright.matches;

function lockLandscape() {
  try {
    const asked = screen.orientation?.lock?.('landscape');
    if (asked) asked.catch(() => {}); // refused: the game is turned instead
  } catch {
    // the same
  }
}

function fillScreen() {
  const part = wholePart();
  if (document.fullscreenElement || !part?.requestFullscreen) {
    lockLandscape();
    return;
  }
  part.requestFullscreen({ navigationUI: 'hide' }).then(lockLandscape, () => {});
}

/** Start was pressed (call it in the click): on a touch screen, the whole screen and landscape from now on. */
export function holdLandscape() {
  if (!matchMedia('(pointer: coarse)').matches) return;
  root.classList.add('landscape-only');
  wholeScreen = true;
  fillScreen();
}

/** The player's Full Screen setting: off lets a phone's game out of the whole screen, on takes it back. */
export function keepWholeScreen(on) {
  if (phone()) wholeScreen = on;
}

// The next touch takes a phone's game back into the whole screen: a touch's end is the first moment a
// browser allows it again. (The setting's own tap comes after it, as the mouse events a tap makes.)
window.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch' && wholeScreen && !document.fullscreenElement) fillScreen();
});

// in the whole screen again (the Full Screen setting, a touch): landscape again
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement && phone()) lockLandscape();
});

/*
 * Turned, a point of the game's layout (u across the turned part, v down it) is on the screen at
 * (R.right - v, R.top + u), R being where the turned part is on the screen.
 */

/** Where a point of the screen (an event's clientX, clientY) is in the game's own layout. */
export function layoutPoint(x, y) {
  if (!turned()) return { x, y };
  const R = turnedPart().getBoundingClientRect();
  return { x: y - R.top, y: R.right - x };
}

/** Where an element is in the game's own layout: its getBoundingClientRect, as if nothing were turned. */
export function layoutRect(el) {
  const r = el.getBoundingClientRect();
  if (!turned()) return r;
  const R = turnedPart().getBoundingClientRect();
  return { left: r.top - R.top, top: R.right - r.right, width: r.height, height: r.width };
}
