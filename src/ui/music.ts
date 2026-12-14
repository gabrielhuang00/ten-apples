/**
 * Generative background music (WebAudio, no audio files).
 *
 * One calm 8-bar melody over C – G – Am – F | C – F – G – C that resolves
 * to C every loop. Two moods:
 *  - "menu": slow (76 bpm), just pad, bell melody and a soft bass note.
 *  - "game": faster (112 bpm) with a steady light groove underneath: a
 *    walking bass, kick on 1 and 3, soft snare on 2 and 4, closed hat on
 *    every 8th. setIntensity(0..1) speeds it up and adds a push near the end.
 *
 * Kept deliberately quiet under the sound effects. Later, a skin can supply
 * its own theme (key, tempo, phrase) through the same interface.
 */
export type Mood = "menu" | "game";

type Note = [step: number, midi: number, beats?: number]; // step 0..7 within the bar (8th notes)

interface Theme {
  tempo: Record<Mood, number>;  // beats per minute
  chords: number[][];           // MIDI notes, one chord per bar
  melody: Record<Mood, Note[][]>; // one list of notes per bar
}

/**
 * 8-bar phrase in C major: C – G – Am – F | C – F – G – C.
 * The second half walks home through F → G → C, and the melody lands on
 * a long C on the final bar, so every loop resolves before it repeats.
 */
const ORCHARD: Theme = {
  tempo: { menu: 76, game: 112 },
  chords: [
    [48, 55, 64], [43, 55, 62], [45, 52, 60], [41, 53, 60],
    [48, 55, 64], [41, 53, 60], [43, 55, 62], [48, 55, 64],
  ],
  melody: {
    game: [
      [[0, 76], [4, 79, 1.5], [6, 76]],   // C:  E  G  E
      [[0, 74, 2], [4, 71, 2]],           // G:  D  B
      [[0, 72], [2, 76], [4, 81, 2]],     // Am: C  E  A
      [[0, 77, 2], [4, 72, 2]],           // F:  F  C
      [[0, 76], [2, 74], [4, 72, 2]],     // C:  E  D  C
      [[0, 69, 2], [4, 72, 2]],           // F:  A  C
      [[0, 71], [2, 74], [4, 79, 2]],     // G:  B  D  G   (leading home)
      [[0, 72, 6]],                       // C:  C, held (resolution)
    ],
    menu: [
      [[0, 76, 3]], [[4, 74, 3]], [[0, 72, 2], [4, 76, 2]], [[0, 77, 3]],
      [[0, 76, 2], [4, 74, 2]], [[0, 72, 3]], [[0, 71, 2], [4, 74, 2]], [[0, 72, 7]],
    ],
  },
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

  /**
   * One 8th-note step. The melody is a slow, composed phrase (at most one
   * note per beat, with rests) rather than a running arpeggio, so it sits
   * calmly under play. Percussion is a steady soft tick on the backbeat.
   */
  /**
   * One 8th-note step. The melody is composed (at most one note per beat,
   * with rests) and resolves to the tonic at the end of every 8-bar loop.
   * Percussion is a steady soft tick on the backbeat.
   */
  private playStep(step: number, t: number) {
    const bars = this.theme.chords.length;
    const bar = Math.floor(step / 8) % bars;
    const pos = step % 8;
    const chord = this.theme.chords[bar];
    const game = this.mood === "game";
    const last = bar === bars - 1;
    const beat = 60 / (this.theme.tempo[this.mood] * (1 + this.intensity * 0.18));
    const root = midi(chord[0] - 12);

    // Pad: whole chord at the top of each bar (the ambience). A bit softer in
    // game so the groove has room.
    if (pos === 0) chord.forEach((n) => this.pad(midi(n), t, beat * 4.2, game ? 0.032 : 0.045));

    // Melody: the same calm, resolving phrase in both moods.
    const note = this.theme.melody[this.mood][bar].find(([p]) => p === pos);
    if (note) this.bell(midi(note[1]), t, game ? 0.12 : 0.1, beat * (note[2] ?? 1) + beat * 0.8);

    if (!game) {
      // Menu: just a soft root on beat 1.
      if (pos === 0) this.pluck(root, t, 0.4, beat * (last ? 3.5 : 1.8), "sine");
      return;
    }

    // ---- Game mode: a steady, light groove (no fills, nothing scattered) ----
    // Bass line: root, a syncopated root, the fifth, then the octave. Holds on the final bar.
    if (last) { if (pos === 0) this.pluck(root, t, 0.42, beat * 3.5, "sine"); }
    else {
      if (pos === 0) this.pluck(root, t, 0.42, beat * 1.2, "sine");
      if (pos === 3) this.pluck(root, t, 0.26, beat * 0.45, "sine");
      if (pos === 4) this.pluck(root * 1.5, t, 0.3, beat * 0.9, "sine");
      if (pos === 6) this.pluck(root * 2, t, 0.2, beat * 0.6, "sine");
    }
    // Drums: kick on 1 and 3, soft snare on 2 and 4, closed hat on every 8th.
    if (pos === 0 || pos === 4) this.kick(t, 0.55);
    if (pos === 2 || pos === 6) this.snare(t, 0.07);
    this.shaker(t, pos % 2 === 1 ? 0.03 : 0.018);
    // Final stretch (last ~10 s): an extra kick and an open hat to push it along.
    if (this.intensity > 0.5) {
      if (pos === 6) this.kick(t, 0.4);
      if (pos === 7) this.shaker(t, 0.045, 0.16);
    }
  }

  /** Soft kick: a quick sine pitch drop. */
  private kick(t: number, vol: number) {
    const ac = this.ac!;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + 0.2);
  }

  /** Soft snare: band-passed noise with a short body. */
  private snare(t: number, vol: number) {
    const ac = this.ac!;
    const src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    src.buffer = this.noiseBuffer();
    f.type = "bandpass"; f.frequency.value = 1800; f.Q.value = 0.8;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t); src.stop(t + 0.14);
  }

  /** Soft mallet/bell: gentle attack, long ring, low-passed so it never sounds sharp. */
  private bell(freq: number, t: number, vol: number, dur: number) {
    const ac = this.ac!;
    const f = ac.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 2200;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const [mult, type, lvl] of [[1, "triangle", 1], [2, "sine", 0.25]] as const) {
      const o = ac.createOscillator(), og = ac.createGain();
      o.type = type; o.frequency.value = freq * mult; og.gain.value = lvl;
      o.connect(og).connect(f);
      o.start(t); o.stop(t + dur + 0.05);
    }
    f.connect(g).connect(this.master!);
  }

  private pluck(freq: number, t: number, vol: number, dur: number, type: OscillatorType) {
    const ac = this.ac!;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private pad(freq: number, t: number, dur: number, vol = 0.045) {
    const ac = this.ac!;
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.value = freq;
    f.type = "lowpass"; f.frequency.value = 700;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(f).connect(g).connect(this.master!);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private noise: AudioBuffer | null = null;
  private noiseBuffer(): AudioBuffer {
    const ac = this.ac!;
    if (!this.noise) {
      this.noise = ac.createBuffer(1, ac.sampleRate * 0.25, ac.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  /** Hi-hat/shaker: high-passed noise. `decay` longer = an open hat. */
  private shaker(t: number, vol: number, decay = 0.05) {
    const ac = this.ac!;
    const src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    src.buffer = this.noiseBuffer();
    f.type = "highpass"; f.frequency.value = 7000;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t); src.stop(t + decay + 0.02);
  }
}
