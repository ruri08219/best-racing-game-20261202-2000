// audio.js — synthesized sound only: no audio files, no network.
//
// Engine hum: two detuned oscillators whose pitch follows speed. Skid:
// looped noise through a band-pass filter. Countdown: short beeps.
// Everything is created lazily on the first user gesture, and every call
// is guarded so a browser without audio (or a headless screenshot) never
// breaks the game.

export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.skidGain = null;
    this.muted = false;
  }

  // Call from a click/keydown. Safe to call repeatedly.
  ensure() {
    try {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);

      // Engine: sawtooth + square an octave down.
      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      this.engineOsc2 = ctx.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineOsc2.frequency.value = 28;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      this.engineOsc.connect(engineFilter);
      this.engineOsc2.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc.start();
      this.engineOsc2.start();

      // Skid: white noise loop through a band-pass.
      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1100;
      bp.Q.value = 0.8;
      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0;
      noise.connect(bp);
      bp.connect(this.skidGain);
      this.skidGain.connect(this.master);
      noise.start();
    } catch {
      this.ctx = null;
    }
  }

  // Per-frame: engine pitch from speed, skid level from drift/off-track.
  update(speedRatio, drifting, offTrack, racing) {
    if (!this.ctx || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const rpm = 55 + speedRatio * 190 + (drifting ? 22 : 0);
      this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.06);
      this.engineOsc2.frequency.setTargetAtTime(rpm / 2, t, 0.06);
      this.engineGain.gain.setTargetAtTime(racing ? 0.05 + speedRatio * 0.075 : 0, t, 0.1);
      const skid = drifting || offTrack ? 0.11 : 0;
      this.skidGain.gain.setTargetAtTime(skid, t, 0.08);
    } catch {
      // Audio is decoration; never let it stop the game.
    }
  }

  beep(freq, dur, when = 0) {
    if (!this.ctx || this.muted) return;
    try {
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.28, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.05);
    } catch {
      // Ignore.
    }
  }

  countdownBeep() {
    this.beep(440, 0.16);
  }

  goBeep() {
    this.beep(880, 0.4);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) {
      try {
        this.master.gain.value = this.muted ? 0 : 0.5;
      } catch {
        // Ignore.
      }
    }
    return this.muted;
  }
}
