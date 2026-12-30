"""Builds a finished 1080x1920 short from a computer-played Fruitbox replay.
   python3 marketing/make_video.py solve  <seed> <out.mp4> [--hook "..."]
   python3 marketing/make_video.py puzzle <seed> <out.mp4> [--apples 5] [--hook "..."]
   python3 marketing/make_video.py pause  <seed> <out.mp4> [--hook "..."]
Needs: npm run build:single (the renderer loads dist-single/index.html), ffmpeg, playwright, Lilita One font."""
import json, os, subprocess, sys, shutil, random, argparse, wave
import numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
FPS, SR = 30, 48000
TOP, BOT = 360, 240              # bands above/below the 1080x1320 board render

def sh(*a, **k): return subprocess.run(a, check=True, **k)
def bot(*args):
    out = subprocess.run(["npx", "tsx", f"{HERE}/bot.mts", *map(str, args)], check=True, capture_output=True, text=True, cwd=ROOT).stdout
    return json.loads(out.strip().splitlines()[-1])

# ---------------------------------------------------------------- audio
def env(n, a=0.004, d=0.09):
    t = np.arange(n) / SR; return np.minimum(1, t / a) * np.exp(-t / d)
def pop(freq, dur=0.16):
    n = int(SR * dur); t = np.arange(n) / SR
    f = freq * (1 + 0.5 * np.minimum(1, t / 0.03))            # quick upward chirp
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n) * 0.5 + np.sin(4 * np.pi * np.cumsum(f) / SR) * env(n, d=0.04) * 0.15)
def tick(dur=0.05):
    n = int(SR * dur); rng = np.random.default_rng(1)
    return (rng.standard_normal(n) * 0.25 + np.sin(2 * np.pi * 1900 * np.arange(n) / SR) * 0.35) * env(n, a=0.001, d=0.012)
def chime():
    out = np.zeros(int(SR * 1.2))
    for i, f in enumerate([784, 988, 1175, 1568]):
        s = int(i * 0.07 * SR); n = len(out) - s
        out[s:] += np.sin(2 * np.pi * f * np.arange(n) / SR) * env(n, d=0.35) * 0.22
    return out
def pad(total, bpm=84):
    # C - G - Am - F, soft sine triads, one chord per bar
    chords = [[261.6, 329.6, 392.0], [196.0, 246.9, 293.7], [220.0, 261.6, 329.6], [174.6, 220.0, 261.6]]
    bar = 4 * 60 / bpm; out = np.zeros(int(SR * total)); n = int(SR * bar)
    for k in range(int(total / bar) + 1):
        s = k * n
        if s >= len(out): break
        seg = np.zeros(n); t = np.arange(n) / SR
        for f in chords[k % 4]: seg += np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)
        seg *= np.minimum(1, t / 0.4) * np.minimum(1, (bar - t) / 0.4) * 0.035
        e = min(len(out), s + n); out[s:e] += seg[: e - s]
    return out
def mix_at(buf, clip, t):
    s = int(t * SR); e = min(len(buf), s + len(clip))
    if s < len(buf): buf[s:e] += clip[: e - s]
def write_wav(path, buf):
    buf = buf / max(1.0, np.abs(buf).max() / 0.9)
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((buf * 32767).astype(np.int16).tobytes())

PENTA = [523.3, 587.3, 659.3, 784.0, 880.0, 1046.5, 1174.7, 1318.5]

# ---------------------------------------------------------------- captions (ASS)
def ts(t): return f"{int(t//3600)}:{int(t%3600//60):02d}:{t%60:05.2f}"
def ass(events, path):
    head = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Hook,Lilita One,78,&H00FFFFFF,&H00FFFFFF,&H00101810,&H80000000,0,0,0,0,100,100,1,0,1,7,3,5,70,70,0,1
Style: Sub,Lilita One,52,&H0060D7FF,&H00FFFFFF,&H00101810,&H80000000,0,0,0,0,100,100,1,0,1,5,2,5,70,70,0,1
Style: Big,Lilita One,170,&H00FFFFFF,&H00FFFFFF,&H00101810,&H80000000,0,0,0,0,100,100,2,0,1,10,4,5,60,60,0,1
Style: Card,Lilita One,110,&H00FFFFFF,&H00FFFFFF,&H001E2AD4,&H80000000,0,0,0,0,100,100,1,0,3,28,0,5,60,60,0,1
Style: Card2,Lilita One,56,&H00FFFFFF,&H00FFFFFF,&H00203A1F,&H80000000,0,0,0,0,100,100,1,0,3,16,0,5,60,60,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [f"Dialogue: 0,{ts(a)},{ts(b)},{st},,0,0,0,,{{\\pos({x},{y})}}{txt}" for a, b, st, x, y, txt in events]
    open(path, "w").write(head + "\n".join(lines) + "\n")

# ---------------------------------------------------------------- build
def render(code, frames_dir, nframes):
    if os.path.isdir(frames_dir): shutil.rmtree(frames_dir)
    sh("python3", f"{HERE}/render.py", code, frames_dir, str(nframes), cwd=ROOT)

def retime(frames_dir, order):
    """Lay the rendered frames out in a new order (repeats and skips allowed) and return the new folder."""
    out = frames_dir + "_cut"
    if os.path.isdir(out): shutil.rmtree(out)
    os.makedirs(out)
    for i, f in enumerate(order): os.link(f"{frames_dir}/f{f:05d}.jpg", f"{out}/f{i:05d}.jpg")
    return out

def compose(frames_dir, wav, assfile, out, dur):
    bg = Image.open(f"{frames_dir}/f00000.jpg").getpixel((4, 4))
    color = "0x%02x%02x%02x" % bg
    vf = f"pad=1080:1920:0:{TOP}:{color},ass={assfile}:fontsdir={HERE}/fonts,format=yuv420p"
    sh("ffmpeg", "-v", "error", "-framerate", str(FPS), "-i", f"{frames_dir}/f%05d.jpg", "-i", wav, "-vf", vf,
       "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k",
       "-movflags", "+faststart", "-y", out)

def clear_times(code):
    mv = json.loads(__import__("base64").urlsafe_b64decode(code + "=" * (-len(code) % 4)))["mv"]
    t = 0; times = []
    for i in range(0, len(mv), 6): t += mv[i]; times.append(t / 1000)
    return times

def make_solve_last(seed, out, work):
    """Opens on the apples the computer got stuck with, then shows the whole run fast. Under 15 seconds."""
    OPEN, RUN, CARD = 2.2, 9.8, 2.2
    r = bot("solve", seed, 400); left = 170 - r["score"]
    if left == 0: return None                                  # nothing left to open on
    times = clear_times(r["code"]); stop = times[-1] + 0.9     # board has settled, last apples showing
    render(r["code"], f"{work}/frames", int(stop * FPS) + 1)
    lead = max(0, times[0] - 0.4); speed = (stop - lead) / RUN
    last = int(stop * FPS); back = int((times[-1] - 0.3) * FPS)
    # open on the very last clear, so the first frames already move, then hold on what's left
    a = [min(last, back + i) for i in range(int(OPEN * FPS))]
    b = [min(last, int((lead + i / FPS * speed) * FPS)) for i in range(int(RUN * FPS))]
    frames = a + b + [last] * int(CARD * FPS)
    cut = retime(f"{work}/frames", frames); dur = len(frames) / FPS; end = OPEN + RUN
    buf = pad(dur)
    for k, tt in enumerate(times): mix_at(buf, pop(PENTA[k % len(PENTA)] * (1 + (k // 16) * 0.12)) * 0.8, OPEN + (tt - lead) / speed)
    mix_at(buf, pop(880), 0.3)
    mix_at(buf, chime(), end)
    write_wav(f"{work}/a.wav", buf)
    apples = "1 apple" if left == 1 else f"{left} apples"
    ev = [(0, OPEN, "Hook", 540, 190, f"{apples} left.\\Nno moves."),
          (OPEN, end, "Hook", 540, 190, "how the computer\\Ngot stuck"),
          (0, end, "Sub", 540, 1920 - 120, "boxes must add up to 10 · fruitbox.dev"),
          (end, dur, "Card", 540, TOP + 560, f"{r['score']}/170"),
          (end, dur, "Card2", 540, TOP + 720, "could you leave fewer?"),
          (end, dur, "Sub", 540, 1920 - 120, "play free · fruitbox.dev")]
    ass(ev, f"{work}/a.ass"); compose(cut, f"{work}/a.wav", f"{work}/a.ass", out, dur)
    return {"format": "solve", "opening": "last", "seed": seed, "score": r["score"], "clears": r["clears"], "duration": round(dur, 1)}

def make_solve(seed, out, hook, work):
    r = bot("solve", seed, 400)
    dur = r["durationMs"] / 1000 + 2.5; n = int(dur * FPS)
    render(r["code"], f"{work}/frames", n)
    # audio: pad + a pop per clear, pitch walking up the scale as the run goes
    times = clear_times(r["code"])
    buf = pad(dur)
    for k, tt in enumerate(times): mix_at(buf, pop(PENTA[k % len(PENTA)] * (1 + (k // 16) * 0.12)), tt)
    mix_at(buf, chime(), times[-1] + 0.4)
    write_wav(f"{work}/a.wav", buf)
    end = times[-1] + 0.4
    ev = [(0, end, "Hook", 540, 190, hook),
          (end, dur, "Card", 540, TOP + 560, f"{r['score']}/170"),
          (end, dur, "Card2", 540, TOP + 720, "can you beat a computer?"),
          (end, dur, "Sub", 540, 1920 - 120, "play free · fruitbox.dev")]
    ev.append((0, end, "Sub", 540, 1920 - 120, "fruitbox.dev"))
    ass(ev, f"{work}/a.ass"); compose(f"{work}/frames", f"{work}/a.wav", f"{work}/a.ass", out, dur)
    return {"format": "solve", "opening": "full", "seed": seed, "score": r["score"], "clears": r["clears"], "duration": round(dur, 1)}

def make_puzzle(seed, out, hook, apples, work):
    r = bot("puzzle", seed, apples)
    if not r.get("ok"): raise SystemExit(f"board {seed} has {r.get('count')} {apples}-apple boxes, need exactly 1")
    reveal = 9.0; dur = reveal + 3.0; n = int(dur * FPS)
    render(r["code"], f"{work}/frames", n)
    buf = pad(dur, bpm=96) * 0.8
    for s in range(0, 7): mix_at(buf, tick(), 0.2 + s)
    mix_at(buf, pop(880), reveal); mix_at(buf, chime(), reveal + 0.15)
    write_wav(f"{work}/a.wav", buf)
    ev = [(0, 7.2, "Hook", 540, 180, hook)]
    for k in range(7):
        ev.append((0.2 + k, 1.2 + k, "Big", 540, 1920 - 125, f"{7 - k}"))
    ev += [(7.2, dur, "Hook", 540, 190, "here it is"),
           (7.4, dur, "Sub", 540, 1920 - 120, "did you get it? · fruitbox.dev")]
    ass(ev, f"{work}/a.ass"); compose(f"{work}/frames", f"{work}/a.wav", f"{work}/a.ass", out, dur)
    return {"format": "puzzle", "seed": seed, "apples": apples, "rect": r["rect"], "duration": dur}

def grid_of(img):
    """Pixel centres of the 10 columns and 17 rows of apples, found by their red colour."""
    a = np.asarray(img.convert("RGB")).astype(int)
    red = (a[..., 0] > 190) & (a[..., 1] < 110) & (a[..., 2] < 100)
    def centres(line, want):
        on = line > line.max() * 0.15; edges = np.flatnonzero(np.diff(np.concatenate([[0], on.astype(int), [0]])))
        runs = [(s, e) for s, e in zip(edges[::2], edges[1::2]) if e - s > 15]
        if len(runs) != want: raise SystemExit(f"expected {want} lines of apples, found {len(runs)}")
        return [(s + e) / 2 for s, e in runs]
    return centres(red.sum(0), 10), centres(red.sum(1), 17)

def make_pause(seed, out, hook, work):
    """A box hops over the board and the viewer pauses to land on a 10. It sits squarely on whole
    apples in every frame, looks the same on a 10 as on a miss, and the 10s are only shown at the end."""
    LEVELS = [(2, 5, 30), (3, 3, 50)]                          # apples in the box, frames per hop, hops: 5s each
    REVEAL = 3.2
    r = bot("board", seed); os.environ["NO_HUD"] = "1"
    render(r["code"], f"{work}/frames", 1); os.environ.pop("NO_HUD")
    board = Image.open(f"{work}/frames/f00000.jpg").convert("RGB"); xs, ys = grid_of(board)
    val = lambda row, col: r["cells"][col * 17 + row]          # the video shows the board turned on its side
    pitch = xs[1] - xs[0]; half = pitch * 0.48
    def path(k, hops, row0):
        out, row = [], row0
        while len(out) < hops:                                 # snake: left to right, then back
            cols = range(0, 10 - k + 1); cols = cols if (row - row0) % 2 == 0 else reversed(cols)
            out += [(row, c) for c in cols]; row += 1
        return out[:hops]
    is10 = lambda p, k: sum(val(p[0], p[1] + i) for i in range(k)) == 10
    # choose where each level starts so it crosses a fair number of 10s (about 4), without sharing rows
    best = None
    rows1 = -(-LEVELS[0][2] // 9); rows2 = -(-LEVELS[1][2] // 8)
    for a in range(0, 17 - rows1 - rows2 + 1):
        for b in range(a + rows1, 17 - rows2 + 1):
            paths = [path(2, LEVELS[0][2], a), path(3, LEVELS[1][2], b)]
            hits = [sum(is10(p, k) for p in ps) for ps, k in zip(paths, (2, 3))]
            if is10(paths[0][0], 2): continue                  # don't open on an answer
            miss = sum(abs(h - 4) for h in hits)
            if min(hits) >= 2 and (best is None or miss < best[0]): best = (miss, paths, hits)
    if not best: raise SystemExit(f"board {seed} has too few 10s for the pause game")
    _, paths, hits = best
    def draw(img, p, k, line, fill):
        d = ImageDraw.Draw(img, "RGBA"); row, c = p
        d.rounded_rectangle((xs[c] - half, ys[row] - half, xs[c + k - 1] + half, ys[row] + half), 16, fill=fill, outline=line, width=8)
    cut = f"{work}/frames_cut"
    if os.path.isdir(cut): shutil.rmtree(cut)
    os.makedirs(cut); n = 0; hops = []
    def emit(img, count):
        nonlocal n
        img.save(f"{cut}/f{n:05d}.jpg", quality=90); first = n; n += 1
        for _ in range(count - 1): os.link(f"{cut}/f{first:05d}.jpg", f"{cut}/f{n:05d}.jpg"); n += 1
    for (k, hold, _), ps in zip(LEVELS, paths):
        for p in ps:
            img = board.copy(); draw(img, p, k, (24, 78, 150, 255), None)
            hops.append(n / FPS); emit(img, hold)
    split = LEVELS[0][1] * LEVELS[0][2] / FPS; end = n / FPS; found = [(p, k) for ps, (k, _, _) in zip(paths, LEVELS) for p in ps if is10(p, k)]
    img = board.copy(); step = max(1, int(1.2 * FPS / len(found)))   # reveal them one after another
    for p, k in found:
        draw(img, p, k, (30, 130, 70, 255), (47, 158, 90, 45)); emit(img, step)
    emit(img, int(REVEAL * FPS) - step * len(found)); dur = n / FPS
    buf = pad(dur, bpm=96) * 0.8
    for t in hops: mix_at(buf, tick() * 0.45, t)
    for i in range(len(found)): mix_at(buf, pop(PENTA[i % len(PENTA)]), end + i * step / FPS)
    write_wav(f"{work}/a.wav", buf)
    ev = [(0, end, "Hook", 540, 150, hook),
          (0, split, "Sub", 540, 310, "level 1 · 2 apples"), (split, end, "Sub", 540, 310, "level 2 · 3 apples, faster"),
          (end, dur, "Hook", 540, 150, f"there were {len(found)} to catch.\\Nwhat did you land on?"),
          (end, dur, "Sub", 540, 310, "comment your number"),
          (0, dur, "Sub", 540, 1920 - 170, "fruitbox.dev")]
    ass(ev, f"{work}/a.ass"); compose(cut, f"{work}/a.wav", f"{work}/a.ass", out, dur)
    return {"format": "pause", "seed": seed, "tens": len(found), "tens_by_level": hits, "duration": round(dur, 1)}

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("fmt"); ap.add_argument("seed", type=int); ap.add_argument("out")
    ap.add_argument("--hook", default=None); ap.add_argument("--apples", type=int, default=5); ap.add_argument("--opening", choices=["full", "last"], default="full"); ap.add_argument("--work", default="/tmp/fbvid")
    a = ap.parse_args(); os.makedirs(a.work, exist_ok=True)
    if a.fmt == "solve":
        info = make_solve_last(a.seed, a.out, a.work) if a.opening == "last" else None
        info = info or make_solve(a.seed, a.out, (a.opening == "full" and a.hook) or "watching a computer try to\\Nclear all 170 apples", a.work)
    elif a.fmt == "pause": info = make_pause(a.seed, a.out, a.hook or "can you pause it when\\Nthe apples add up to 10?", a.work)
    else: info = make_puzzle(a.seed, a.out, a.hook or f"there's only ONE {a.apples}-apple 10\\Non this board. find it", a.apples, a.work)
    print(json.dumps(info))
