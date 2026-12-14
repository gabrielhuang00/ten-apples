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

  /**
   * One 8th-note step. The melody is a slow, composed phrase (at most one
   * note per beat, with rests) rather than a running arpeggio, so it sits
   * calmly under play. Percussion is a steady soft tick on the backbeat.
   */
  private playStep(step: number, t: number) {
    const bars = this.theme.chords.length;
    const barIdx = Math.floor(step / 8);
    const bar = barIdx % bars;
    const pos = step % 8;
    const chord = this.theme.chords[bar];
    const game = this.mood === "game";
    const beat = 60 / (this.theme.tempo[this.mood] * (1 + this.intensity * 0.18));

    // Pad: whole chord at the top of each bar (the ambience).
    if (pos === 0) chord.forEach((n) => this.pad(midi(n), t, beat * 8));
    // Bass: root on beat 1 (and a softer fifth on beat 3 in game).
    if (pos === 0) this.pluck(midi(chord[0] - 12), t, 0.4, beat * 1.8, "sine");
    if (game && pos === 4) this.pluck(midi(chord[0] - 5), t, 0.22, beat * 1.4, "sine");

    // Melody: a 4-bar phrase of chord tones, one note per beat at most.
    // [step in bar, index into scale]. Menu uses fewer notes than game.
    const PHRASE_GAME = [
      [[0, 2], [4, 3], [6, 4]],
      [[0, 1], [4, 0]],
      [[0, 2], [2, 3], [4, 2]],
      [[0, 0], [4, 1]],
    ];
    const PHRASE_MENU = [[[0, 2]], [[4, 1]], [[0, 2], [4, 3]], [[0, 0]]];
    const phrase = (game ? PHRASE_GAME : PHRASE_MENU)[barIdx % 4];
    const note = phrase.find(([p]) => p === pos);
    if (note) {
      // Every other pass through the phrase, lift it up a step for variety.
      const lift = Math.floor(barIdx / 4) % 2;
      const sc = this.theme.scale;
      this.bell(midi(sc[(note[1] + lift + bar) % sc.length]), t, game ? 0.13 : 0.1, beat * 2.2);
    }

    // Percussion (game only): soft tick on beats 2 and 4; on every beat near the end.
    if (game && (pos === 2 || pos === 6 || (this.intensity > 0.5 && pos % 2 === 0))) {
      this.shaker(t, 0.035);
    }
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
