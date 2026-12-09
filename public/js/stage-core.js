/**
 * Frame-stepped model of the 2006 engine's picture layers (mana01.exe).
 *
 * Everything here counts rendered frames, as the original does: its render loop draws one frame per tick
 * of a 14 ms multimedia timer and every fade, pan, shake and sprite step is "N frames". This file holds
 * state and stepping only (no DOM, no canvas), so the same code runs in the browser and in the headless
 * script walker. Pictures come from an injected loader and are opaque here apart from their size.
 *
 * Addresses in comments are virtual addresses in the original executable.
 */

import { LayerFx, Bg03, MakerLogo, LOGO_NAMES } from './title-layers.js';

export const FRAME_MS = 14;      // nominal frame length (sub_00456540 returns 14)
export const VIEW_W = 1024;      // virtual width
export const PIC_H = 554;        // picture area height (sub_004329f0)
export const WIN_H = 666;        // window height from the game's ini (1024 x 666)
export const BAND_H = WIN_H - PIC_H; // band below the picture (sub_004329a0: origin y = 112)

const K740 = 1.3837838;          // 1024 / 740  (.rdata 0x4d02e8)
const K1894 = 0.5406547;         // 1024 / 1894 (.rdata 0x4d02ec)

/** Script units (740 x 400) to pixels, rounded half away from zero (sub_00432dd0). */
export function conv740(n) {
  const v = Number(n) || 0;
  return Math.trunc(v * K740 + (v >= 0 ? 0.5 : -0.5));
}

/** 1894-wide units to pixels (sub_00432e00). */
export function conv1894(n) {
  const v = Number(n) || 0;
  return Math.trunc(v * 0.54065 + (v >= 0 ? 0.5 : -0.5));
}

/**
 * The sets pictures, films and faces are read from: always the largest, as the settings screen's last
 * choices (EVENT_TEXTURE_SIZE=3, FACE_TEXTURE_SIZE=3) give them. Pictures the 1894-wide set lacks come from
 * the 1024-wide one and then the 740-wide one, films the 1894-wide set lacks from the 1024-wide one, as the
 * original looks for them. The faces are 455 x 512, which the server always gives.
 */
export const PICTURE_SET = 2;

/** Scale of a full picture by the picture set it was found in (sub_00432d10). */
export function archiveScale(arc) {
  if (arc === 'eve1024') return 1;
  if (arc === 'eve2048') return K1894;
  return K740; // the 740-wide set, and bg02 / stafroll / frame pictures
}

/** Scale of a film by the set it was found in: the 740-wide event set is enlarged like its pictures. */
function filmScale(arc) {
  if (arc === 'event') return K740;
  if (arc === 'film2048') return K1894;
  return 1;
}

const EVENT_BIG = new Set(['c024a1', 'c024a2', 'c027', 'c057', 'c058', 'c147', 'c206', 'c028']);

/** Scale of a `%event` inset picture, chosen by name (0x40e600-0x40e72a). */
export function eventScale(name, arc) {
  const key = String(name || '').toLowerCase();
  if (key.startsWith('c221x')) return K740;
  if (arc !== 'eve1024') return K740;
  return EVENT_BIG.has(key) ? 1.107 : 1;
}

// What a load that has been overtaken by another stops with (importState).
const STALE = Symbol('overtaken');

/** One textured quad with the engine's per-frame fade state (+0x150 mode, +0x154 alpha, +0x158 step). */
export class Quad {
  constructor() {
    this.pic = null;
    this.mode = 0;    // 0 shown, 1 fading in, 2 fading out, 3 hidden
    this.alpha = 255;
    this.step = 0;
  }

  /** Opaque and static (0x43e0c0). */
  reset() { this.mode = 0; this.alpha = 255; this.step = 0; }
  release() { this.pic = null; }
  fadeIn(step) { this.mode = 1; this.step = step; this.alpha = 0; }    // 0x43dfd0 / 0x43e010
  fadeOut(step) { this.mode = 2; this.step = step; this.alpha = 255; } // 0x43dff0 / 0x43e030 / 0x43dfa0

  /** Once per rendered frame, before the quad is drawn (sub_0043e0f0). */
  tick() {
    if (this.mode === 1) {
      this.alpha += this.step;
      if (this.alpha >= 255) { this.alpha = 255; this.mode = 0; }
    } else if (this.mode === 2) {
      this.alpha -= this.step;
      if (this.alpha <= 0) { this.alpha = 0; this.mode = 3; }
    }
  }

  get drawn() { return !!this.pic && this.mode !== 3; }

  save() { return { name: this.pic ? this.pic.key : null, mode: this.mode, alpha: this.alpha, step: this.step }; }
}

const FADE_STEP = 5;        // 51 frames
const FADE_STEP_QUICK = 60; // 5 frames

/** A full-picture layer: the background and each of the ten bg02 layers (same class in the original). */
export class PicLayer {
  constructor() {
    this.cur = new Quad();
    this.old = new Quad(); // the picture being cross-faded away, drawn over `cur`
  }

  /**
   * bg.open / bg.load / %s: hard cut (sub_0040acd0). Only the current quad is touched: a picture that is
   * still cross-fading away goes on fading over the new one.
   */
  open(pic) {
    this.cur.reset();
    this.cur.pic = pic;
  }

  /** bg.overlap*: the new picture goes underneath, the old one fades out over it (sub_0040ade0). */
  overlap(pic, step) {
    if (this.cur.drawn) {
      this.old.pic = this.cur.pic;
      this.old.fadeOut(step);
    } else {
      this.old.release();
    }
    this.cur.reset();
    this.cur.pic = pic;
  }

  /** bg.fadein: load, then fade in over 51 frames (sub_0040af90). */
  fadeIn(pic) {
    this.cur.pic = pic;
    this.cur.fadeIn(FADE_STEP);
  }

  /** bg.fadeout: the layer fades away over 51 frames (sub_0040b000). */
  fadeOut() { this.cur.fadeOut(FADE_STEP); }

  /** bg.close / %s.clear: textures released at once; the fade state is left as it is (sub_0040ab80). */
  close() {
    this.cur.release();
    this.old.release();
  }

  /**
   * bg.black / bg.white: a solid picture replaces the current one at once (sub_0040ac40, sub_0042cc50).
   * Creating it on a quad that holds nothing (closed, or never used) runs the quad's initialiser first
   * (sub_0043f470 -> sub_0043f0d0 -> sub_0043efa0: shown, alpha 255). A quad that still holds a picture keeps
   * its fade state, so a layer that has faded out without being closed stays hidden.
   */
  solid(pic) {
    if (!this.cur.pic) this.cur.reset();
    this.cur.pic = pic;
  }

  tick() {
    this.cur.tick();
    this.old.tick();
    if (this.old.mode === 3) { this.old.release(); this.old.reset(); }
  }

  get visible() { return this.cur.drawn || this.old.drawn; }

  /** True when the layer hides everything under it. */
  get opaque() {
    const q = this.cur;
    return q.drawn && q.mode === 0 && q.alpha >= 255 && q.pic.w * q.pic.scale >= VIEW_W && q.pic.h * q.pic.scale >= PIC_H;
  }

  save() { return { cur: this.cur.save(), old: this.old.save() }; }
}

function solidPic(color) {
  return { key: `solid:${color}`, solid: color, w: VIEW_W, h: PIC_H, scale: 1, arc: 'solid' };
}

// The original's own tables, read from the running program's data (they follow one another there).
// 0x4f0f60: 10000 x sine of 0..90 degrees, cut down to whole numbers, 9999 at 90, then one 0 (the eased pan).
const SINE_TABLE = [
  0, 174, 348, 523, 697, 871, 1045, 1218, 1391, 1564, 1736, 1908, 2079, 2249, 2419, 2588,
  2756, 2923, 3090, 3255, 3420, 3583, 3746, 3907, 4067, 4226, 4383, 4539, 4694, 4848, 4999, 5150,
  5299, 5446, 5591, 5735, 5877, 6018, 6156, 6293, 6427, 6560, 6691, 6819, 6946, 7071, 7193, 7313,
  7431, 7547, 7660, 7771, 7880, 7986, 8090, 8191, 8290, 8386, 8480, 8571, 8660, 8746, 8829, 8910,
  8987, 9063, 9135, 9205, 9271, 9335, 9396, 9455, 9510, 9563, 9612, 9659, 9702, 9743, 9781, 9816,
  9848, 9876, 9902, 9925, 9945, 9961, 9975, 9986, 9993, 9998, 9999, 0,
];
// 0x4f10d0: 10000 x tangent of 0..45 degrees, 9999 at 45 (how a shake dies away).
const TANGENT_TABLE = [
  0, 174, 349, 524, 699, 874, 1051, 1227, 1405, 1583, 1763, 1943, 2125, 2308, 2493, 2679,
  2867, 3057, 3249, 3443, 3639, 3838, 4040, 4244, 4452, 4663, 4877, 5095, 5317, 5543, 5773, 6008,
  6248, 6494, 6745, 7002, 7265, 7535, 7812, 8097, 8390, 8692, 9004, 9325, 9656, 9999,
];
// 0x4f1188: the weights of the 28-step eased sprite move.
const SPRITE_EASE = [
  1, 2, 4, 6, 8, 10, 12, 13, 13, 14, 14, 15, 15, 15, 15, 15, 15, 14, 14, 13, 13, 12, 10, 8, 6, 4, 2, 1,
];
// A pan whose step does not divide 90 reads past the sine table, into the next one, as the original does.
const PAN_TABLE = SINE_TABLE.concat(TANGENT_TABLE);
// How far up, in units of 0.65 px, a trembling film stands on each tick (orbit of sub_00405630, 6 ticks round).
const FILM_BURE = [2, 1, 0, -1, -1, 0];

// Height of the line bitmaps of the 2006 edition (textbmp). A save from before this height was stored, and
// a chapter opened from the port's chapter list, start as a game does that has already shown lines.
export const LINE_BITMAP_H = 44;

// The four face sizes of the System Settings screen: large, medium, small, very small (sub_00432d90's table).
const FACE_SCALES = [1.6, 1.4, 1.0, 0.7];

export class StageCore {
  /**
   * @param {object} opts
   * @param {(kind: string, name: string, extra?: object) => Promise<object|null>} opts.loader
   *   kind 'img' -> { key, w, h, arc, img }, 'face' -> same, 'film' -> { key, w, h, xo, yo, arc, numFrames, frames }
   */
  constructor({ loader }) {
    this.loader = loader;
    this.frame = 0;
    this.paused = false;
    this.pollLoopCut = () => false; // set by the script VM (sub_00456b30)
    this.onNote = null;             // diagnostics hook for the headless walker
    this._waiters = { sel: null, sprite: null, film: null };

    // These survive from scene to scene in the original (nothing resets them between scripts).
    this.faceFormation = 1;         // set to 1 at render init (0x40f7c1)
    this.coverHidden = false;       // cover.opening hides the band cover
    this.filmTimer = 12;            // film manager default (0x424ce8)
    this.subtitleSeenH = 0;         // height of the last subtitle bitmap that was loaded (sprite size, +0x180)

    // The one picture setting of the System Settings screen the port keeps: how big the faces are, as
    // installed at their own size. The picture set is PICTURE_SET; the faces are always 455 x 512.
    this.quality = { faceScale: 2 };
    this.clearColor = [0, 0, 0];    // dd.bg.color: what a frame is cleared to (sub_0040c0e0)
    this.bg03 = new Bg03(() => new Quad());
    this.logo = new MakerLogo(() => new Quad());
    this.albumSeen = () => false;   // set by the page: whether the album has a picture (sub_00406250)

    this._initLayers();
  }

  _initLayers() {
    // A command that was waiting for its picture when the layers were made anew (a load, a jump to another
    // scene, the return to the title) finds another number here when the picture comes, and does nothing.
    this._gen = (this._gen || 0) + 1;
    this.bg = new PicLayer();
    this.bg02 = Array.from({ length: 10 }, () => new PicLayer());
    this.fx = Array.from({ length: 10 }, () => new LayerFx('bg02'));
    this.bg02Cur = 0;
    this.event = { visible: false, quad: new Quad(), frame: new Quad(), name: null, scale: 1 };
    this.faces = [null, null, null, null];
    this.subtitle = null;
    this._initSel();
    this._initSprite();
    this._initFilm();
  }

  note(kind, detail) { if (this.onNote) this.onNote(kind, detail); }

  // ---------------------------------------------------------------- waits

  _wait(key) {
    this._release(key);
    return new Promise((resolve) => { this._waiters[key] = resolve; });
  }

  _release(key) {
    const r = this._waiters[key];
    if (r) { this._waiters[key] = null; r(); }
  }

  /** Lets every blocked script command go on; the animations themselves keep running. */
  releaseWaits() {
    this._release('sel');
    this._release('sprite');
    this._release('film');
  }

  hasPendingWait() { return !!(this._waiters.sel || this._waiters.sprite || this._waiters.film); }

  // ---------------------------------------------------------------- scene set-up

  /**
   * State a scene starts from when the port jumps straight into it (new game, chapter select). It is what
   * the original's title script (starmenu.txt) leaves behind when it loads the first scene:
   * `%faceFormation 2`, its picture layers closed, `bg02.current 4`, `cover.adventure`.
   */
  resetScene() {
    this.releaseWaits();
    this._initLayers();
    this.bg03.release();
    this.bg03.fx.reset();
    this.logo.stop();
    this.clearColor = [0, 0, 0];
    this.bg02Cur = 4;
    this.coverHidden = false;
    this.faceFormation = 2;
  }

  // ---------------------------------------------------------------- pictures

  async _pic(name, extra) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    const pic = await this.loader('img', clean, extra || {});
    if (!pic) { this.note('missing-picture', clean); return null; }
    if (pic.scale === undefined) pic.scale = archiveScale(pic.arc);
    return pic;
  }

  /** %s NAME, bg.open, bg.load: hard cut on the background layer. */
  async bgOpen(name) {
    const gen = this._gen;
    const pic = await this._pic(name);
    if (gen !== this._gen) return false;
    if (pic) this.bg.open(pic);
    return !!pic;
  }

  async bgOverlap(name, step = FADE_STEP) {
    const gen = this._gen;
    const pic = await this._pic(name);
    if (gen !== this._gen) return;
    if (pic) this.bg.overlap(pic, Math.max(1, step | 0));
  }

  async bgFadeIn(name) {
    const gen = this._gen;
    const pic = await this._pic(name);
    if (gen !== this._gen) return;
    if (pic) this.bg.fadeIn(pic);
  }

  bgFadeOut() { this.bg.fadeOut(); }
  bgClose() { this.bg.close(); }
  bgSolid(color) {
    if (this.bg.cur.pic && this.bg.cur.mode === 3) this.note('solid-on-hidden-layer', `bg ${color}`);
    this.bg.solid(solidPic(color));
  }

  bg02Select(n) { this.bg02Cur = Math.max(0, Math.min(9, Number(n) | 0)); } // 0x41fc73 (10 is clamped to the last layer here)
  get _b2() { return this.bg02[this.bg02Cur]; }
  get _fx() { return this.fx[this.bg02Cur]; }

  /**
   * bg02.open resets the layer's spin as well (sub_0040b310); bg02.load is the loader alone (sub_0040adc0).
   * The layer is the one that was current when the command was given, also when the picture arrives later.
   */
  async bg02Open(name, { keepSpin = false } = {}) {
    const gen = this._gen;
    const layer = this._b2;
    const fx = this._fx;
    const pic = await this._pic(name);
    if (gen !== this._gen) return false;
    if (pic) {
      fx.onLoad(!layer.cur.pic);
      layer.open(pic);
    }
    if (!keepSpin) fx.resetSpin();
    return !!pic;
  }

  async bg02Overlap(name, step = FADE_STEP) {
    const gen = this._gen;
    const layer = this._b2;
    const fx = this._fx;
    const pic = await this._pic(name);
    if (!pic || gen !== this._gen) return;
    fx.onLoad(!layer.cur.pic);
    layer.overlap(pic, Math.max(1, step | 0));
  }

  async bg02FadeIn(name) {
    const gen = this._gen;
    const layer = this._b2;
    const fx = this._fx;
    const pic = await this._pic(name);
    if (!pic || gen !== this._gen) return;
    fx.onLoad(!layer.cur.pic);
    layer.fadeIn(pic);
  }

  bg02FadeOut() { this._b2.fadeOut(); }

  /** bg02.close lets both pictures go and stops the spin; the layer's other numbers stay (sub_0040ab80). */
  bg02Close() {
    this._b2.close();
    this._fx.resetSpin();
  }

  bg02Solid(color) {
    if (this._b2.cur.pic && this._b2.cur.mode === 3) this.note('solid-on-hidden-layer', `bg02[${this.bg02Cur}] ${color}`);
    this._fx.onLoad(!this._b2.cur.pic);
    this._b2.solid(solidPic(color));
  }

  // ---------------------------------------------------------------- what the title screen does with the layers

  _fxOf(which) { return which === 'bg03' ? this.bg03.fx : this._fx; }

  /** SetUserMatrix a,b,c,d,e,f (three angles in degrees, then a move); null takes the matrix off again. */
  layerSetUserMatrix(which, v) {
    const fx = this._fxOf(which);
    if (v) fx.setUserMatrix(v[0], v[1], v[2], v[3], v[4], v[5]);
    else fx.resetUserMatrix();
  }

  /** bg02.SetRenzokuRotateZ: degrees per frame; null stops it. */
  layerSetSpin(deg) {
    if (deg === null) this._fx.resetSpin();
    else this._fx.setSpin(deg);
  }

  layerSetRotateZ(deg) { this._fx.setRotateZ(deg); }
  layerSetResize(which, sx, sy) { this._fxOf(which).setResize(sx, sy); }

  /** SetPictureAnimeMode: 1 grow from nothing, 2 shrink to nothing, 3 fly off and fade, 999 off (sub_0040a8c0). */
  layerSetAnime(which, mode, frames, b, c) {
    const step = this._fxOf(which).setAnime(mode, frames, b, c);
    if (step <= 0) return;
    if (which === 'bg03') {
      this.bg03.fadeOut(step);
    } else {
      const l = this._b2;
      if (l.cur.drawn) l.cur.fadeOut(step);
      if (l.old.drawn) l.old.fadeOut(step);
    }
  }

  /** bg03.open: the title's picture, from the 740-wide set with the soft-edged mask, and the copyright line. */
  async bg03Open() {
    const gen = this._gen;
    const b = this.bg03;
    const name = b.pick((n) => this.albumSeen(n));
    const [pic, copy] = await Promise.all([this._bg03Pic(name), this._pic('BG02COPY', { arc: 'bg02' })]);
    if (gen !== this._gen) return;   // the title was left meanwhile: its picture stays let go
    if (copy) copy.scale = 1;
    b.open(pic, copy);
  }

  async _bg03Pic(name) {
    const pic = await this.loader('img', name, { arc: 'event', mask: 'bg02msk1', only: true });
    if (!pic) { this.note('missing-picture', name); return null; }
    pic.scale = 1;
    return pic;
  }

  bg03Close() { this.bg03.close(); }

  /** FSystem n: the title script's housekeeping, and the maker logos (jump table 0x443058). */
  async fsystem(n) {
    if (n === 1 || n === 3) {
      // the bg02 and bg03 objects are let go; they are made anew, with nothing set, when next used
      for (const l of this.bg02) { l.close(); l.cur.reset(); l.old.reset(); }
      for (const fx of this.fx) fx.reset();
      this.bg03.release();
      this.bg03.fx.reset();
    } else if (n === 8) {
      const gen = this._gen;
      const pics = await Promise.all(LOGO_NAMES.map((name) => this._pic(name, { arc: 'bg02' })));
      if (gen !== this._gen) return;
      for (const p of pics) if (p) p.scale = 1;
      this.logo.start(pics);
    } else if (n === 9) {
      this.logo.stop();
    }
    if (this.onFsystem) await this.onFsystem(n);
  }

  setClearColor(rgb) {
    this.clearColor = [0, 1, 2].map((i) => Math.max(0, Math.min(255, Number(rgb && rgb[i]) | 0)));
  }

  setQuality(q) {
    if (!q) return;
    if (Number.isFinite(q.faceScale)) this.quality.faceScale = q.faceScale | 0;
    this._layoutFaces();
  }

  /** The state the program starts in, before its start script has run. */
  resetAll() {
    this.resetScene();
    this.bg02Cur = 0;
    this.faceFormation = 1;
    this.coverHidden = false;
  }

  /** cover.adventure shows the black cover over the band under the picture, cover.opening hides it (0x4425a0). */
  setCoverHidden(hidden) { this.coverHidden = !!hidden; }

  // ---------------------------------------------------------------- %event inset

  /** %event NAME: the inset appears with a 5-frame fade-in, its frame at once (sub_0040ea90). */
  async eventOpen(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    const gen = this._gen;
    const pic = await this.loader('img', clean, {});
    if (gen !== this._gen) return;
    const ev = this.event;
    ev.visible = true;
    if (!pic) { this.note('missing-picture', clean); return; }
    pic.scale = eventScale(clean, pic.arc);
    if (!ev.frame.pic) {
      const fr = await this.loader('img', 'frmeve1', { arc: 'frame' });
      if (gen !== this._gen) return;
      if (fr) { fr.scale = K740; ev.frame.pic = fr; }
    }
    ev.name = clean;
    ev.quad.pic = pic;
    ev.quad.fadeIn(FADE_STEP_QUICK);
    ev.frame.reset();
  }

  /** %eventclose: picture and frame fade out over 5 frames (sub_0040e560). */
  eventClose() {
    const ev = this.event;
    ev.quad.fadeOut(FADE_STEP_QUICK);
    ev.frame.fadeOut(FADE_STEP_QUICK);
  }

  /** Where the inset and its frame are drawn, in window pixels (0x40e76e-0x40e7ed). */
  eventGeometry() {
    const ev = this.event;
    const p = ev.quad.pic;
    if (!p) return null;
    const w = p.w * p.scale;
    const h = p.h * p.scale;
    const x = VIEW_W / 2 - w / 2;
    const y = PIC_H - 116 - h; // bottom edge 116 px above the bottom of the picture area
    let frame = null;
    const f = ev.frame.pic;
    if (f) {
      const fw = f.w * f.scale;
      const fh = f.h * f.scale;
      frame = { x: x - 23, y: (y + h + 19) - fh, w: fw, h: fh };
    }
    return { x, y, w, h, frame };
  }

  // ---------------------------------------------------------------- faces

  setFaceFormation(n) {
    this.faceFormation = Number(n) | 0;
    this._layoutFaces();
  }

  /**
   * The picture of a face (sub_00404be0): the one it had is let go first, so when the new one cannot be
   * read a face that is open is left with its frame and no picture.
   */
  async _facePicture(s, image) {
    const clean = String(image || '').trim();
    const gen = this._gen;
    const pic = clean ? await this.loader('face', clean) : null;
    if (gen !== this._gen) return null;
    if (pic) return { clean, pic };
    if (clean) this.note('missing-face', clean);
    const f = this.faces[s];
    if (f) { f.pic = null; f.name = ''; }
    return null;
  }

  /**
   * %face / %face2 slot,name,image: the name stands in for the image when none is given (sub_0040ec90).
   * There are four faces, 0 to 3; any other number finds none (sub_004055d0) and does nothing. A face
   * opens, changes and closes at once, with no fade.
   */
  async faceShow(slot, image, mode) {
    const s = Number(slot);
    if (!(s >= 0 && s <= 3)) return;
    const gen = this._gen;
    const got = await this._facePicture(s, image);
    if (!got) return;
    const m = mode === 2 ? 2 : 1;
    const frame = await this.loader('img', m === 2 ? 'frmface2' : 'frmface1', { arc: 'frame' });
    if (gen !== this._gen) return;
    const f = this.faces[s];
    if (f) {
      // already open: it changes where it stands
      Object.assign(f, { name: got.clean, pic: got.pic, mode: m, frame });
      return;
    }
    this.faces[s] = { name: got.clean, pic: got.pic, mode: m, frame, x: 0, y: 0, placed: false };
    this._facePending = true;
    this._faceHeldFrames = 0;
  }

  /**
   * %faceX slot,image: another expression in the same slot (sub_0040ed20). It does not open a face: on a
   * closed slot the picture is read and nothing shows. It also turns a %face2 face into the plain kind.
   */
  async faceExpr(slot, image) {
    const s = Number(slot);
    if (!(s >= 0 && s <= 3)) return;
    const gen = this._gen;
    const got = await this._facePicture(s, image);
    const f = this.faces[s];
    if (!got || !f || gen !== this._gen) return;
    f.pic = got.pic;
    f.name = got.clean;
    if (f.mode === 2) {
      f.mode = 1;
      f.frame = await this.loader('img', 'frmface1', { arc: 'frame' });
    }
  }

  faceClose(slot) {
    const s = Number(slot);
    if (s >= 0 && s <= 3) this.faces[s] = null;
  }

  faceCloseAll() { this.faces = [null, null, null, null]; }

  /**
   * Face scale: table[FACE_SCALE - 1], and the table (0x4f0f3c, read from the running program) is
   * 1.6, 1.4, 1.0, 0.7. This ini has FACE_SCALE=3, so 1.0: the picture is 160 x 180 and its frame
   * 192 x 204, which is also what published screenshots of the Windows edition show.
   */
  get faceScale() { return FACE_SCALES[this.quality.faceScale] ?? 1.0; }

  /**
   * The scale the layout works with. The face manager's own scale object never loads a picture and keeps
   * the resolution step it is created with, 1 (sub_00432900), so sub_00432d90 gives the table value times
   * 360/512 here whatever the face pictures' resolution.
   */
  get faceLayoutScale() { return this.faceScale * 0.703125; }

  /** Size of a face with its frame (frmface1 192 x 204, frmface2 188 x 224). */
  _faceBox(f) {
    const v = this.faceScale;
    const fw = f.frame ? f.frame.w : (f.mode === 2 ? 188 : 192);
    const fh = f.frame ? f.frame.h : (f.mode === 2 ? 224 : 204);
    return { w: fw * v, h: fh * v };
  }

  /** True while the picture of the line's subtitle is still on its way (the renderer loads it). */
  get subtitlePending() { return false; }

  /**
   * While any face is open the original lays all of them out again on every frame, with the subtitle as
   * it is then (sub_004273f0 -> sub_0040f430), and it handles every waiting script line before a frame
   * (sub_00418480), so a face first shows with the subtitle of the line that comes with it. Here that line
   * takes a moment to load, so a face that has just opened is kept back until it has.
   */
  _placePendingFaces() {
    if (this.faces.some(Boolean)) this._layoutFaces();
    if (!this._facePending || this.subtitlePending) return;
    // `faceHold` is set by the script runner until the script reaches a line it waits on; the count only
    // keeps a face from staying hidden should that never come
    if (this.faceHold && ++this._faceHeldFrames < 40) return;
    this._facePending = false;
    this.faceHold = false;
    for (const f of this.faces) if (f) f.placed = true;
  }

  /**
   * How far the subtitle reaches above the window's bottom edge, as the face layout sees it (manager
   * +0x5c, sub_00415ec0): the band plus the height of the line's bitmap, not scaled. Clearing the subtitle
   * lets go of the picture but keeps that height (sub_0043d450), so it is the height of the last line that
   * was loaded, and nothing until the first one.
   */
  subtitleExtent() { return 56 + this.subtitleSeenH; }

  /**
   * Top edge of a face in window pixels for a requested Y (sub_0040ef90). The arithmetic is the
   * original's.
   */
  _faceTop(yReq, f) {
    const box = this._faceBox(f);
    const mode2 = f.mode === 2;
    const P = 768 - yReq + (mode2 ? 10 : 0);
    const hh = mode2 ? box.h * 0.9 : box.h;
    const S = this.subtitleExtent();
    let V = P;
    if (!(P - hh + 26 > S)) V = hh + 24 * Math.floor((S + 23) / 24) + 3;
    V = Math.min(V, WIN_H - 16);
    return WIN_H - V;
  }

  /**
   * Positions per formation (sub_0040f090): the top-left corner of the face picture. On a 1024 x 768
   * screenshot of the original the bottom row's pictures start at x = 168, 416 and 664 and at y = 432.
   */
  _layoutFaces() {
    const v = this.faceLayoutScale;
    const yBase = (70 - 260 * v) + (768 - WIN_H);
    const F = this.faces;
    const place = (i, x, yReq) => {
      const f = F[i];
      if (!f) return;
      f.x = x;
      f.y = this._faceTop(yReq, f);
    };
    const form = this.faceFormation;
    if (form === 0 || form === 1) {
      place(2, 168, yBase + 544);
      place(3, 664, yBase + 544);
      // slots 0 and 1 stand on top of slots 2 and 3
      const stack = (i, under, x) => {
        const f = F[i];
        if (!f) return;
        const u = F[under];
        const underTop = u ? u.y : this._faceTop(yBase + 544, f);
        f.x = x;
        f.y = Math.max(16, underTop - this._faceBox(f).h);
      };
      stack(0, 2, 168);
      stack(1, 3, 664);
    } else if (form === 2) {
      place(0, 168, yBase + 544);
      place(1, 664, yBase + 544);
      place(2, 416, yBase + 544);
      place(3, 416, yBase + 200);
    } else if (form === 3) {
      place(0, 416, yBase + 544);
    } else if (form === 4) {
      place(0, 140, yBase + 554);
      place(1, 248, yBase);
      place(2, 596, yBase);
      place(3, 704, yBase + 554);
    }
  }

  // ---------------------------------------------------------------- subtitle

  /** The line's pre-rendered bitmap; null clears it. */
  setSubtitle(pic) {
    this.subtitle = pic || null;
    if (pic && pic.h > 0) this.subtitleSeenH = pic.h;
  }

  /** Scale 1.3 (squeezed sideways to fit 1024 - 40), centred, bottom edge 56 px above the window bottom (0x41613a). */
  subtitleGeometry() {
    const p = this.subtitle;
    if (!p) return null;
    const sx = p.w * 1.3 + 40 < VIEW_W ? 1.3 : VIEW_W / (p.w + 40);
    const w = p.w * sx;
    const h = p.h * 1.3;
    return { x: (VIEW_W - w) / 2, y: WIN_H - 56 - h, w, h };
  }

  // ---------------------------------------------------------------- %selSpeed (pan / shake / flip)

  _initSel() {
    this.sel = {
      pics: [],
      notify: false,
      lastNumber: 0,
      P: this._selEmptyParams(),
      scroll: { active: false, done: false, idx: 0, timer: 4, acc: 0, steps: 0, limit: 0, vw: 0, vh: 0, vx: 0, vy: 0, sx: 0, sy: 0, x: 0, y: 0, e100: false, k: 0, phase: 0 },
      shake: { active: false, done: false, idx: 0, timer: 4, acc: 0, ax: 0, ay: 0, mode: 0, count: 0, curX: 0, curY: 0, offX: 0, offY: 0, phase: 0, remaining: 0 },
      loop: { active: false, done: false, timer: 0, acc: 0, left: 0, idx: 0 },
      draw: { idx: 0, flag: false },
      shown: null, // what the last frame drew: { idx, x, y } (source offset)
    };
  }

  _selEmptyParams() {
    return { number: 0, timer: 0, vw: 0, vh: 0, vx: 0, vy: 0, x0: 0, y0: 0, e100: false, k: 0 };
  }

  /** %selSpeed.Create / %selCreate: appends one picture; nothing is shown yet (0x425ea7). */
  async selCreate(name) {
    const gen = this._gen;
    const pic = await this._pic(name);
    if (gen !== this._gen) return;
    const s = this.sel;
    s.pics.push(pic);
    s.scroll.active = false;
    s.scroll.done = false;
    s.scroll.steps = 0;
    s.scroll.limit = 0;
    s.P = this._selEmptyParams();
    s.lastNumber = 0;
  }

  selDeleteAll() {
    const keepWaiter = this._waiters.sel;
    this._initSel();
    if (keepWaiter) this._release('sel');
  }

  selDraw(n) {
    const s = this.sel;
    s.notify = true;
    s.draw.idx = Number(n) | 0;
    s.draw.flag = true;
  }

  selScrollNumber(n) { this.sel.P.number = Number(n) | 0; this.sel.lastNumber = Number(n) | 0; }
  selScrollTimer(n) { this.sel.P.timer = Number(n) | 0; }

  /** %selSpeed.Scroll.Set vw,vh,vx,vy,x0,y0 (ignored when the selected picture does not exist). */
  selScrollSet(a) {
    const s = this.sel;
    if (!(s.lastNumber >= 0 && s.lastNumber < s.pics.length)) return;
    const P = s.P;
    [P.vw, P.vh, P.vx, P.vy, P.x0, P.y0] = [0, 1, 2, 3, 4, 5].map((i) => conv740(a[i]));
  }

  /** %selSpeed.Scroll.SetE100mode vw,vh,vx,vy,x0,y0,k: an eased move; stays in force until the next Create. */
  selScrollSetE100(a) {
    const P = this.sel.P;
    [P.vw, P.vh, P.vx, P.vy, P.x0, P.y0] = [0, 1, 2, 3, 4, 5].map((i) => conv740(a[i]));
    P.k = Number(a[6]) | 0;
    P.e100 = true;
  }

  /** %selSpeed.Scroll [N] (blocking) / ThreadScrollON [N]. */
  selScrollStart(n, blocking) {
    const s = this.sel;
    const P = s.P;
    s.notify = true;
    Object.assign(s.scroll, {
      idx: P.number, timer: P.timer, vw: P.vw, vh: P.vh, vx: P.vx, vy: P.vy,
      sx: P.x0, sy: P.y0, x: P.x0, y: P.y0, e100: P.e100, k: P.k, phase: 0,
      limit: Number(n) | 0, steps: 0, acc: 0, active: true, done: false,
    });
    return blocking ? this._wait('sel') : null;
  }

  selBureNumber(n) { this.sel.shake.idx = Number(n) | 0; this.sel.lastNumber = Number(n) | 0; }

  /** %selSpeed.Bure.Set w,h,ax,ay: amplitudes; mode and count go back to their defaults (sub_004182f0). */
  selBureSet(a) {
    const sh = this.sel.shake;
    sh.ax = conv740(a[2]);
    sh.ay = conv740(a[3]);
    sh.mode = 0;
    sh.count = 9999;
  }

  selBureMode(m) { this.sel.shake.mode = Number(m) | 0; }
  selBureCount(c) { this.sel.shake.count = Number(c) | 0; }
  selBureTimer(t) { this.sel.shake.timer = Number(t) | 0; }

  /** %selSpeed.Bure (blocking) / ThreadBureON / BureThread (sub_00434e30). */
  selBureStart(blocking) {
    const s = this.sel;
    const sh = s.shake;
    s.notify = true;
    sh.curX = sh.ax;
    sh.curY = sh.ay;
    sh.offX = 0;
    sh.offY = 0;
    sh.phase = 1;
    if (sh.mode === 0) sh.count = 46;
    sh.remaining = sh.count;
    sh.acc = 0;
    sh.done = false;
    sh.active = true;
    return blocking ? this._wait('sel') : null;
  }

  /** %selSpeed.ThreadBureOFF: the shake stops and the next thing in line shows (0x425e69). */
  selBureOff() {
    this.sel.shake.active = false;
    this.sel.draw.flag = true;
  }

  /** %selSpeed.Timer n: only the flip period of %selSpeed.Loop. */
  selTimer(n) { this.sel.loop.timer = Math.max(0, Math.min(60, Number(n) | 0)); }

  /** %selSpeed.Loop N: flips through the created pictures N times, blocking (sub_00434e90). */
  selLoop(n) {
    const s = this.sel;
    s.notify = true;
    Object.assign(s.loop, { left: Number(n) | 0, idx: 0, acc: 0, active: true, done: false });
    return this._wait('sel');
  }

  _selShakeStep(sh) {
    // sub_00418370: strict +A / -A alternation
    if (sh.phase === 1) { sh.offX = sh.curX; sh.offY = sh.curY; sh.phase = 2; } else { sh.offX = -sh.curX; sh.offY = -sh.curY; sh.phase = 1; }
    if (sh.remaining <= 0) { sh.offX = 0; sh.offY = 0; sh.phase = 0; return true; }
    if (sh.mode === 0) {
      // the amplitude follows the tangent table downwards, from 45 degrees at the first step (0x418370)
      const env = TANGENT_TABLE[sh.remaining - 1] || 0;
      sh.curX = Math.trunc((sh.ax * env) / 10000);
      sh.curY = Math.trunc((sh.ay * env) / 10000);
    }
    sh.remaining--;
    if (sh.curX === 0 && sh.curY === 0) { sh.phase = 0; return true; }
    if (sh.remaining === 0) { sh.offX = 0; sh.offY = 0; }
    return false;
  }

  _selScrollStep(sc) {
    const pic = this.sel.pics[sc.idx];
    const pw = pic ? pic.w * pic.scale : 0;
    const ph = pic ? pic.h * pic.scale : 0;
    const maxX = pw - sc.vw;
    const maxY = ph - sc.vh;
    if (sc.e100) {
      // sub_00435240: 90 / k steps along the sine table; the last step is 0.9999 of the way
      sc.phase += sc.k;
      const t = (PAN_TABLE[sc.phase] || 0) * 0.0001;
      sc.x = Math.max(0, Math.min(Math.max(0, maxX), sc.sx + sc.vx * t));
      sc.y = Math.max(0, Math.min(Math.max(0, maxY), sc.sy + sc.vy * t));
      if (sc.phase >= 90 || sc.k <= 0) sc.done = true;
    } else {
      // sub_004353d0: ends when either moving axis reaches its edge
      sc.x += sc.vx;
      sc.y += sc.vy;
      if (sc.vx > 0 && sc.x > maxX) { sc.x = maxX; sc.done = true; }
      if (sc.vx < 0 && sc.x < 0) { sc.x = 0; sc.done = true; }
      if (sc.vy > 0 && sc.y > maxY) { sc.y = maxY; sc.done = true; }
      if (sc.vy < 0 && sc.y < 0) { sc.y = 0; sc.done = true; }
    }
    sc.steps++;
    if (sc.limit >= 1 && sc.steps >= sc.limit) sc.done = true;
  }

  /** Per-frame tick (sub_00435500 via sub_004257d0): shake > scroll > flip loop > Draw. */
  _selTick() {
    const s = this.sel;
    const sh = s.shake;
    const sc = s.scroll;
    const lp = s.loop;
    let done = true;
    s.shown = null;
    if (sh.active) {
      if (this.pollLoopCut()) sh.done = true;
      s.shown = { idx: sh.idx, x: sh.offX, y: sh.offY };
      if (!sh.done) {
        sh.acc += 14;
        if (sh.acc >= 14 * sh.timer) {
          sh.acc -= 14 * sh.timer;
          if (this._selShakeStep(sh)) sh.done = true;
        }
      }
      done = sh.done;
    } else if (sc.active) {
      if (this.pollLoopCut()) sc.done = true;
      s.shown = { idx: sc.idx, x: sc.x, y: sc.y };
      if (!sc.done) {
        sc.acc += 14;
        if (sc.acc >= 14 * sc.timer) {
          sc.acc -= 14 * sc.timer;
          this._selScrollStep(sc);
        }
      }
      done = sc.done;
    } else if (lp.active) {
      // a loop cut that fires here only marks the scroll as done (0x435739), so it does not end the flipping
      if (this.pollLoopCut()) sc.done = true;
      if (lp.left < 1) {
        lp.done = true;
        lp.active = false;
        if (s.draw.flag) s.shown = { idx: s.draw.idx, x: 0, y: 0 };
      } else {
        lp.acc += 28;
        if (lp.acc >= 14 * lp.timer) {
          lp.acc -= 14 * lp.timer;
          lp.left--;
          lp.idx = s.pics.length ? (lp.idx + 1) % s.pics.length : 0;
        }
        s.shown = { idx: lp.idx, x: 0, y: 0 };
      }
      done = lp.done;
    } else if (s.draw.flag) {
      s.shown = { idx: s.draw.idx, x: 0, y: 0 };
    }
    if (s.shown && !s.pics[s.shown.idx]) s.shown = null;
    if (s.notify && done) {
      s.notify = false;
      this._release('sel');
    }
  }

  // ---------------------------------------------------------------- %sprite

  _initSprite() {
    this.sprite = {
      exists: false,
      disabled: false,
      animating: false,
      drawFlag: false,   // nothing is drawn until the first step (sprite +0x40)
      loopcount: 0,
      timer: 4,
      acc: 0,
      stepInc: 1,
      pendingAnd: null,
      scale: 1,          // one scale for the whole sprite: the last load wins (sub_00436220)
      layers: [],        // { pic, x, y, visible, additive, orbit }
      cells: [],
    };
  }

  /** %sprite.new (0x426432). */
  spriteNew() {
    const waiter = this._waiters.sprite;
    this._initSprite();
    this.sprite.exists = true;
    if (waiter) this._release('sprite');
  }

  /** %sprite.delete (0x4264ee). */
  spriteDelete() {
    const sp = this.sprite;
    sp.layers = [];
    sp.cells = [];
    sp.loopcount = 0;
    sp.animating = false;
    sp.exists = false;
    sp.drawFlag = false;
    this._release('sprite');
  }

  spriteDisable(flag) { this.sprite.disabled = !!flag; }
  spriteHide() { this.sprite.drawFlag = false; } // %sprite.DeleteDDB

  /**
   * kind 'COPY' | 'AND' | 'PAINT' | 'PAINT_MASK'.
   * loadAND only remembers the mask name and takes up an empty layer; the next loadPAINT is paired with it.
   * A loadPAINT with no mask is drawn additively (sub_00426210).
   */
  async spriteLoad(kind, name, maskName) {
    const sp = this.sprite;
    const clean = String(name || '').trim();
    if (kind === 'AND') {
      sp.pendingAnd = clean;
      sp.layers.push({ pic: null, x: 0, y: 0, visible: true, additive: false, orbit: null, kind });
      return;
    }
    let extra = {};
    let additive = false;
    if (kind === 'PAINT_MASK') {
      extra = { mask: String(maskName || '').trim() };
    } else if (kind === 'PAINT') {
      if (sp.pendingAnd) { extra = { mask: sp.pendingAnd }; sp.pendingAnd = null; } else additive = true;
    }
    const gen = this._gen;
    const pic = clean ? await this.loader('img', clean, extra) : null;
    if (gen !== this._gen) return;
    if (!pic) this.note('missing-picture', clean);
    if (pic) sp.scale = archiveScale(pic.arc);
    sp.layers.push({ pic, x: 0, y: 0, visible: true, additive, orbit: null, kind });
  }

  /** %sprite.SetRenderStateModeBlendOneAll: every layer loaded so far becomes additive (0x42710c). */
  spriteBlendOneAll() { for (const l of this.sprite.layers) l.additive = true; }

  spriteTimer(n) { this.sprite.timer = Math.max(0, Math.min(100, Number(n) | 0)); }
  spriteLoopCount(n) { this.sprite.loopcount = Number(n) | 0; }

  _newCell() {
    return {
      mode: 1, sx: 0, sy: 0, dx: 0, dy: 0, n: 0, ph0: 0, per: 0, on: 0, off: 0, ox: 0, oy: 0,
      accX: 0, accY: 0, x: 0, y: 0, count: 0, finished: false, phase: 0, onFlag: true,
      stepDown: false, sdA: 0, sdB: 0,
    };
  }

  /**
   * setCell family. `mode` 1..5; `a` = evaluated arguments after any cell index. A plain setCell appends a
   * cell (cell i drives layer i); a *Rec form rewrites cell `rec`. Only the start, velocity and limits are
   * written: the current position changes when the next loop starts.
   */
  spriteSetCell(mode, a, { rec = null, x1894 = false } = {}) {
    const sp = this.sprite;
    const cv = x1894 ? conv1894 : conv740;
    let c;
    if (rec === null) {
      c = this._newCell();
      sp.cells.push(c);
    } else {
      c = sp.cells[Number(rec) | 0];
      if (!c) return;
    }
    c.mode = mode;
    c.sx = cv(a[0]);
    c.sy = cv(a[1]);
    if (mode === 5) {
      c.ox = cv(a[2]);
      c.oy = cv(a[3]);
      c.dx = 0;
      c.dy = 0;
      c.n = 28;
      return;
    }
    c.dx = cv(a[2]);
    c.dy = cv(a[3]);
    if (mode === 1 || mode === 4) {
      c.n = Number(a[4]) | 0;
    } else if (mode === 2) {
      c.ph0 = Number(a[4]) | 0;
      c.phase = c.ph0;
      c.per = Number(a[5]) | 0;
      c.n = Number(a[6]) | 0;
    } else if (mode === 3) {
      c.ph0 = Number(a[4]) | 0;
      c.phase = c.ph0;
      c.on = Number(a[5]) | 0;
      c.off = Number(a[6]) | 0;
      c.per = Number(a[7]) | 0;
      c.n = Number(a[8]) | 0;
    }
  }

  spriteCellOn(i, on) {
    const c = this.sprite.cells[Number(i) | 0];
    if (c) c.onFlag = !!on;
  }

  spriteStepDown(i, on, a = 0, b = 0) {
    const c = this.sprite.cells[Number(i) | 0];
    if (!c) return;
    c.stepDown = !!on;
    if (on) { c.sdA = Number(a) | 0; c.sdB = Number(b) | 0; }
  }

  /** copyPosition src,dst: cell src's current position goes into cell dst (0x426f05). */
  spriteCopyPosition(src, dst) {
    const s = this.sprite.cells[Number(src) | 0];
    const d = this.sprite.cells[Number(dst) | 0];
    if (!s || !d) return;
    d.accX = s.accX;
    d.accY = s.accY;
    d.x = s.x;
    d.y = s.y;
  }

  /** setCell6Rec L,cx,cy,rx,ry,per: a per-frame orbit of layer L, not a cell (sub_00437c90). */
  spriteOrbit(layer, a) {
    const l = this.sprite.layers[Number(layer) | 0];
    if (!l) return;
    l.orbit = { cx: conv740(a[0]), cy: conv740(a[1]), rx: conv740(a[2]), ry: conv740(a[3]), per: Math.max(1, Math.min(4096, Number(a[4]) | 0)), phase: 0, ox: 0, oy: 0 };
  }

  /**
   * loop / ThreadLoop (reset = true) and ContinueLoop (reset = false). The step length is latched from
   * %sprite.Timer here: one step every 14 / Timer frames.
   */
  spriteLoop({ reset, blocking }) {
    const sp = this.sprite;
    for (const c of sp.cells) {
      if (reset) {
        c.accX = c.sx * 10;
        c.accY = c.sy * 10;
        c.x = c.sx;
        c.y = c.sy;
        c.count = 0;
        c.finished = false;
        c.phase = c.ph0;
      } else if (!c.finished) {
        c.phase = c.ph0;
      }
    }
    sp.animating = true;
    sp.acc = 0;
    sp.stepInc = sp.timer / 14;
    if (blocking && sp.timer === 0) this.note('sprite-loop-timer-0', '');
    return blocking ? this._wait('sprite') : null;
  }

  /** DrawNow: one more step on the next due frame, without resetting anything (0x426fec). */
  spriteDrawNow() {
    const sp = this.sprite;
    sp.loopcount++;
    sp.animating = true;
    sp.acc = 0;
  }

  _cellVisible(c) {
    if (!c.onFlag) return false;
    if (c.mode === 2) return c.phase === 0;
    if (c.mode === 3) return c.on <= c.phase && c.phase < c.off;
    return true;
  }

  _cellAdvance(c) {
    if (c.finished) return;
    c.count++;
    if (c.mode === 5) {
      // sub_00435ce0: each step adds its weight times offset / 28 to the position (kept times 10); step 28
      // lands exactly on start + offset. The scripts run 27 steps, which ends 283/280 of the way. Past step
      // 28 the original reads beyond its table; here the cell stops instead.
      if (c.count >= c.n) {
        c.accX = (c.sx + c.ox) * 10;
        c.accY = (c.sy + c.oy) * 10;
        c.finished = true;
      } else {
        const w = SPRITE_EASE[c.count] || 0;
        c.accX += w * (c.ox / c.n);
        c.accY += w * (c.oy / c.n);
      }
    } else if (c.mode === 4) {
      if (c.count >= c.n) { c.count = 0; c.accX = 0; c.accY = 0; } else { c.accX += c.dx; c.accY += c.dy; }
    } else if (c.count > c.n) {
      c.finished = true;
      return;
    } else {
      c.accX += c.dx;
      c.accY += c.dy;
    }
    c.x = c.accX * 0.1;
    c.y = c.accY * 0.1;
    if (c.mode === 2 || c.mode === 3) {
      c.phase++;
      if (c.phase >= c.per) c.phase = 0;
    }
    if (c.stepDown) {
      const ndx = c.dx - c.sdA;
      const ndy = c.dy - c.sdB;
      const crossed = (v0, v1) => v1 === 0 || (v0 > 0) !== (v1 > 0);
      if ((c.sdA !== 0 && crossed(c.dx, ndx)) || (c.sdB !== 0 && crossed(c.dy, ndy))) {
        c.dx = 0;
        c.dy = 0;
        c.stepDown = false;
      } else {
        c.dx = ndx;
        c.dy = ndy;
      }
    }
  }

  /** Per-frame sprite tick (sub_00426020). */
  _spriteTick() {
    const sp = this.sprite;
    if (!sp.exists) return;
    if (this.pollLoopCut()) sp.loopcount = 0;
    if (sp.disabled) return;
    for (const l of sp.layers) {
      const o = l.orbit;
      if (!o) continue;
      o.phase += 40960 / o.per;
      if (o.phase >= 40960) o.phase -= 40960;
      const th = (o.phase / 10) * (2 * Math.PI / 4096);
      o.ox = o.cx + o.rx * Math.sin(th);
      o.oy = -(o.cy + o.ry * Math.cos(th)); // the original's y axis points up
    }
    if (!sp.animating) return;
    sp.acc += sp.stepInc;
    if (sp.acc < 1) return;
    sp.acc -= 1;
    if (sp.loopcount < 1) {
      sp.animating = false;
      this._release('sprite');
      return;
    }
    sp.loopcount--;
    // each cell's current position and visibility go to its layer first, then the cell moves on
    for (let i = 0; i < sp.cells.length; i++) {
      const c = sp.cells[i];
      const l = sp.layers[i];
      if (l) { l.x = c.x; l.y = c.y; l.visible = this._cellVisible(c); }
      this._cellAdvance(c);
    }
    sp.drawFlag = true;
  }

  // ---------------------------------------------------------------- %film
  //
  // Frame animations: the manager at renderer +0x14 (commands sub_00424d10, per-frame tick sub_00424bd0 ->
  // sub_00405410) and one film object per layer (step sub_00403160, draw sub_00403410). What the original
  // does, and this follows:
  //  - `load` makes the first layer or adds the file's frames to it; the last frame of each earlier file
  //    stays underneath (a later file often repaints only part of the picture). `addload` adds a layer.
  //  - A film is drawn only by its tick, and the tick runs only while the film is ON and playing. So a
  //    film that is stopped, or only loaded, is not on screen. The tick draws the frames as they stand
  //    and then steps them, so a new frame shows one tick later.
  //  - Every start puts all layers back on their first frame. A layer with no SpeedPlExSet entry plays
  //    once; the entry of layer i (the i-th SpeedPlExSet) can make it loop, wait, blink or switch it off.
  //  - Reaching the end of a play only lets the waiting script go on. The film stays drawn, and layers
  //    that can still step keep stepping until a step budget is used up.
  // Frame numbers here count from 1, as the original's do.

  _initFilm() {
    this.film = {
      layers: [],
      entries: [],       // SpeedPlExSet settings; entry i goes with layer i
      off: false,        // manager +0xa0, %film.OFF
      playing: false,    // manager +0x9c
      komaWait: false,   // manager +0xa8
      notify: false,     // a blocking command waits for the play to end
      count: 0,          // ticks on which a layer stepped (+0x60)
      budget: 0,         // +0x64
      budgetOn: false,   // +0x68
      frozen: false,     // +0x6c, set by SpeedDraw until the next start
      interval: { on: false, a: 0, b: 0, c: 0, left: 0 },
      koma: { armed: false, reached: false, target: 0 },
      keep: { on: false, saved: 0 },  // SpeedPlaySetDrawAndDel (+0x90, +0x94)
      bure: false,       // +0x38, SpeedThreadPicRepBureON
      bureTick: 0,
      drawn: [],         // what the last tick drew
    };
  }

  _newFilmLayer() {
    return { segs: [], total: 0, cur: 1, end: 0, mode: 0, acc: 0, sub: null };
  }

  _newFilmEntry(mode, b, c, d) {
    return { mode: mode | 0, b: b | 0, c: c | 0, d: d | 0, counter: 0, visible: (b | 0) <= 0 ? 1 : 0, prev: 0, disabled: false };
  }

  /** Entry i set to `mode`; the entries before it are made if they are missing (sub_00405ac0). */
  _filmEntrySet(i, mode) {
    const E = this.film.entries;
    while (E.length <= i) E.push(this._newFilmEntry(1, 0, 0, 0));
    E[i] = this._newFilmEntry(mode, 0, 0, 0);
  }

  /**
   * %film.new [1]: with 1 the background picture is unloaded too (0x424d32). Everything goes back to its
   * starting value, and the step timer to 4 (sub_00405630).
   */
  filmNew(arg) {
    if ((Number(arg) | 0) === 1) this.bg.close();
    const waiter = this._waiters.film;
    this._initFilm();
    this.filmTimer = 4;
    if (waiter) this._release('film');
  }

  /** %film.delete [1]: the layers and their entries go; timer, budget and the other settings stay (sub_004056a0). */
  filmDelete(arg) {
    if ((Number(arg) | 0) === 1) this.bg.close();
    const f = this.film;
    f.layers = [];
    f.entries = [];
    f.playing = false;
    f.off = false;
    f.drawn = [];
    if (this._waiters.film) { f.notify = false; f.komaWait = false; this._release('film'); }
  }

  /**
   * %film.load / load2 (`add` false): the file's frames follow what the first layer holds. %film.addload:
   * a new layer on top. Either one drops the step budget and puts the layer on its first frame
   * (sub_00405b90, sub_00405cc0). load2's two extra numbers pick the decoder and trim texture edges; they
   * change nothing here.
   */
  async filmLoad(name, { add = false } = {}) {
    const clean = String(name || '').trim();
    if (!clean) return;
    const gen = this._gen;
    const zdf = await this.loader('film', clean, {});
    if (gen !== this._gen) return;
    const f = this.film;
    f.count = 0;
    f.budget = 0;
    f.budgetOn = false;
    if (!zdf) { this.note('missing-film', clean); return; }
    if (zdf.scale === undefined) zdf.scale = filmScale(zdf.arc);
    let L = f.layers[0];
    if (add || !L) {
      L = this._newFilmLayer();
      f.layers.push(L);
    }
    L.segs.push(zdf);
    L.total += zdf.numFrames;
    L.end = L.total;
    L.cur = 1;
  }

  filmTotalFrames() { return this.film.layers.reduce((n, L) => Math.max(n, L.total), 0); }

  /** %film.Timer N / SpeedThreadTimer N: clamp 0..60 (0x42530b). Each tick adds N / 14 of a step. */
  setFilmTimer(n) { this.filmTimer = Math.max(0, Math.min(60, Number(n) | 0)); }

  filmSetOff(flag) { this.film.off = !!flag; }

  /**
   * %film.SpeedDraw n: the first layer is held on frame n (counted from 0) and nothing steps until the
   * next start (sub_00405a20). It does not put the film on screen.
   */
  filmDrawFrame(n) {
    const f = this.film;
    const L = f.layers[0];
    if (L) { L.mode = 3; L.cur = (Number(n) | 0) + 1; }
    f.frozen = true;
  }

  /** %film.SpeedPlExSet mode,b,c,d: the entry for the next layer in load order (sub_00405a60). */
  filmPlExSet(mode, b, c, d) { this.film.entries.push(this._newFilmEntry(mode, b, c, d)); }

  filmPlExDelete() { this.film.entries = []; }

  /** %film.SpeedPlExDisable f0,f1,...: one flag per entry that exists; also turns the film ON (0x425173). */
  filmPlExDisable(flags) {
    const f = this.film;
    f.off = false;
    flags.forEach((v, i) => { if (f.entries[i]) f.entries[i].disabled = !!(Number(v) | 0); });
  }

  /**
   * %film.SpeedThreadInterval a,b,c: all stepping pauses for c ticks whenever the first layer stands on
   * frame a or b (counted from 0); c = 0 turns it off (sub_00405140).
   */
  filmInterval(a, b, c) {
    const n = Number(c) | 0;
    this.film.interval = n === 0
      ? { on: false, a: 0, b: 0, c: 0, left: 0 }
      : { on: true, a: (Number(a) | 0) + 1, b: (Number(b) | 0) + 1, c: n, left: 0 };
  }

  /**
   * %film.SpeedThreadKomaCutter n: when no step budget is in force, stepping stops while the first layer
   * stands on frame n, counted from 1 (sub_00405180). It stays set until %film.new.
   */
  filmKomaCutter(n) { this.film.koma = { armed: true, reached: false, target: Number(n) | 0 }; }

  /** %film.SpeedThreadKomaCutWait: blocks until that frame is reached (0x425478). */
  filmKomaCutWait() {
    const f = this.film;
    // the original would wait for ever here; these are cases no tick can end
    if (!f.playing || f.off || !f.koma.armed || !f.layers.length || (f.budgetOn && !f.koma.reached)) {
      this.note('film-komawait-idle', '');
      return null;
    }
    f.komaWait = true;
    return this._wait('film');
  }

  /** %film.SpeedPlaySetDrawAndDel n: with n the first layer's frame is noted on every tick, and the next start goes on from the frame before it. */
  filmSetDrawAndDel(n) { this.film.keep = { on: (Number(n) | 0) !== 0, saved: 1 }; }

  /**
   * A play command (sub_004051f0 and +0x9c = 1).
   *  budget   number of stepping ticks (SpeedPlay N, SpeedPlayEx N, SpeedPlayLoop N, Repart b*c); null leaves it alone
   *  loopAll  every layer gets a looping entry (SpeedPlayLoop, SpeedThreadPicRepartON, SpeedThreadPicRepBureON)
   *  range    [start, count] for the first layer, which then loops (SpeedPlayRepart)
   *  forceOn  SpeedPlayLoop also turns the film ON
   *  bure     SpeedThreadPicRepBureON: the film trembles until %film.new
   */
  filmStart({ budget = null, loopAll = false, range = null, forceOn = false, bure = false, blocking = false } = {}) {
    const f = this.film;
    if (range) {
      if (f.layers[0]) f.layers[0].sub = { start: Number(range[0]) | 0, count: Number(range[1]) | 0 };
      this._filmEntrySet(0, 1);
    }
    if (budget !== null) { f.budget = Number(budget) | 0; f.count = 0; f.budgetOn = true; }
    if (loopAll) f.layers.forEach((L, i) => this._filmEntrySet(i, 1));
    if (bure) f.bure = true;
    // every layer back to its first frame, or to the frame before the noted one
    const from = f.keep.saved >= 2 ? f.keep.saved - 1 : 1;
    for (const L of f.layers) { L.mode = 1; L.cur = from; }
    if (f.layers.length && f.keep.saved < 2) f.keep.saved = 0;
    f.frozen = false;
    if (forceOn) f.off = false;
    f.playing = true;
    if (!blocking) return null;
    // the original would wait for ever in these two cases
    if (f.off) { this.note('film-wait-while-off', ''); return null; }
    if (this.filmTimer === 0 && !(f.budgetOn && f.count >= f.budget)) { this.note('film-wait-timer-0', ''); return null; }
    f.notify = true;
    return this._wait('film');
  }

  /** %film.SpeedThreadPicOFF: the film is no longer stepped or drawn (0x425370). */
  filmStop() { this.film.playing = false; }

  /** How a layer steps for its entry (sub_004050a0): 0 stays, 1 plays once, 2 loops, 3 holds. */
  _filmEntryMode(e) {
    if (e.disabled) return 0;
    if (e.mode === 1) return 2;
    if (e.mode === 3) return 1;
    if (e.mode === 4) return e.counter >= e.b ? 1 : 0;
    if (e.mode === 2) return e.visible !== e.prev ? 2 : 3;
    return 2;
  }

  /** One tick of a layer (sub_00403160): true when a whole step has come round. */
  _filmLayerTick(L) {
    const sum = Math.fround(L.acc + Math.fround(this.filmTimer / 14));
    L.acc = sum;
    if (sum < 1) return false;
    L.acc = Math.fround(sum - 1);
    if (L.mode === 1) {
      if (L.cur < L.end) L.cur++;
    } else if (L.mode === 2) {
      if (L.cur < L.end) L.cur++; else L.cur = 1;
    }
    return true;
  }

  /** Stepping of all layers (sub_00405240). */
  _filmStep() {
    const f = this.film;
    if (f.frozen) return;
    const L0 = f.layers[0];
    const iv = f.interval;
    if (iv.on && L0) {
      if (iv.left >= 1) {
        if (--iv.left !== 0) return;
        L0.mode = 1;
      } else if (L0.cur === iv.a || L0.cur === iv.b) {
        L0.mode = 3;
        iv.left = iv.c;
        return;
      }
    }
    let stepped = 0;
    f.layers.forEach((L, i) => {
      const e = f.entries[i];
      if (e) {
        if (e.disabled) return;
        L.mode = this._filmEntryMode(e);
        if (!this._filmLayerTick(L)) return;
        if (e.mode === 4) {
          e.prev = e.visible;
          e.counter++;
        } else if (e.mode === 2) {
          // shown from step b up to step c of every d (sub_00405100)
          e.counter++;
          if (e.counter >= e.d) e.counter = 0;
          e.visible = e.counter >= e.b && e.counter < e.c ? 1 : 0;
        }
      } else {
        L.mode = 1;
        if (!this._filmLayerTick(L)) return;
      }
      if (++stepped === 1) f.count++;
    });
  }

  /** A layer's frames for this tick (sub_00403410), bottom first. */
  _filmDrawLayer(L, dy) {
    if (L.sub && L.cur < L.sub.start) {
      L.cur = L.sub.start;
      L.end = Math.min(L.sub.start + L.sub.count, L.end);
    }
    const k = L.cur - 1;
    let base = 0;
    for (const z of L.segs) {
      if (k >= base && k < base + z.numFrames) { this.film.drawn.push({ zdf: z, index: k - base, dy }); return; }
      if (k < base) return;
      this.film.drawn.push({ zdf: z, index: z.numFrames - 1, dy }); // an earlier file's last frame, underneath
      base += z.numFrames;
    }
  }

  /** Per-frame film tick (sub_00424bd0): nothing is drawn, stepped or finished while OFF or not playing. */
  _filmTick() {
    const f = this.film;
    f.drawn = [];
    if (f.off || !f.playing) return;
    const L0 = f.layers[0];
    if (L0) {
      // sub_00405410: draw, then step
      let dy = 0;
      if (f.bure) dy = -0.65 * FILM_BURE[f.bureTick++ % FILM_BURE.length];
      f.layers.forEach((L, i) => {
        const e = f.entries[i];
        if (e && (e.disabled || (e.mode === 2 && e.visible !== 1))) return;
        this._filmDrawLayer(L, dy);
      });
      if (f.keep.on) f.keep.saved = L0.cur;
      if (f.budgetOn) {
        if (f.count < f.budget) this._filmStep();
      } else if (f.koma.armed && L0.cur === f.koma.target) {
        f.koma.reached = true;
      } else {
        this._filmStep();
      }
    }
    // sub_004053c0: the end of a play only lets the waiting script go on
    let done;
    if (f.budgetOn && f.count >= f.budget) done = true;
    else if (!f.budgetOn && L0 && L0.mode === 1 && L0.cur >= L0.end) done = true;
    else done = this.pollLoopCut();
    if (done && f.notify) { f.notify = false; this._release('film'); }
    if (f.komaWait && f.koma.armed && f.koma.reached) { f.komaWait = false; this._release('film'); }
  }

  /** What to draw, bottom first: [{ zdf, index, dy }]. */
  filmDrawList() { return this.film.drawn; }

  // ---------------------------------------------------------------- frame

  /** One rendered frame. Order as in the frame composer (sub_00442ba0). */
  step() {
    this.frame++;
    this.bg.tick();
    this._selTick();
    this._spriteTick();
    this._filmTick();
    const ev = this.event;
    if (ev.visible) {
      ev.quad.tick();
      ev.frame.tick();
      if (ev.frame.mode === 3) {
        ev.visible = false;
        ev.quad.release();
        ev.quad.reset();
        ev.frame.reset();
        ev.name = null;
      }
    }
    for (let i = 0; i < 10; i++) {
      const fx = this.fx[i];
      if (fx.frozen) continue;   // SetPictureAnimeMode 999: neither stepped nor drawn
      fx.tick();
      this.bg02[i].tick();
    }
    this.bg03.tick((holder) => this._bg03Next(holder));
    this.logo.tick(this.clearColor);
    this._placePendingFaces();
  }

  /** Fetches the picture the title changes to next; one that does not come is passed over (Bg03.missed). */
  _bg03Next(holder) {
    const name = this.bg03.pick((n) => this.albumSeen(n));
    if (this.bg03.stopped) return;
    this._bg03Pic(name).catch(() => null).then((pic) => {
      if (pic) holder.pic = pic;
      else this.bg03.missed(holder);
    });
  }

  /** Whether an opaque bg02 layer is hiding the picture area (used by the walker's reports). */
  curtainOpaque() { return this.bg02.some((l) => l.opaque); }

  // ---------------------------------------------------------------- save / load

  exportState() {
    const s = this.sel;
    const sp = this.sprite;
    const f = this.film;
    const ev = this.event;
    return {
      v: 3,
      bg: this.bg.save(),
      bg02: this.bg02.map((l) => l.save()),
      bg02Cur: this.bg02Cur,
      coverHidden: this.coverHidden,
      // an inset that is closing is gone a few frames later: it is saved as closed, not as it was shown
      event: ev.visible && ev.name && ev.frame.mode !== 2 ? { name: ev.name } : null,
      faceFormation: this.faceFormation,
      subSeenH: this.subtitleSeenH,
      faces: this.faces.map((x) => (x ? { name: x.name, mode: x.mode } : null)),
      sel: {
        names: s.pics.map((p) => (p ? p.key : null)),
        lastNumber: s.lastNumber,
        P: { ...s.P },
        scroll: { ...s.scroll },
        shake: { ...s.shake },
        loop: { ...s.loop },
        draw: { ...s.draw },
      },
      sprite: {
        exists: sp.exists, disabled: sp.disabled, animating: sp.animating, drawFlag: sp.drawFlag,
        loopcount: sp.loopcount, timer: sp.timer, acc: sp.acc, stepInc: sp.stepInc,
        pendingAnd: sp.pendingAnd, scale: sp.scale,
        layers: sp.layers.map((l) => ({
          name: l.pic ? l.pic.name : null, mask: l.pic ? l.pic.mask || null : null, kind: l.kind,
          x: l.x, y: l.y, visible: l.visible, additive: l.additive, orbit: l.orbit ? { ...l.orbit } : null,
        })),
        cells: sp.cells.map((c) => ({ ...c })),
      },
      film: {
        rev: 2, timer: this.filmTimer, off: f.off, playing: f.playing, count: f.count, budget: f.budget,
        budgetOn: f.budgetOn, frozen: f.frozen, interval: { ...f.interval }, koma: { ...f.koma }, keep: { ...f.keep },
        bure: f.bure, bureTick: f.bureTick,
        entries: f.entries.map((e) => ({ ...e })),
        layers: f.layers.map((L) => ({
          names: L.segs.map((z) => z.name), cur: L.cur, end: L.end, mode: L.mode, acc: L.acc, sub: L.sub ? { ...L.sub } : null,
        })),
      },
    };
  }

  async _restoreQuad(q, st) {
    q.release();
    q.reset();
    if (!st) return;
    if (st.name) {
      q.pic = st.name.startsWith('solid:') ? solidPic(st.name.slice(6)) : await this._pic(st.name);
    }
    q.mode = st.mode | 0;
    q.alpha = Number.isFinite(st.alpha) ? st.alpha : 255;
    q.step = st.step | 0;
  }

  /**
   * Asks for everything a saved stage shows, all at once. importState then builds the stage in its own
   * order and finds each picture fetched or on its way; asked for one after another, as it builds, they
   * took as long as all of them added together.
   */
  _warm(st) {
    const list = (v) => (Array.isArray(v) ? v : []);
    const ask = (kind, name, extra = {}) => {
      const clean = typeof name === 'string' ? name.trim() : '';
      if (!clean || clean.startsWith('solid:')) return;
      Promise.resolve().then(() => this.loader(kind, clean, extra)).catch(() => {});
    };
    for (const pair of [st.bg, ...list(st.bg02)]) {
      ask('img', pair?.cur?.name);
      ask('img', pair?.old?.name);
    }
    for (const n of list(st.sel?.names)) ask('img', n);
    for (const l of list(st.sprite?.layers)) ask('img', l?.name, l?.mask ? { mask: l.mask } : {});
    for (const sl of list(st.film?.layers)) for (const n of list(sl?.names)) ask('film', n);
    if (st.event?.name) {
      ask('img', st.event.name);
      ask('img', 'frmeve1', { arc: 'frame' });
    }
    for (const f of list(st.faces)) {
      if (!f?.name) continue;
      ask('face', f.name);
      ask('img', f.mode === 2 ? 'frmface2' : 'frmface1', { arc: 'frame' });
    }
  }

  async importState(st) {
    this.releaseWaits();
    this._initLayers();
    this.bg03.release();
    this.bg03.fx.reset();
    this.logo.stop();
    this.clearColor = [0, 0, 0];
    this.coverHidden = false;
    if (!st) return;
    // A load or a reset that begins while this one's pictures are coming in takes the stage over: this one
    // stops at its next picture and leaves alone what the other has put there.
    const gen = this._gen;
    const live = async (p) => {
      const v = await p;
      if (gen !== this._gen) throw STALE;
      return v;
    };
    try {
      if (st.v !== 3) await this._importOld(st, live);
      else await this._importNow(st, live);
    } catch (e) {
      if (e !== STALE) throw e;
    }
  }

  /** A save of this version, put on the stage importState has cleared; `live` stops it once it is overtaken. */
  async _importNow(st, live) {
    this._warm(st);

    await live(this._restoreQuad(this.bg.cur, st.bg?.cur));
    await live(this._restoreQuad(this.bg.old, st.bg?.old));
    for (let i = 0; i < 10; i++) {
      await live(this._restoreQuad(this.bg02[i].cur, st.bg02?.[i]?.cur));
      await live(this._restoreQuad(this.bg02[i].old, st.bg02?.[i]?.old));
    }
    this.bg02Cur = Math.max(0, Math.min(9, st.bg02Cur | 0));
    this.coverHidden = !!st.coverHidden;
    this.faceFormation = st.faceFormation | 0;
    this.subtitleSeenH = Number.isFinite(st.subSeenH) ? st.subSeenH : LINE_BITMAP_H;
    if (Number.isFinite(st.film?.timer)) this.filmTimer = st.film.timer;

    const ss = st.sel;
    if (ss && Array.isArray(ss.names)) {
      for (const n of ss.names) this.sel.pics.push(n ? await live(this._pic(n)) : null);
      this.sel.lastNumber = ss.lastNumber | 0;
      Object.assign(this.sel.P, ss.P || {});
      Object.assign(this.sel.scroll, ss.scroll || {});
      Object.assign(this.sel.shake, ss.shake || {});
      Object.assign(this.sel.loop, ss.loop || {});
      Object.assign(this.sel.draw, ss.draw || {});
    }

    const sp = st.sprite;
    if (sp && Array.isArray(sp.layers)) {
      const t = this.sprite;
      Object.assign(t, {
        exists: !!sp.exists, disabled: !!sp.disabled, animating: !!sp.animating, drawFlag: !!sp.drawFlag,
        loopcount: sp.loopcount | 0, timer: sp.timer | 0, acc: Number(sp.acc) || 0, stepInc: Number(sp.stepInc) || 0,
        pendingAnd: sp.pendingAnd || null, scale: Number(sp.scale) || 1,
      });
      for (const l of sp.layers) {
        const pic = l.name ? await live(this.loader('img', l.name, l.mask ? { mask: l.mask } : {})) : null;
        t.layers.push({ pic, x: l.x || 0, y: l.y || 0, visible: l.visible !== false, additive: !!l.additive, orbit: l.orbit ? { ...l.orbit } : null, kind: l.kind });
      }
      t.cells = (sp.cells || []).map((c) => ({ ...this._newCell(), ...c }));
    }

    const fm = st.film;
    if (fm && Array.isArray(fm.layers)) {
      const f = this.film;
      const old = fm.rev !== 2; // a save from before the film player followed the original's own code
      for (const sl of fm.layers) {
        let first = true;
        for (const n of sl.names || []) {
          await live(this.filmLoad(n, { add: first && f.layers.length > 0 }));
          first = false;
        }
        const L = f.layers[f.layers.length - 1];
        if (!L) continue;
        if (old) {
          L.cur = Math.max(1, Math.min(Math.max(1, L.total), (sl.cur | 0) + 1));
          L.mode = 3;
        } else {
          Object.assign(L, {
            cur: sl.cur | 0, end: Math.max(0, Math.min(L.total, Number.isFinite(sl.end) ? sl.end : L.total)), mode: sl.mode | 0,
            acc: Number(sl.acc) || 0, sub: sl.sub ? { start: sl.sub.start | 0, count: sl.sub.count | 0 } : null,
          });
        }
      }
      if (old) {
        // the frames that were on screen stay there, standing still
        const shown = fm.layers.some((sl) => sl && sl.shown && !sl.disabled);
        Object.assign(f, { off: !!fm.off, playing: shown && f.layers.length > 0, frozen: true });
        fm.layers.forEach((sl, i) => { if (sl && sl.disabled) { this._filmEntrySet(i, 1); f.entries[i].disabled = true; } });
      } else {
        Object.assign(f, {
          off: !!fm.off, playing: !!fm.playing, count: fm.count | 0, budget: fm.budget | 0, budgetOn: !!fm.budgetOn,
          frozen: !!fm.frozen, bure: !!fm.bure, bureTick: fm.bureTick | 0,
          interval: { ...f.interval, ...(fm.interval || {}) }, koma: { ...f.koma, ...(fm.koma || {}) },
          keep: { ...f.keep, ...(fm.keep || {}) },
          entries: (fm.entries || []).map((e) => ({ ...this._newFilmEntry(1, 0, 0, 0), ...e })),
        });
      }
    }

    if (st.event?.name) {
      await live(this.eventOpen(st.event.name));
      this.event.quad.reset();
    }
    if (Array.isArray(st.faces)) {
      for (let i = 0; i < 4; i++) {
        const f = st.faces[i];
        if (f?.name) await live(this.faceShow(i, f.name, f.mode));
      }
    }
  }

  /**
   * Saves written by earlier versions of the port. Still pictures, faces and the inset carry over; a pan,
   * sprite or film that was in mid-animation is not converted (its numbers were in other units) and is
   * rebuilt by the script as it goes on.
   */
  async _importOld(st, live) {
    this.bg02Cur = 4; // the layer the scenes use as their curtain
    if (st.faceFormation) this.faceFormation = st.faceFormation | 0;
    this.subtitleSeenH = LINE_BITMAP_H;
    if (st.bgName) {
      if (st.bgName === 'black') this.bgSolid('black');
      else await live(this.bgOpen(st.bgName));
    }
    const ss = st.selSpeed;
    if (ss && Array.isArray(ss.names) && ss.names.length) {
      for (const n of ss.names) this.sel.pics.push(n ? await live(this._pic(n)) : null);
      const idx = Number(ss.activeIdx);
      if (idx >= 0 && this.sel.pics[idx]) this.selDraw(idx);
    }
    if (st.eventName) {
      await live(this.eventOpen(st.eventName));
      this.event.quad.reset();
    }
    if (st.fade && st.fade.opacity > 0) {
      this._b2.cur.reset();
      this._b2.solid(solidPic(st.fade.white ? 'white' : 'black'));
    }
    if (st.faces) {
      for (let i = 0; i < 4; i++) {
        const f = st.faces[i];
        if (f && f.portrait) await live(this.faceShow(i, f.portrait, f.isComms ? 2 : 1));
      }
    }
  }
}
