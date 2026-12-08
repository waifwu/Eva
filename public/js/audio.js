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

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
  }

  apply() {
    this.el.volume = clamp(this.slider * (this.volume / 1000) * (this.level / 1000), 0, 1);
  }

  /** Starts a track; resolves once the browser is really playing it (or cannot). */
  play(name, loop, arc = null) {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return Promise.resolve();
    // a play command drops a running fade-out but keeps a fade-in that was asked for first (0x45860d)
    if (!this.fadeIn) this.cancelFade();
    this.track = key;
    this.arc = arc;
    this.loop = !!loop;
    this.blocked = false;
    this.pausedByMenu = false;
    this.el.loop = this.loop;
    this.el.src = `/api/audio/${encodeURIComponent(key)}${arc ? `?arc=${arc}` : ''}`;
    this.apply();
    return new Promise((resolve) => {
      const el = this.el;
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
      el.play().catch(() => {
        if (this.track === key) this.blocked = true;
        done();
      });
    });
  }

  stop() {
    this.cancelFade();
    this.el.pause();
    try { this.el.currentTime = 0; } catch { /* nothing loaded yet */ }
    this.track = null;
    this.blocked = false;
    this.pausedByMenu = false;
  }

  cancelFade() {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    this.fadeTimer = null;
    this.fadeIn = false;
    this.level = 1000;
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
      this.apply();
      if (this.level >= 1000) this.cancelFade();
    }, SEGMENT_MS);
  }

  startFadeOut() {
    this.cancelFade();
    if (!this.isActive()) {
      this.stop();
      return;
    }
    this.fadeTimer = setInterval(() => {
      if (this.pausedByMenu) return;
      this.level = Math.max(0, this.level - FADE_OUT_STEP);
      this.apply();
      if (this.level <= 0) this.stop(); // the channel stops itself once silent
    }, SEGMENT_MS);
  }

  /** A track is loaded and has not run out (a track held by the pause menu or by the autoplay block counts). */
  isActive() {
    if (!this.track || this.el.error) return false;
    if (this.el.ended) return false;
    if (this.el.paused) return this.pausedByMenu || this.blocked;
    return true;
  }

  setPaused(paused) {
    if (paused) {
      if (this.track && !this.el.paused && !this.el.ended) {
        this.el.pause();
        this.pausedByMenu = true;
      }
    } else if (this.pausedByMenu) {
      this.pausedByMenu = false;
      if (this.track) this.el.play().catch(() => {});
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
      for (const ch of Object.values(this.channels)) {
        if (ch.blocked && ch.track) {
          ch.blocked = false;
          ch.el.play().catch(() => { ch.blocked = true; });
        }
      }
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
      // looping sounds are picked up again; a one-shot is not replayed
      loops: { voice: loopOf(this.voice), se1: loopOf(this.se1), se2: loopOf(this.se2) },
    };
  }

  importState(st, sceneStem = '') {
    this.stopAll();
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
