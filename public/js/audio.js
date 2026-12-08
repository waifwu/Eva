// Sound model of the original engine (mana01.exe, sound manager at 0x502060): four independent channels.
//   voice - voice.* and %sound.* (a looping %sound.playrepeat ambient lives here too)
//   se1, se2 - se1.* / se2.*
//   music - music.* and %midi.*
// Playing on a channel replaces what that channel was playing. Channel volume is 0..1000, linear, and stays
// until changed. Fades have a fixed length and never hold the script.

const MIDI_TO_TRACK = {
  1: 'as',      // ASUKA STRIKES!
  2: 'db',      // DECISIVE BATTLE
  3: 'tbst',    // THE BEAST
  4: 'mtw4',    // MAKING TIME, WAITING FOR DEATH
  5: 'bfit',    // BAREFOOT IN THE PARK
  6: 'amwt',    // A Moment When Tension Breaks
  7: 'ssdt',    // She said, "Don't make others suffer..."
  8: 'wifp',    // When I Find Peace of Mind
  10: 'samisi', // Fujiwara's Lonely Track
};

// Scenes that restart their music after a save is loaded when the save holds none (0x41e4d0).
const SCENE_DEFAULT_MIDI = { game01: 5, game02: 5, game04: 5, game07: 6, game19b: 6, game19c: 6 };

// The engine streams 44.1 kHz audio in segments of 3072 frames and moves a fade one step per segment.
const SEGMENT_MS = (3072 / 44100) * 1000;
const FADE_IN_STEP = 50;   // 0 -> 1000 in 20 segments, about 1.39 s (0x4585d5)
const FADE_OUT_STEP = 80;  // 1000 -> 0 in 13 segments, about 0.91 s (0x4585fd)
const START_TIMEOUT_MS = 2500;

// The port's own, for a clean sound in a browser. A sound that is cut off mid-wave pops, and a level that
// jumps crackles, so a channel closes over a few milliseconds before a cut and its level glides.
const GATE_S = 0.005;      // how long a channel takes to close before a cut, and to open after a hold
const GATE_POLL_MS = 3;    // how often a waiting cut looks whether the channel has closed
const SMOOTH_S = 0.015;    // a level change glides over this long
const LOOP_CACHE = 12;     // decoded looping sounds kept ready (they are short and come back often)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const urlOf = (key, arc) => `/api/audio/${encodeURIComponent(key)}${arc ? `?arc=${arc}` : ''}`;

// One Web Audio context carries all four channels; without one the channels play straight from their elements.
let ctx = null;
let ctxTried = false;
function audioContext() {
  if (!ctxTried) {
    ctxTried = true;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    try { ctx = Ctor ? new Ctor({ latencyHint: 'playback' }) : null; } catch { ctx = null; }
  }
  return ctx;
}

// The context renders sound a block at a time, and a change asked for inside the block being rendered
// arrives as a jump. Every change is therefore set this far ahead.
const lead = () => Math.max(ctx.baseLatency || 0, 0.006) + 0.004;

/** One gain that never jumps while it can be heard: every change starts from where the gain will be by then. */
class Fader {
  constructor(node) {
    this.p = node.gain;
    this.v0 = node.gain.value; // the change under way (or the last one): v0 at t0 to v1 at t1, held before t0
    this.v1 = this.v0;
    this.t0 = 0;
    this.t1 = 0;
  }

  at(t) {
    if (t >= this.t1) return this.v1;
    if (t <= this.t0) return this.v0;
    return this.v0 + ((this.v1 - this.v0) * (t - this.t0)) / (this.t1 - this.t0);
  }

  /** Goes to `v` over `glide` seconds; returns the context time at which the change begins. */
  to(v, glide = 0) {
    const p = this.p;
    const start = ctx.currentTime + lead();
    const from = this.at(start);
    p.cancelScheduledValues(start);
    if (this.t1 > start && this.t0 < start) p.linearRampToValueAtTime(from, start); // the glide under way, cut short
    else p.setValueAtTime(from, start);
    if (glide > 0) p.linearRampToValueAtTime(v, start + glide);
    else p.setValueAtTime(v, start);
    this.v0 = from;
    this.t0 = start;
    this.v1 = v;
    this.t1 = start + glide;
    return start;
  }
}

// A looping sound plays from memory: an <audio> element leaves a gap each time it starts over.
const loopBuffers = new Map(); // url -> Promise<AudioBuffer>
function loadLoop(url) {
  let p = loopBuffers.get(url);
  if (p) {
    loopBuffers.delete(url); // most recently used last
  } else {
    p = fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`audio ${r.status}`); return r.arrayBuffer(); })
      .then((bytes) => ctx.decodeAudioData(bytes));
    p.catch(() => loopBuffers.delete(url));
    if (loopBuffers.size >= LOOP_CACHE) loopBuffers.delete(loopBuffers.keys().next().value);
  }
  loopBuffers.set(url, p);
  return p;
}

class Channel {
  constructor(group) {
    this.group = group; // which of the port's volume sliders applies: 'voice' | 'se' | 'bgm'
    this.el = new Audio();
    this.track = null;
    this.arc = null;
    this.loop = false;
    this.volume = 1000;  // script volume, 0..1000
    this.level = 1000;   // fade level, 0..1000
    this.slider = 1;     // user slider, 0..1
    this.fadeIn = false; // a fade-in is running or waiting for the next play
    this.fadeTimer = null;
    this.blocked = false;      // the browser refused to start playback before a user gesture
    this.pausedByMenu = false;
    this.heldByClick = false;  // the port's Click pacing holds the voice until the click
    this.gen = 0;         // goes up with every play and stop; what an older one started is dropped
    this.starting = false; // asked to play, the browser has not been told yet
    this.mix = undefined;  // GainNode the channel's sounds feed, holding its level; null without Web Audio
    this.fade = null;      // Fader of that level
    this.gate = null;      // Fader of the gain behind it, which closes around a cut
    this.shut = false;     // the gate was closed and has not been told to open
    this.openAt = 0;       // context time at which the gate is open again
    this.pending = null;   // the cut waiting for the gate to close
    this.buffered = false; // the track is a loop played from memory
    this.loopBuf = null;
    this.loopSrc = null;
    this.loopAt = 0;       // context time the loop source started
    this.loopOffset = 0;   // where in the loop it started, in seconds
  }

  /** Routes the element through the channel's level and gate, once. */
  wire() {
    if (this.mix !== undefined) return;
    this.mix = null;
    const c = audioContext();
    if (!c) return;
    try {
      const node = c.createMediaElementSource(this.el);
      const mix = c.createGain();
      const gate = c.createGain();
      node.connect(mix);
      mix.connect(gate);
      gate.connect(c.destination);
      this.mix = mix;
      this.fade = new Fader(mix);
      this.gate = new Fader(gate);
      this.el.volume = 1;
      this.apply(0);
    } catch {
      this.mix = null;
      this.fade = null;
      this.gate = null;
    }
  }

  apply(glide = SMOOTH_S) {
    const v = clamp(this.slider * (this.volume / 1000) * (this.level / 1000), 0, 1);
    if (this.fade) this.fade.to(v, glide);
    else this.el.volume = v;
  }

  /** Something of this channel is coming out of the speakers right now. */
  sounding() {
    if (this.loopSrc) return true;
    return !this.el.paused && !this.el.ended && this.el.readyState > 2;
  }

  /** Runs `swap` once the channel is silent: at once when nothing sounds, else after the gate has closed. */
  whenQuiet(swap, dropped = null) {
    if (this.pending) {
      // the gate is closing already; only the last thing asked for happens
      if (this.pending.dropped) this.pending.dropped();
      this.pending.swap = swap;
      this.pending.dropped = dropped;
      return;
    }
    if (!this.gate || !this.sounding()) {
      swap();
      return;
    }
    const closed = this.gate.to(0, GATE_S) + GATE_S;
    this.shut = true;
    const p = { swap, dropped, timer: null };
    this.pending = p;
    // The cut may come only once the context has rendered the close; its clock moves a block at a time.
    const check = () => {
      if (ctx.currentTime >= closed || ctx.state !== 'running') this.flush();
      else p.timer = setTimeout(check, GATE_POLL_MS);
    };
    p.timer = setTimeout(check, (closed - ctx.currentTime) * 1000);
  }

  flush() {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.swap();
  }

  /** Opens a closed gate, over `glide` seconds. */
  open(glide = 0) {
    if (!this.gate || !this.shut) return;
    this.shut = false;
    this.openAt = this.gate.to(1, glide);
  }

  /** Silences whatever the channel has, for good. */
  clear() {
    this.el.pause();
    this.dropLoopSource();
    this.loopBuf = null;
    this.buffered = false;
    this.open();
  }

  dropLoopSource() {
    const src = this.loopSrc;
    if (!src) return;
    this.loopSrc = null;
    try { src.stop(); } catch { /* not started */ }
    src.disconnect();
  }

  /** Starts a track; resolves once the browser is really playing it (or cannot). */
  play(name, loop, arc = null, from = 0) {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return Promise.resolve();
    // a play command drops a running fade-out but keeps a fade-in that was asked for first (0x45860d)
    if (!this.fadeIn) this.dropFade();
    this.wire();
    const gen = ++this.gen;
    this.track = key;
    this.arc = arc;
    this.loop = !!loop;
    this.blocked = false;
    this.pausedByMenu = false;
    this.heldByClick = false;
    this.starting = true;
    const url = urlOf(key, arc);
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, START_TIMEOUT_MS + 100);
      const done = () => { clearTimeout(timer); resolve(); };
      this.whenQuiet(() => {
        this.starting = false;
        this.clear();
        this.apply(0);
        const fromMemory = this.loop && this.mix && this.group !== 'bgm';
        (fromMemory ? this.startLoop(url, gen) : this.startElement(url, gen, from)).then(done, done);
      }, done);
    });
  }

  startElement(url, gen, from = 0) {
    const el = this.el;
    el.loop = this.loop;
    el.src = url;
    // set before the track has loaded, this is where it starts
    if (from > 0) {
      try { el.currentTime = from; } catch { /* plays from the start */ }
    }
    return new Promise((resolve) => {
      let timer = null;
      const done = () => {
        el.removeEventListener('playing', done);
        el.removeEventListener('error', done);
        clearTimeout(timer);
        resolve();
      };
      el.addEventListener('playing', done);
      el.addEventListener('error', done);
      timer = setTimeout(done, START_TIMEOUT_MS);
      const go = () => el.play().catch((err) => {
        // a pause that overtakes the start rejects too; only a refusal means "blocked"
        if (gen === this.gen && err && err.name === 'NotAllowedError') this.blocked = true;
        done();
      });
      if (!this.mix || ctx.state === 'running') {
        go();
        return;
      }
      // Into a context the browser has not let start, the track would run unheard: hold it like a refused start.
      this.blocked = true;
      ctx.resume().then(() => {
        if (gen === this.gen && this.blocked) {
          this.blocked = false;
          go();
        } else {
          done();
        }
      }, done);
    });
  }

  startLoop(url, gen) {
    this.buffered = true;
    this.loopOffset = 0;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return loadLoop(url).then((buf) => {
      if (gen !== this.gen) return undefined;
      this.loopBuf = buf;
      if (!this.pausedByMenu) this.spin();
      return undefined;
    }, () => {
      if (gen !== this.gen) return undefined;
      this.buffered = false; // could not be decoded: let the element loop it
      return this.startElement(url, gen);
    });
  }

  spin() {
    const src = ctx.createBufferSource();
    src.buffer = this.loopBuf;
    src.loop = true;
    src.connect(this.mix);
    // not before the gate is open and the level set
    this.loopAt = Math.max(ctx.currentTime + lead(), this.openAt);
    src.start(this.loopAt, this.loopOffset);
    this.loopSrc = src;
  }

  stop() {
    this.dropFade();
    this.gen += 1;
    this.track = null;
    this.blocked = false;
    this.pausedByMenu = false;
    this.heldByClick = false;
    this.starting = false;
    this.whenQuiet(() => {
      this.clear();
      try { this.el.currentTime = 0; } catch { /* nothing loaded yet */ }
      this.apply(0);
    });
  }

  /** Ends a fade without touching what is heard; the caller sets the level when the channel is silent. */
  dropFade() {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    this.fadeTimer = null;
    this.fadeIn = false;
    this.level = 1000;
  }

  cancelFade() {
    this.dropFade();
    this.apply();
  }

  startFadeIn() {
    this.cancelFade();
    this.fadeIn = true;
    this.level = 0;
    this.apply();
    this.fadeTimer = setInterval(() => {
      if (!this.isActive()) return; // waits for the play that follows
      this.level = Math.min(1000, this.level + FADE_IN_STEP);
      this.apply(SEGMENT_MS / 1000);
      if (this.level >= 1000) this.dropFade();
    }, SEGMENT_MS);
  }

  startFadeOut() {
    this.cancelFade();
    if (!this.isActive()) {
      this.stop();
      return;
    }
    this.fadeTimer = setInterval(() => {
      if (this.pausedByMenu || this.heldByClick) return;
      this.level = Math.max(0, this.level - FADE_OUT_STEP);
      this.apply(SEGMENT_MS / 1000);
      if (this.level <= 0) this.stop(); // the channel stops itself once silent
    }, SEGMENT_MS);
  }

  /** A track is loaded and has not run out (a track held by the pause menu or by the autoplay block counts). */
  isActive() {
    if (!this.track) return false;
    if (this.starting || this.buffered) return true;
    if (this.el.error) return false;
    if (this.el.ended) return false;
    if (this.el.paused) return this.pausedByMenu || this.heldByClick || this.blocked;
    return true;
  }

  /**
   * The port's Click pacing: holds a one-shot track while the script waits for a click, and lets it go
   * again. A pause menu opened meanwhile keeps it held when it closes.
   */
  hold(on) {
    if (on) {
      if (!this.track || this.loop || this.heldByClick) return;
      this.flush();
      if (!this.pausedByMenu && (this.el.paused || this.el.ended)) return;
      this.heldByClick = true;
      if (this.pausedByMenu) return;
      // the script's clock stopped now; the track goes on for the few ms its gate takes to close, so it is
      // put back to here, or every held line would leave the voice that much ahead of the text
      const at = this.el.currentTime;
      const gen = this.gen;
      this.whenQuiet(() => {
        this.el.pause();
        if (gen === this.gen && this.heldByClick) {
          try { this.el.currentTime = at; } catch { /* not seekable */ }
        }
      });
    } else if (this.heldByClick) {
      this.heldByClick = false;
      this.flush();
      if (!this.track || this.pausedByMenu) return;
      this.el.play().then(() => this.open(GATE_S), () => {});
    }
  }

  /** Moves a one-shot track `seconds` further on (Click pacing: a click before the line has run out). */
  skip(seconds) {
    if (!this.track || this.loop || this.buffered || !(seconds > 0)) return;
    this.flush();
    if (this.el.ended) return;
    const gen = this.gen;
    const wasHeard = this.sounding();
    this.whenQuiet(() => {
      if (gen !== this.gen) return;
      const end = Number.isFinite(this.el.duration) ? this.el.duration : Infinity;
      try { this.el.currentTime = Math.min(end, this.el.currentTime + seconds); } catch { /* not seekable yet */ }
      // the gate closed around the jump; it opens once the new spot plays
      if (wasHeard) this.el.addEventListener('seeked', () => this.open(GATE_S), { once: true });
    });
  }

  setPaused(paused) {
    if (paused) {
      if (!this.track || this.pausedByMenu) return;
      this.flush();
      if (!this.buffered && (this.el.paused || this.el.ended)) return;
      this.pausedByMenu = true;
      this.whenQuiet(() => {
        if (this.loopSrc) {
          const played = Math.max(0, ctx.currentTime - this.loopAt);
          this.loopOffset = (this.loopOffset + played) % this.loopBuf.duration;
          this.dropLoopSource();
        }
        this.el.pause();
      });
    } else if (this.pausedByMenu) {
      this.pausedByMenu = false;
      this.flush();
      if (!this.track || this.heldByClick) return;
      // picked up mid-wave, so the gate opens over a few milliseconds
      if (this.buffered) {
        this.open(GATE_S);
        if (this.loopBuf) this.spin();
      } else {
        this.el.play().then(() => this.open(GATE_S), () => {});
      }
    }
  }
}

export class AudioEngine {
  constructor() {
    this.sliders = { voice: 1, bgm: 1, se: 1 };
    this.voice = new Channel('voice');
    this.se1 = new Channel('se');
    this.se2 = new Channel('se');
    this.music = new Channel('bgm');
    this.channels = { voice: this.voice, se1: this.se1, se2: this.se2, music: this.music };
    // The original's start-up script sets `music.volume 500` before any scene runs.
    this.music.volume = 500;
    this.music.apply();

    const unlock = () => {
      const retry = () => {
        for (const ch of Object.values(this.channels)) {
          if (ch.blocked && ch.track) {
            ch.blocked = false;
            ch.el.play().catch(() => { ch.blocked = true; });
          }
        }
      };
      const c = audioContext(); // made inside a user gesture, so the browser lets it run
      if (c && c.state !== 'running') c.resume().then(retry, () => {});
      else retry();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  /** The port's own volume sliders (0..1); they scale the channels and are not part of the scripts. */
  setVolumes({ voice, bgm, se }) {
    if (voice !== undefined) this.sliders.voice = clamp(voice, 0, 1);
    if (bgm !== undefined) this.sliders.bgm = clamp(bgm, 0, 1);
    if (se !== undefined) this.sliders.se = clamp(se, 0, 1);
    for (const ch of Object.values(this.channels)) {
      ch.slider = this.sliders[ch.group];
      ch.apply();
    }
  }

  channel(name) {
    return this.channels[name] || null;
  }

  // ---- script commands ----

  /** `X.play NAME,loop` */
  play(chName, name, loop = false, arc = null) {
    const ch = this.channel(chName);
    if (!ch || !name) return Promise.resolve();
    return ch.play(name, loop, arc ?? (chName === 'music' ? 'music' : chName === 'voice' ? null : 'se'));
  }

  stop(chName) {
    this.channel(chName)?.stop();
  }

  fadeOut(chName) {
    this.channel(chName)?.startFadeOut();
  }

  fadeIn(chName) {
    this.channel(chName)?.startFadeIn();
  }

  /** `X.volume N`, N in 0..1000 */
  setVolume(chName, n) {
    const ch = this.channel(chName);
    const v = Number(n);
    if (!ch || Number.isNaN(v)) return;
    ch.volume = clamp(Math.trunc(v), 0, 1000);
    ch.apply();
  }

  /** `X.default` */
  setDefault(chName) {
    this.setVolume(chName, 1000);
  }

  /** `%midi.play K` plays once, `%midi.playrepeat K` loops; `%midi.play 0` stops the music. */
  playMidi(trackNum, loop) {
    const n = Number.parseInt(trackNum, 10);
    if (n === 0 && !loop) {
      this.music.stop();
      return Promise.resolve();
    }
    const name = MIDI_TO_TRACK[n];
    if (!name) return Promise.resolve();
    return this.music.play(name, loop, 'music');
  }

  /** `music.continue NAME,loop`: leaves the music alone when NAME is already playing. */
  continueMusic(name, loop) {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return Promise.resolve();
    if (this.music.track === key && this.music.isActive()) return Promise.resolve();
    return this.music.play(key, loop, 'music');
  }

  /** `sound.StopAndDefault` */
  stopAndDefault() {
    for (const name of ['music', 'se1', 'se2', 'voice']) {
      this.channels[name].stop();
      this.setDefault(name);
    }
  }

  isVoiceActive() {
    return this.voice.isActive();
  }

  /** True while the voice channel plays something that ends on its own (a looping ambient never does). */
  isVoiceLooping() {
    return this.voice.isActive() && this.voice.loop;
  }

  // ---- used by the port's own UI ----

  /** Click pacing: holds the voice while a line waits for the click (false lets it go on). */
  holdVoice(on) {
    this.voice.hold(on);
  }

  /** Click pacing: a click before the line ran out moves the voice on by the same time as the stopwatch. */
  skipVoice(seconds) {
    this.voice.skip(seconds);
  }

  /** The run ended during a held line: the hold is forgotten and the voice stays silent. */
  dropVoiceHold() {
    this.voice.heldByClick = false;
  }

  playBgm(name, loop = true, continueIfSame = false) {
    if (continueIfSame) return this.continueMusic(name, loop);
    return this.music.play(name, loop, 'music');
  }

  stopAll() {
    for (const ch of Object.values(this.channels)) ch.stop();
  }

  /** The pause menu holds everything but the music. */
  setPaused(paused) {
    this.voice.setPaused(paused);
    this.se1.setPaused(paused);
    this.se2.setPaused(paused);
  }

  exportState() {
    const loopOf = (ch) => (ch.track && ch.loop && ch.isActive() ? { track: ch.track, arc: ch.arc } : null);
    return {
      v: 2,
      music: this.music.track && this.music.isActive() ? { track: this.music.track } : null,
      volumes: { music: this.music.volume, voice: this.voice.volume, se1: this.se1.volume, se2: this.se2.volume },
      // looping sounds are picked up again
      loops: { voice: loopOf(this.voice), se1: loopOf(this.se1), se2: loopOf(this.se2) },
      // a scene's voice recording, which its lines are timed against, comes back where it was
      voice: this.voice.track && !this.voice.loop && this.voice.isActive()
        ? { track: this.voice.track, arc: this.voice.arc, at: this.voice.el.currentTime || 0 }
        : null,
    };
  }

  /**
   * Puts a quick save's sound back. `guess` is the scene's voice the script says should be running, for a
   * save from before saves kept the voice. Resolves, once the voice is playing, to how far it has moved on
   * from where it was asked to start (in seconds), so the scene's clock can be set to match; to null when
   * there is no voice to put back.
   */
  importState(st, sceneStem = '', guess = null) {
    this.stopAll();
    const v = st && st.v === 2 && 'voice' in st ? st.voice : guess;
    let voiceReady = Promise.resolve(null);
    if (v?.track && v.at >= 0) {
      voiceReady = this.voice.play(v.track, false, v.arc || null, v.at).then(() => {
        const el = this.voice.el;
        return this.voice.track === v.track && !el.paused ? Math.max(0, el.currentTime - v.at) : 0;
      });
    }
    this._importRest(st, sceneStem);
    return voiceReady;
  }

  _importRest(st, sceneStem) {
    if (!st) return;
    if (st.v === 2) {
      for (const [name, v] of Object.entries(st.volumes || {})) this.setVolume(name, v);
      for (const [name, lp] of Object.entries(st.loops || {})) {
        if (lp?.track) this.channel(name)?.play(lp.track, true, lp.arc || null);
      }
    } else {
      // saves from before the four-channel model: bgmScale was volume/500, one looping effect
      if (st.bgmScale) this.setVolume('music', Math.round(st.bgmScale * 500));
      if (st.seTrack) this.se1.play(st.seTrack, true, 'se');
    }
    // A loaded save restarts its music looping; a save without music falls back to the scene's own track.
    const saved = st.v === 2 ? st.music?.track : st.bgmTrack;
    if (saved) {
      this.music.play(saved, true, 'music');
    } else {
      const midi = SCENE_DEFAULT_MIDI[String(sceneStem || '').toLowerCase()];
      if (midi) this.playMidi(midi, true);
    }
  }
}
