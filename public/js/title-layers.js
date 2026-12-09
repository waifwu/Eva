/**
 * What the original's bg02 layers and its bg03 layer can do beyond showing a picture: a matrix of their own
 * that tilts them and pushes them back into the scene, a steady spin, and the zooms and fly-aways of
 * `SetPictureAnimeMode`. Only the title screen, the settings screen and the album use any of it; in a scene
 * the layers keep their defaults and are flat pictures. The title's picture slideshow (bg03) and the maker
 * logos of the start script live here too.
 *
 * State and stepping only (no DOM), so the headless walker can run it. Everything counts rendered frames.
 * Addresses are virtual addresses in the original executable.
 */
import { M } from './gl-quads.js';

const DEG = 0.017453292;          // .rdata 0x4cd0ac
const TWO_PI = 6.2831854;         // the spin angle is kept inside +-2 pi (sub_0040a550)
const EYE_Z = 0.011;              // the camera stands this far in front of the picture plane (0x4f1468, 0x4d1060)
const VIEW_W = 1024;
const PIC_H = 554;

/** Cosine ease-in-out over n frames (sub_00437fb0 / sub_00438030). */
export class Ease {
  constructor() { this.n = 0; this.i = 0; this.on = false; }
  start(n) { this.n = Math.max(0, n | 0); this.i = 0; this.on = true; }
  stop() { this.on = false; }
  /** Progress 0..1 for this frame, then one step on. The frame after the last step gives 1 and ends it. */
  next() {
    if (!this.on) return 1;
    if (this.n <= 0 || this.i >= this.n) { this.on = false; return 1; }
    const t = (1 - Math.cos((this.i * Math.PI) / this.n)) / 2;
    this.i++;
    return t;
  }
}

/** The extra state of one bg02 layer (object of 0xdc bytes, sub_0040b4d0), or of bg03. */
export class LayerFx {
  constructor(kind = 'bg02') { this.kind = kind; this.reset(); }

  reset() {
    this.um = { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 }; // SetUserMatrix: angles in radians, then a move
    this.umOn = false;       // whether the quads carry that matrix
    this.spin = false;       // SetRenzokuRotateZ: +0x54
    this.spinStep = 0;       // +0x58, radians per frame
    this.angle = 0;          // +0x5c, the spin's running angle
    this.theta = 0;          // the in-plane angle the quads are drawn at
    this.mode = 0;           // SetPictureAnimeMode: +0x60
    this.zoom = new Ease();  // +0x64
    this.fly = new Ease();   // +0x68
    this.to = [1, 1];        // the zoom's far end
    this.resize = null;      // [sx, sy] once a script or a zoom has set the quad size; null = the picture's own factor
    this.zTo = 0;            // mode 3: how far the layer flies
    this.z = 0;
    this.pulse = false;      // mode 4: alpha goes 255 -> 0 -> 255 by 6 a frame
    this.pulseA = 255;
    this.pulseDir = -1;
  }

  /** True while the layer is a flat picture standing where a scene's pictures stand. */
  get plain() {
    return !this.umOn && this.theta === 0 && !this.spin && !this.resize && this.z === 0 && !this.pulse;
  }

  /**
   * True when the layer leaves the picture plane: tilted, or pushed back or forward. Such a layer is behind
   * (or in front of) every flat picture whatever the drawing order. A matrix that only moves or turns the
   * picture in its plane keeps it among the flat ones (Ava039 shifts a picture that way).
   */
  get deep() {
    return this.umOn && (this.um.a !== 0 || this.um.b !== 0 || this.um.f + this.z !== 0);
  }

  /** Mode 999: the layer is neither stepped nor drawn (0x40b356, bg03 0x40bb94). */
  get frozen() { return this.mode === 999; }

  setUserMatrix(a, b, c, d, e, f) {
    this.um = { a: a * DEG, b: b * DEG, c: c * DEG, d, e, f };
    this.umOn = true;
    this.z = 0;              // the matrix is built from these numbers alone: a fly-away's push is gone
  }

  resetUserMatrix() { this.umOn = false; this.z = 0; }
  setSpin(degPerFrame) { this.spin = true; this.spinStep = Math.fround(degPerFrame * DEG); this.angle = 0; }
  resetSpin() { this.spin = false; this.spinStep = 0; this.angle = 0; }
  setRotateZ(deg) { this.theta = Math.fround(deg * DEG); }
  setResize(sx, sy) { this.resize = [sx, sy]; }

  /**
   * A picture was loaded into the layer (sub_0040acd0). A quad that held nothing is set up afresh, losing
   * the matrix and the angle it carried; the size goes back to the picture's own unless a zoom is running.
   */
  onLoad(wasEmpty) {
    if (wasEmpty) { this.umOn = false; this.theta = 0; }
    if (!this.zoom.on) this.resize = null;
  }

  /** SetPictureAnimeMode mode, frames, b, c (sub_0040a8c0). Returns the fade-out step of mode 3, else 0. */
  setAnime(mode, frames, b, c) {
    this.mode = mode | 0;
    this.pulse = false;
    // a new mode stops whatever zoom or fly was running (0x40a8de, 0x40a8e1); what a fly-away had
    // pushed the layer back by stays until the matrix is set again
    this.zoom.stop();
    this.fly.stop();
    if (this.mode === 1 || (this.mode === 4 && this.kind === 'bg02')) {
      this.to = [b, c];
      this.resize = [0, 0];
      this.zoom.start(frames);
      if (this.mode === 4) { this.pulse = true; this.pulseA = 255; this.pulseDir = -1; }
    } else if (this.mode === 2) {
      this.to = [b, c];
      this.resize = [b, c];
      this.zoom.start(frames);
    } else if (this.mode === 3) {
      this.zTo = b;
      this.z = 0;
      this.fly.start(frames);
      return Math.trunc(c);
    }
    return 0;
  }

  /** Once per rendered frame (sub_0040b290 from sub_0040b350). */
  tick() {
    if (this.frozen) return;
    if (this.zoom.on) {
      const t = this.zoom.next();
      const k = this.mode === 2 ? 1 - t : t;
      this.resize = [this.to[0] * k, this.to[1] * k];
    }
    if (this.fly.on) {
      this.z = this.zTo * this.fly.next();
      this.umOn = true;                              // the matrix is rebuilt from the layer's numbers each frame
    }
    if (this.pulse) {
      this.pulseA += 6 * this.pulseDir;
      if (this.pulseA <= 0) { this.pulseA = 0; this.pulseDir = 1; }
      if (this.pulseA >= 255) { this.pulseA = 255; this.pulseDir = -1; }
    }
    if (this.spin) {
      this.theta = this.angle;                       // the first frame of a spin is drawn at 0
      this.angle = Math.fround(this.angle + this.spinStep);
      if (this.angle > TWO_PI) this.angle = Math.fround(this.angle - TWO_PI);
      if (this.angle < -TWO_PI) this.angle = Math.fround(this.angle + TWO_PI);
    }
  }

  /** Size of a quad showing `pic`, in pixels before the camera. */
  quadSize(pic) {
    const r = this.resize || [pic.scale, pic.scale];
    return [pic.w * r[0], pic.h * r[1]];
  }
}

/** View x projection of the original's 2D camera for a window `winH` high (sub_0043e390). */
export function camera(winH) {
  const view = M.lookAt([0, 0, -EYE_Z], [0, 0, 0], [0, 1, 0]);
  const proj = M.perspective(Math.PI / 2, VIEW_W / winH, 0.01, 2000);
  return M.mul(view, proj);
}

/**
 * World matrix of a layer's quad of w x h pixels (sub_0043e5d0), from the layer's anchor (sub_0040b350):
 * a layer that spins is held by its centre in the middle of the picture area, any other by its
 * bottom-left corner at the bottom-left of the picture area. bg02 turns and then moves, bg03 moves and
 * then turns (sub_0040b660).
 */
export function layerWorld(fx, w, h, winH) {
  const band = winH - PIC_H;                    // sub_004329a0: the picture area's bottom edge, from the window's
  const s = EYE_Z / (winH / 2);                 // sub_0043d3f0: world units per pixel
  let x = 0;
  let y = band;
  if (fx.spin) { x = VIEW_W * 0.5; y = band + (PIC_H + 1) * 0.5; }
  let m = M.identity();
  if (fx.theta !== 0) m = M.mul(M.translate(-w / 2, -h / 2, 0), M.rotZ(fx.theta));
  m = M.mul(m, M.translate(x - VIEW_W / 2, y - winH / 2, 0));
  m = M.mul(m, M.scale(s, s, 1));
  if (fx.umOn) {
    const u = fx.um;
    const rot = M.chain(M.rotX(u.a), M.rotY(u.b), M.rotZ(u.c));
    const tr = M.translate(u.d, u.e, u.f + fx.z);
    m = M.mul(m, fx.kind === 'bg03' ? M.mul(tr, rot) : M.mul(rot, tr));
  }
  return m;
}

/** The pictures the title shows in turn, as far as the album has them (.data 0x4efa90). */
export const BG03_NAMES = [
  'c003bg', 'c013', 'c032', 'c056a1', 'c090', 'c110', 'c114', 'c161x1', 'ce015x3',
  'c262', 'ca08', 'cb04', 'cc08', 'cf007', 'c153m', 'cf001', 'c140',
];

// Frames (of 14 ms) before the title asks for another picture when one did not come: about three seconds.
const RETRY_FRAMES = 215;

/**
 * bg03: the framed picture in the middle of the title screen with the copyright line under it. It changes
 * every 360 frames to the next picture of its list that the player has seen (sub_0040b5f0, sub_0040b8a0,
 * sub_0040bb90).
 */
export class Bg03 {
  /** @param newQuad makes one of the stage's quads */
  constructor(newQuad) {
    this.fx = new LayerFx('bg03');
    this.quads = [newQuad(), newQuad()];  // drawn in this order: the picture, then the one fading away over it
    this.state = 0;                       // 0 closed, 3 open, 2 closing
    this.timer = 0;
    this.period = 360;
    this.index = 0;                       // where the list stands; never reset, so it carries on at each visit
    this.stopped = false;                 // nothing of the list has been seen: the first picture stays
    this.copy = null;                     // the copyright line
    this.next = null;                     // { pic } while the next picture is being fetched
    this.retry = 0;                       // frames to wait before asking again, after a picture did not come
  }

  /** The next name of the list the album has (sub_0040b5f0). */
  pick(seen) {
    this.stopped = false;
    for (let k = 0; k < BG03_NAMES.length; k++) {
      const name = BG03_NAMES[this.index];
      this.index = (this.index + 1) % BG03_NAMES.length;
      if (seen(name)) return name;
    }
    this.stopped = true;
    return BG03_NAMES[0];
  }

  open(pic, copy) {
    this.quads[0].reset();
    this.quads[0].pic = pic;
    this.quads[1].release();
    this.quads[1].reset();
    this.copy = copy;
    this.next = null;
    this.retry = 0;
    this.state = 3;
    this.timer = -50;
  }

  /** bg03.close: 51 frames of fading, let go 420 frames later; the copyright line goes at once. */
  close() {
    if (this.state === 0) return;
    for (const q of this.quads) if (q.drawn) q.fadeOut(5);
    this.state = 2;
    this.timer = -60;
  }

  release() {
    for (const q of this.quads) { q.release(); q.reset(); }
    this.copy = null;
    this.next = null;
    this.retry = 0;
    this.state = 0;
  }

  /**
   * The port's: the picture asked for with `holder` did not come (a request that failed). The picture shown
   * stays, and the next of the list is asked for after a pause, so that the title goes on changing.
   */
  missed(holder) {
    if (this.next !== holder) return;
    this.next = null;
    this.retry = RETRY_FRAMES;
  }

  /** The next picture comes in underneath, the old one fades away over it at 2 a frame. */
  change(pic) {
    this.quads.reverse();
    const [front, old] = this.quads;
    front.reset();
    front.pic = pic;
    if (old.drawn) old.fadeOut(2);
  }

  /** Mode 3 of SetPictureAnimeMode: the pictures fade away at `step` a frame. */
  fadeOut(step) {
    for (const q of this.quads) if (q.drawn) q.fadeOut(step);
  }

  get copyDrawn() { return this.state === 3 && !!this.copy && !this.fx.frozen; }

  /**
   * Once per rendered frame.
   * @param wantNext called with a holder when the next picture should be fetched: it sets holder.pic
   */
  tick(wantNext) {
    if (this.state === 0 || this.fx.frozen) return;
    this.fx.tick();
    for (const q of this.quads) q.tick();
    this.timer++;
    if (this.state === 2) {
      if (this.timer >= this.period) this.release();
      return;
    }
    if (this.stopped) return;
    if (this.retry > 0) this.retry--;
    if (!this.next && this.retry === 0 && this.timer >= this.period - 60) {
      this.next = { pic: null };
      if (wantNext) wantNext(this.next);
    }
    if (this.timer >= this.period) {
      if (this.next && this.next.pic) {
        this.change(this.next.pic);
        this.next = null;
        this.timer = 0;
      } else {
        this.timer = this.period;         // the picture is not there yet: wait for it
      }
    }
  }
}

/** The three maker logos of the start script (.data 0x4efad4), 740 x 600 each. */
export const LOGO_NAMES = ['bg02lgga', 'bg02lgcf', 'bg02lggx'];
export const LOGO_AT = { x: 152, w: 740, h: 600 }; // sub_0040c170: left edge 152, centred top to bottom

/**
 * `FSystem 8`: the logos one after the other, 160 frames each, then the screen goes from white to black
 * (sub_0040c980). `FSystem 9` stops it where it is (sub_0040c1b0).
 */
export class MakerLogo {
  constructor(newQuad) {
    this.cur = newQuad();
    this.old = newQuad();   // the logo before, fading away over `cur`
    this.on = false;
    this.pics = [];
    this.t = 0;
    this.idx = 0;
    this.ending = false;
  }

  start(pics) {
    this.pics = pics.filter(Boolean);
    this.on = this.pics.length > 0;
    this.t = 0;
    this.idx = 0;
    this.ending = false;
    this.old.release();
    this.old.reset();
    this.cur.pic = this.pics[0] || null;
    this.cur.fadeIn(5);
  }

  stop() {
    this.on = false;
    this.cur.release();
    this.old.release();
  }

  /** @param clear the stage's clear colour [r, g, b], darkened here at the end */
  tick(clear) {
    if (!this.on) return;
    this.cur.tick();
    this.old.tick();
    if (this.old.mode === 3) { this.old.release(); this.old.reset(); }
    if (this.ending) {
      if (this.cur.mode !== 3) return;
      let left = false;
      for (let i = 0; i < 3; i++) {
        clear[i] = Math.max(0, clear[i] - 10);
        if (clear[i] > 0) left = true;
      }
      if (!left) this.stop();
      return;
    }
    this.t++;
    if (this.t % 160 !== 0) return;
    if (this.idx + 1 < this.pics.length) {
      this.old.pic = this.cur.pic;
      this.old.fadeOut(10);
      this.idx++;
      this.cur.reset();
      this.cur.pic = this.pics[this.idx];
    } else {
      this.cur.fadeOut(5);
      this.ending = true;
    }
  }
}
