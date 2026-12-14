/**
 * Generative background music (WebAudio, no audio files).
 *
 * A gentle marimba-and-pad loop in a major pentatonic key. Two moods:
 *  - "menu": slow and sparse
 *  - "game": brighter, with a soft shaker; speeds up and adds a pulse in the
 *    final seconds via setIntensity(0..1).
 *
 * Kept deliberately quiet under the sound effects. Later, a skin can supply
 * its own MusicTheme (key, tempo, instruments) through the same interface.
 */
export type Mood = "menu" | "game";

interface Theme {
  tempo: Record<Mood, number>;    // beats per minute
  chords: number[][];             // MIDI notes, one chord per bar
  scale: number[];                // MIDI notes for melody arpeggios
}

const ORCHARD: Theme = {
  tempo: { menu: 76, game: 104 },
  // C – G – Am – F (I–V–vi–IV), voiced low and warm
  chords: [[48, 55, 64], [43, 55, 62], [45, 52, 60], [41, 53, 60]],
  scale: [72, 74, 76, 79, 81, 84, 86, 88],
};

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Music {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer = 0;
  private nextTime = 0;
  private step = 0;            // 8th-note counter
  private mood: Mood = "menu";
  private intensity = 0;       // 0..1, rises near the end of a timed game
  private playing = false;
  enabled = true;

  constructor(private theme: Theme = ORCHARD) {
    try { this.enabled = localStorage.getItem("ag.music") !== "0"; } catch { /* ignore */ }
  }

  /** Call from a user gesture (browsers block audio until then). */
  unlock(ac: AudioContext | null) {
    if (!ac || this.ac) return;
    this.ac = ac;
    this.master = ac.createGain();
    this.master.gain.value = 0;
    this.master.connect(ac.destination);
    if (this.enabled) this.play();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try { localStorage.setItem("ag.music", on ? "1" : "0"); } catch { /* ignore */ }
    on ? this.play() : this.stop();
  }

  setMood(m: Mood) {
    if (m === this.mood) return;
    this.mood = m;
    this.intensity = 0;
    this.step = 0;
  }

  setIntensity(x: number) { this.intensity = Math.max(0, Math.min(1, x)); }

  private play() {
    if (!this.ac || !this.master || this.playing || !this.enabled) return;
    this.playing = true;
    const t = this.ac.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0.11, t, 0.6);
    this.nextTime = t + 0.05;
    const tick = () => { this.schedule(); this.timer = window.setTimeout(tick, 50); };
    tick();
  }

  private stop() {
    if (!this.ac || !this.master) return;
    this.playing = false;
    clearTimeout(this.timer);
    this.master.gain.setTargetAtTime(0, this.ac.currentTime, 0.25);
  }

  /** Lookahead scheduler: queue notes ~150ms ahead for glitch-free timing. */
  private schedule() {
    const ac = this.ac!;
    while (this.nextTime < ac.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime);
      const bpm = this.theme.tempo[this.mood] * (1 + this.intensity * 0.18);
      this.nextTime += 60 / bpm / 2; // 8th notes
      this.step++;
    }
  }

  private playStep(step: number, t: number) {
    const bar = Math.floor(step / 8) % this.theme.chords.length;
    const pos = step % 8;
    const chord = this.theme.chords[bar];
    const game = this.mood === "game";

    // Pad: whole chord at the top of each bar.
    if (pos === 0) chord.forEach((n) => this.pad(midi(n), t, 60 / this.theme.tempo[this.mood] * 4));
    // Bass on beats 1 and 3.
    if (pos === 0 || pos === 4) this.pluck(midi(chord[0] - 12), t, 0.5, 0.5, "sine");

    // Marimba arpeggio: sparse in the menu, flowing in game.
    const pattern = game ? [0, 2, 3, 5, 6, 7] : [0, 3, 6];
    if (pattern.includes(pos)) {
      // Pick scale notes that sit on this chord, walking up and down.
      const s = this.theme.scale;
      const idx = (bar * 2 + [0, 2, 1, 3, 2, 4, 3, 5][pos]) % s.length;
      this.pluck(midi(s[idx]), t, game ? 0.16 : 0.12, 0.35, "triangle");
    }

    // Shaker in game; doubles up as time runs out.
    if (game) {
      if (pos % 2 === 1) this.shaker(t, 0.05);
      if (this.intensity > 0.5) this.shaker(t + 60 / this.theme.tempo.game / 4, 0.035);
    }
  }

  private pluck(freq: number, t: number, vol: number, dur: number, type: OscillatorType) {
    const ac = this.ac!;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private pad(freq: number, t: number, dur: number) {
    const ac = this.ac!;
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.value = freq;
    f.type = "lowpass"; f.frequency.value = 700;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.045, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(f).connect(g).connect(this.master!);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private noise: AudioBuffer | null = null;
  private shaker(t: number, vol: number) {
    const ac = this.ac!;
    if (!this.noise) {
      this.noise = ac.createBuffer(1, ac.sampleRate * 0.1, ac.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    src.buffer = this.noise;
    f.type = "highpass"; f.frequency.value = 6000;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t); src.stop(t + 0.08);
  }
}
