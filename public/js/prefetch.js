/**
 * Fetches what the script will ask for next while the player reads: the pictures, faces and films of the
 * coming lines, the pictures of the lines themselves, and their sounds. lookahead.js names them, nearest
 * first; this keeps a window of them in flight, two at a time, through the stage's own loader, so that the
 * scene finds them in the cache it reads.
 *
 * The window is worked out again at each line, and moves on each time the scene takes a picture, face or
 * film it holds: scenes that show a run of pictures with no line between them stay a window ahead.
 */
import { lookAhead, needKey } from './lookahead.js';
import { at } from './site.js';

// How many of each the window holds. Decoded pictures and films are large (a picture 1894 x 1024 is about
// 7.5 MB, a film holds all its frames) and count against the stage's budget of 512 MB (decoded-cache.js);
// lines and sounds are small.
export const AHEAD = { picture: 12, film: 2, line: 4, sound: 8 };
const AT_ONCE = 2;  // fetches in flight at once
const WARMED = 256; // sound addresses remembered as fetched

const groupOf = (kind) => (kind === 'img' || kind === 'face' ? 'picture' : kind);

/** A sound's address, as audio.js asks for it. */
export const soundUrl = (name, arc) =>
  at(`/api/audio/${encodeURIComponent(String(name || '').trim().toLowerCase())}${arc ? `?arc=${arc}` : ''}`);

/** A sound is fetched whole into the browser's cache, which the audio element then plays it from. */
async function warmSound(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`audio ${res.status}`);
  await res.arrayBuffer();
}

export class Prefetcher {
  /**
   * stage: prefetch(kind, name, extra) and prefetchLine(url), and its `sprite`. lineUrl(line): the address
   * of a line's picture, or null when the line is shown as text.
   */
  constructor({ vm, stage, lineUrl = () => null, warm = warmSound }) {
    this.vm = vm;
    this.stage = stage;
    this.lineUrl = lineUrl;
    this.warm = warm;
    this.needs = [];
    this.at = new Map(); // need key -> its place in `needs`
    this.from = 0;       // where the window starts
    this.queue = [];
    this.running = 0;
    this.warmed = new Set();
    this.walking = false;
    this.again = false;
    this.planned = false;
    this.gen = 0;
  }

  /** The script has moved on (a line, another script, a loaded game): look ahead again. */
  ahead() {
    if (this.planned) return;
    this.planned = true;
    // after the instruction that asked, once the script has set where it goes on from
    queueMicrotask(() => {
      this.planned = false;
      this._walk();
    });
  }

  /** The scene has asked for a picture, face or film: the window moves on past it. */
  took(kind, name, extra = {}) {
    const i = this.at.get(needKey(kind, name, extra));
    if (i === undefined || i < this.from) return;
    this.from = i + 1;
    this._plan();
  }

  /** Forgets the window: the game has stopped. What is in flight finishes into the caches. */
  clear() {
    this.gen++;
    this.needs = [];
    this.at = new Map();
    this.from = 0;
    this.queue = [];
  }

  async _walk() {
    if (this.walking) {
      this.again = true;
      return;
    }
    this.walking = true;
    const gen = this.gen;
    try {
      const needs = await lookAhead(this.vm, { pendingAnd: this.stage.sprite?.pendingAnd || null });
      if (gen !== this.gen) return;
      this.needs = needs;
      this.at = new Map(needs.map((n, i) => [n.key, i]));
      this.from = 0;
      this._plan();
    } catch (err) {
      console.warn('[prefetch] could not look ahead:', err);
    } finally {
      this.walking = false;
      if (this.again) {
        this.again = false;
        this.ahead();
      }
    }
  }

  /** The window: from `from` on, so many of each group, nearest first. It takes the place of what was waiting. */
  _plan() {
    const left = { ...AHEAD };
    let open = Object.keys(left).length;
    const jobs = [];
    for (let i = this.from; i < this.needs.length && open > 0; i++) {
      const n = this.needs[i];
      const g = groupOf(n.kind);
      if (!(left[g] > 0)) continue;
      if (--left[g] === 0) open--;
      const job = this._job(n);
      if (job) jobs.push(job);
    }
    this.queue = jobs;
    this._pump();
  }

  _job(n) {
    if (n.kind === 'line') {
      const url = this.lineUrl(n.line);
      return url ? () => this.stage.prefetchLine(url) : null;
    }
    if (n.kind === 'sound') {
      const url = soundUrl(n.name, n.arc);
      if (this.warmed.has(url)) return null;
      return () => {
        this.warmed.add(url);
        if (this.warmed.size > WARMED) this.warmed.delete(this.warmed.values().next().value);
        return this.warm(url).catch((err) => {
          this.warmed.delete(url);
          throw err;
        });
      };
    }
    return () => this.stage.prefetch(n.kind, n.name, n.extra);
  }

  _pump() {
    while (this.running < AT_ONCE && this.queue.length) {
      const job = this.queue.shift();
      this.running++;
      Promise.resolve()
        .then(job)
        .catch(() => {}) // the scene asks again for what it needs, and reports what is missing
        .finally(() => {
          this.running--;
          this._pump();
        });
    }
  }
}
