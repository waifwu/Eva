const MIDI_TO_TRACK = {
  0: null,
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

export class AudioEngine {
  constructor() {
    this.volumes = { voice: 0.9, bgm: 0.55, se: 0.75 };
    this.bgm = new Audio();
    this.bgm.loop = true;
    this.bgmTrack = null;
    this.bgmScale = 1;
    this.pendingBgm = false;

    this.voice = new Audio();
    this.voiceTrack = null;

    this.se = new Audio();
    this.se.loop = false;
    this.seTrack = null;

    this._fadeTimer = null;
    this._unlocked = false;

    const unlock = () => {
      this._unlocked = true;
      if (this.pendingBgm && this.bgmTrack) {
        this.pendingBgm = false;
        this.bgm.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  setVolumes({ voice, bgm, se }) {
    if (voice !== undefined) this.volumes.voice = Math.max(0, Math.min(1, voice));
    if (bgm !== undefined) this.volumes.bgm = Math.max(0, Math.min(1, bgm));
    if (se !== undefined) this.volumes.se = Math.max(0, Math.min(1, se));
    this.voice.volume = this.volumes.voice;
    this.bgm.volume = Math.max(0, Math.min(1, this.volumes.bgm * this.bgmScale));
    this.se.volume = this.volumes.se;
  }

  setBgmScale(vol0to1000) {
    // Original engine uses 0..1000 where 500 is normal level
    const v = Number(vol0to1000);
    if (!Number.isNaN(v)) {
      this.bgmScale = Math.max(0.15, Math.min(1.2, v / 500));
      this.bgm.volume = Math.max(0, Math.min(1, this.volumes.bgm * this.bgmScale));
    }
  }

  playMidi(trackNum, loop = true) {
    const n = Number.parseInt(trackNum, 10);
    const name = MIDI_TO_TRACK[n];
    if (!name) {
      this.stopBgm();
      return;
    }
    this.playBgm(name, loop, false);
  }

  playBgm(name, loop = true, continueIfSame = false) {
    const key = String(name).trim().toLowerCase();
    if (!key) return;
    if (this._fadeTimer) {
      clearInterval(this._fadeTimer);
      this._fadeTimer = null;
    }
    if (continueIfSame && this.bgmTrack === key && !this.bgm.paused) {
      this.bgm.volume = Math.max(0, Math.min(1, this.volumes.bgm * this.bgmScale));
      return;
    }
    this.bgmTrack = key;
    this.bgm.src = `/api/audio/${encodeURIComponent(key)}?arc=music`;
    this.bgm.loop = loop;
    this.bgm.volume = Math.max(0, Math.min(1, this.volumes.bgm * this.bgmScale));
    this.bgm.play().catch(() => {
      this.pendingBgm = true;
    });
  }

  stopBgm() {
    if (this._fadeTimer) {
      clearInterval(this._fadeTimer);
      this._fadeTimer = null;
    }
    this.pendingBgm = false;
    this.bgm.pause();
    this.bgm.currentTime = 0;
    this.bgmTrack = null;
  }

  fadeOutBgm(ms = 900) {
    if (this._fadeTimer) clearInterval(this._fadeTimer);
    if (!this.bgmTrack || this.bgm.paused) {
      this.stopBgm();
      return;
    }
    const startVol = this.bgm.volume;
    const steps = 15;
    let step = 0;
    this._fadeTimer = setInterval(() => {
      step++;
      const frac = Math.max(0, 1 - step / steps);
      this.bgm.volume = startVol * frac;
      if (step >= steps) {
        this.stopBgm();
      }
    }, Math.max(20, ms / steps));
  }

  playVoice(name) {
    const key = String(name).trim().toLowerCase();
    if (!key) return;
    this.voiceTrack = key;
    this.voice.src = `/api/audio/${encodeURIComponent(key)}`;
    this.voice.volume = this.volumes.voice;
    this.voice.play().catch(() => {});
  }

  stopVoice() {
    this.voice.pause();
    this.voice.currentTime = 0;
    this.voiceTrack = null;
    this._voicePausedByMenu = false;
  }

  setPaused(paused) {
    if (paused) {
      if (this.voiceTrack && !this.voice.paused && !this.voice.ended) {
        this.voice.pause();
        this._voicePausedByMenu = true;
      }
    } else if (this._voicePausedByMenu && this.voiceTrack) {
      this._voicePausedByMenu = false;
      this.voice.play().catch(() => {});
    }
  }

  fadeOutVoice(ms = 500) {
    const startVol = this.voice.volume;
    let step = 0;
    const timer = setInterval(() => {
      step++;
      this.voice.volume = Math.max(0, startVol * (1 - step / 10));
      if (step >= 10) {
        clearInterval(timer);
        this.stopVoice();
        this.voice.volume = this.volumes.voice;
      }
    }, ms / 10);
  }

  /** True while a voice line is still sounding (a line held by the pause menu counts as active). */
  isVoiceActive() {
    if (!this.voiceTrack || this.voice.ended || this.voice.error) return false;
    if (this.voice.paused) return !!this._voicePausedByMenu;
    return true;
  }

  getVoiceTimeMs() {
    if (!this.voiceTrack || this.voice.paused || this.voice.ended || Number.isNaN(this.voice.currentTime)) {
      return null;
    }
    return this.voice.currentTime * 1000;
  }

  playSe(name, loop = false) {
    const key = String(name).trim().toLowerCase();
    if (!key) return;
    if (loop && this.seTrack === key && !this.se.paused) return;
    this.seTrack = key;
    this.se.src = `/api/audio/${encodeURIComponent(key)}?arc=se`;
    this.se.loop = loop;
    this.se.volume = this.volumes.se;
    this.se.play().catch(() => {});
  }

  stopSe() {
    this.se.pause();
    this.se.currentTime = 0;
    this.seTrack = null;
  }

  stopAll() {
    this.stopBgm();
    this.stopVoice();
    this.stopSe();
  }

  exportState() {
    return {
      bgmTrack: this.bgmTrack,
      bgmLoop: this.bgm.loop,
      bgmScale: this.bgmScale,
      seTrack: this.se.loop ? this.seTrack : null,
    };
  }

  importState(st) {
    this.stopAll();
    if (!st) return;
    if (st.bgmScale) this.bgmScale = st.bgmScale;
    if (st.bgmTrack) this.playBgm(st.bgmTrack, st.bgmLoop !== false, false);
    if (st.seTrack) this.playSe(st.seTrack, true);
  }
}
