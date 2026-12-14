/**
 * Sound + haptics. Synthesised with WebAudio so there are no asset files yet;
 * a skin can later provide its own sound pack through this same interface.
 */
export class Feedback {
  private ac: AudioContext | null = null;
  muted = false;

  constructor() {
    try { this.muted = localStorage.getItem("ag.muted") === "1"; } catch { /* ignore */ }
  }

  setMuted(m: boolean) {
    this.muted = m;
    try { localStorage.setItem("ag.muted", m ? "1" : "0"); } catch { /* ignore */ }
  }

  /** Must be called from a user gesture once (browsers block autoplay). Returns the shared context. */
  unlock(): AudioContext | null {
    if (!this.ac) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (Ctor) this.ac = new Ctor();
    }
    this.ac?.resume?.();
    return this.ac;
  }

  /** Bright pop; pitch climbs with streak so fast play sounds rewarding. */
  clear(count: number, streak: number) {
    this.vibrate(12);
    const base = 520 * Math.pow(1.06, Math.min(streak, 12));
    this.tone(base, 0.09, "triangle", 0.22);
    if (count >= 3) setTimeout(() => this.tone(base * 1.5, 0.08, "triangle", 0.16), 55);
  }

  miss() { this.tone(170, 0.1, "sine", 0.12); }

  tick() { this.tone(880, 0.03, "square", 0.04); }

  end() {
    [660, 520, 390].forEach((f, i) => setTimeout(() => this.tone(f, 0.14, "triangle", 0.18), i * 110));
  }

  private vibrate(ms: number) {
    if (this.muted) return;
    try { navigator.vibrate?.(ms); } catch { /* ignore */ }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number) {
    if (this.muted || !this.ac) return;
    const t = this.ac.currentTime;
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.25, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ac.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
}
