"""Builds a finished 1080x1920 short, made only from the game itself. Formats follow the shared content playbook.
   python3 marketing/make_video.py series <seed> <out.mp4> --attempt 3 --best 164
   python3 marketing/make_video.py levels <seed> <out.mp4> [--hook "..."]
   python3 marketing/make_video.py pause  <seed> <out.mp4> [--hook "..."]
   python3 marketing/make_video.py list   <seed> <out.mp4> --list <id from lists.json>
Needs: npm run build:single (the renderer loads dist-single/index.html), ffmpeg, playwright, Lilita One font."""
import json, os, subprocess, sys, shutil, random, argparse, textwrap, wave
import numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
FPS, SR = 30, 48000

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
Style: Hook,Lilita One,74,&H00FFFFFF,&H00FFFFFF,&H00101810,&H80000000,0,0,0,0,100,100,1,0,1,7,3,5,70,70,0,1
Style: Sub,Lilita One,52,&H0060D7FF,&H00FFFFFF,&H00101810,&H80000000,0,0,0,0,100,100,1,0,1,5,2,5,70,70,0,1
Style: Big,Lilita One,170,&H00FFFFFF,&H00FFFFFF,&H00101810,&H80000000,0,0,0,0,100,100,2,0,1,10,4,5,60,60,0,1
Style: Card,Lilita One,110,&H00FFFFFF,&H00FFFFFF,&H001E2AD4,&H80000000,0,0,0,0,100,100,1,0,3,28,0,5,60,60,0,1
Style: Card2,Lilita One,56,&H00FFFFFF,&H00FFFFFF,&H00203A1F,&H80000000,0,0,0,0,100,100,1,0,3,16,0,5,60,60,0,1
Style: Num,Lilita One,96,&H0060D7FF,&H00FFFFFF,&H00203A1F,&H80000000,0,0,0,0,100,100,1,0,3,14,0,5,60,60,0,1
Style: Item,Lilita One,66,&H00FFFFFF,&H00FFFFFF,&H00203A1F,&H80000000,0,0,0,0,100,100,1,0,3,18,0,5,190,190,0,1
Style: Bar,Lilita One,20,&H003DB3F2,&H003DB3F2,&H003DB3F2,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [f"Dialogue: 0,{ts(a)},{ts(b)},{st},,0,0,0,,{{\\pos({x},{y})}}{txt}" for a, b, st, x, y, txt in events]
    open(path, "w").write(head + "\n".join(lines) + "\n")

# ---------------------------------------------------------------- build
def render(code, frames_dir, nframes, scale=2):
    """Photographs the replay, without the game's own score display (the captions show it)."""
    if os.path.isdir(frames_dir): shutil.rmtree(frames_dir)
    sh("python3", f"{HERE}/render.py", code, frames_dir, str(nframes), cwd=ROOT, env={**os.environ, "NO_HUD": "1", "SCALE": str(scale)})

# ---------------------------------------------------------------- shared layout
# Everything that matters sits between Instagram's header and its caption area, and left of its
# buttons: hook, one small line, the board, then the address.
BOARD_Y, BOARD_H = 400, 1180
HOOK_Y, SUB_Y, URL_Y = 230, 345, 1618
MID = BOARD_Y + 400                                            # cards: about a third of the way down

def board_box(img):
    """Bounds of the wooden crate in a rendered frame."""
    a = np.asarray(img.convert("RGB")).astype(int); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    wood = (abs(r - 197) < 22) & (abs(g - 138) < 22) & (abs(b - 79) < 22)
    xs = np.flatnonzero(wood.sum(0) > a.shape[0] * 0.3); ys = np.flatnonzero(wood.sum(1) > a.shape[1] * 0.3)
    if not len(xs) or not len(ys): raise SystemExit("couldn't find the board in the rendered frame")
    return int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1

def compose(frames_dir, wav, assfile, out, dur, color, box=None):
    crop = f"crop={box[2] - box[0]}:{box[3] - box[1]}:{box[0]}:{box[1]}," if box else ""
    vf = f"{crop}scale=-2:{BOARD_H},pad=1080:1920:(ow-iw)/2:{BOARD_Y}:{color},ass={assfile}:fontsdir={HERE}/fonts,format=yuv420p"
    sh("ffmpeg", "-v", "error", "-framerate", str(FPS), "-i", f"{frames_dir}/f%05d.jpg", "-i", wav, "-vf", vf,
       "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k",
       "-movflags", "+faststart", "-y", out)

GREEN = "0x1d4d32"
def bar(a, b):
    """A gold bar under the hook that runs down between two times."""
    return (a, b, "Bar", 200, 378, "{\\an7\\p1\\t(\\fscx0)}m 0 0 l 680 0 680 12 0 12{\\p0}")

def clear_times(code):
    mv = json.loads(__import__("base64").urlsafe_b64decode(code + "=" * (-len(code) % 4)))["mv"]
    t = 0; times = []
    for i in range(0, len(mv), 6): t += mv[i]; times.append(t / 1000)
    return times

class Reel:
    """Collects frames, each held for a number of video frames."""
    def __init__(self, folder):
        if os.path.isdir(folder): shutil.rmtree(folder)
        os.makedirs(folder); self.folder, self.n = folder, 0
    def add(self, img, count):
        first = f"{self.folder}/f{self.n:05d}.jpg"; img.convert("RGB").save(first, quality=92); self.n += 1
        for _ in range(count - 1): os.link(first, f"{self.folder}/f{self.n:05d}.jpg"); self.n += 1
    @property
    def t(self): return self.n / FPS

def numbers(seed):
    """A board's numbers as the video shows them (turned on its side: 17 rows of 10), and its code."""
    r = bot("board", seed)
    return [[r["cells"][c * 17 + row] for c in range(10)] for row in range(17)], r["code"]

def photo(code, work, scale=2):
    """A still of a full board, and the pixel centres of its 10 columns and 17 rows."""
    render(code, f"{work}/frames", 1, scale)
    img = Image.open(f"{work}/frames/f00000.jpg").convert("RGB")
    return img, *grid_of(img)

def ring(img, rect, xs, ys, line, fill=None, width=8):
    r0, c0, r1, c1 = rect; half = (xs[1] - xs[0]) * 0.48
    ImageDraw.Draw(img, "RGBA").rounded_rectangle((xs[c0] - half, ys[r0] - half, xs[c1] + half, ys[r1] + half), half * 0.45, fill=fill, outline=line, width=width)
BLUE, DONE, DONE_FILL = (24, 78, 150, 255), (30, 130, 70, 255), (47, 158, 90, 45)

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

# ---------------------------------------------------------------- formats
def make_series(seed, out, attempt, best, work):
    """One attempt in a running series, until the computer clears the whole box. Opens on the apples
    it got stuck with, then shows how it got there. Under 15 seconds."""
    OPEN, RUN, CARD = 2.2, 9.6, 2.6
    r = bot("solve", seed, 400); left = 170 - r["score"]
    times = clear_times(r["code"]); stop = times[-1] + 0.9     # board has settled, last apples showing
    render(r["code"], f"{work}/frames", int(stop * FPS) + 1)
    lead = max(0, times[0] - 0.4); speed = (stop - lead) / RUN
    last = int(stop * FPS); back = int((times[-1] - 0.3) * FPS)
    # open on the very last clear, so the first frames already move, then hold on what's left
    order = [min(last, back + i) for i in range(int(OPEN * FPS))]
    order += [min(last, int((lead + i / FPS * speed) * FPS)) for i in range(int(RUN * FPS))]
    order += [last] * int(CARD * FPS)
    cut = f"{work}/frames_cut"
    if os.path.isdir(cut): shutil.rmtree(cut)
    os.makedirs(cut)
    for i, f in enumerate(order): os.link(f"{work}/frames/f{f:05d}.jpg", f"{cut}/f{i:05d}.jpg")
    dur = len(order) / FPS; end = OPEN + RUN; at = [OPEN + (t - lead) / speed for t in times]
    buf = pad(dur)
    for k, t in enumerate(at): mix_at(buf, pop(PENTA[k % len(PENTA)] * (1 + (k // 16) * 0.12)) * 0.8, t)
    mix_at(buf, pop(880), 0.3); mix_at(buf, chime(), end)
    write_wav(f"{work}/a.wav", buf)
    opener = "is this the one?" if left == 0 else f"{left} apple{'' if left == 1 else 's'} left.\\Nno moves."
    ev = [(0, OPEN, "Hook", 540, HOOK_Y, opener), (0, OPEN, "Sub", 540, SUB_Y, "boxes must add up to 10"),
          (OPEN, end, "Hook", 540, HOOK_Y, f"attempt {attempt} until a computer\\Nclears all 170 apples")]
    marks = [(OPEN, 0)] + list(zip(at, r["scores"])) + [(end, None)]
    ev += [(a, b, "Sub", 540, SUB_Y, f"{s} / 170") for (a, s), (b, _) in zip(marks, marks[1:]) if b - a > 0.01]
    ev += [(end, dur, "Card", 540, MID, f"{r['score']}/170"),
           (end, dur, "Card2", 540, MID + 150, "it did it. all 170." if left == 0 else f"best so far: {max(best, r['score'])}"),
           (end, dur, "Hook", 540, HOOK_Y, "the box is clear!" if left == 0 else f"guess the score\\Nof attempt {attempt + 1}"),
           (0, dur, "Sub", 540, URL_Y, "fruitbox.dev")]
    ass(ev, f"{work}/a.ass")
    compose(cut, f"{work}/a.wav", f"{work}/a.ass", out, dur, GREEN, board_box(Image.open(f"{work}/frames/f00000.jpg")))
    return {"format": "series", "seed": seed, "attempt": attempt, "score": r["score"], "clears": r["clears"], "duration": round(dur, 1)}

def tens(grid, r0, c0, h, w, n):
    """Every box of exactly n apples adding up to 10 inside one area of a full board."""
    out = []
    for a in range(r0, r0 + h):
        for b in range(c0, c0 + w):
            for c in range(a, r0 + h):
                for d in range(b, c0 + w):
                    if (c - a + 1) * (d - b + 1) == n and sum(grid[y][x] for y in range(a, c + 1) for x in range(b, d + 1)) == 10: out.append((a, b, c, d))
    return out

def make_levels(seed, out, hook, work):
    """Find the only 10, three times: easy, hard, expert. Each answer opens the next level."""
    LEVELS = [("easy", 3, 4, 4, 3.6, 0.9), ("hard", 4, 6, 6, 4.4, 0.9), ("expert", 5, 17, 10, 5.0, 2.6)]   # name, apples, rows, cols, seconds to look, seconds shown
    grid, code = numbers(seed); rnd = random.Random(seed); picks = []
    for name, n, h, w, *_ in LEVELS:
        spots = [(r, c, hit[0]) for r in range(17 - h + 1) for c in range(10 - w + 1) if len(hit := tens(grid, r, c, h, w, n)) == 1]
        if not spots: raise SystemExit(f"board {seed} has no {name} level with exactly one answer")
        picks.append(rnd.choice(spots))
    img, xs, ys = photo(code, work, 6); pitch = xs[1] - xs[0]
    W, H = 780, 1290; full = board_box(img); reel = Reel(f"{work}/frames_cut"); ev = []; sounds = []
    def panel(src, r, c, h, w):
        if h == 17: part = src.crop(full)
        else: part = src.crop(tuple(int(v) for v in (xs[c] - pitch / 2, ys[r] - pitch * 0.56, xs[c + w - 1] + pitch / 2, ys[r + h - 1] + pitch * 0.44)))
        k = min(W / part.width, H / part.height); part = part.resize((int(part.width * k), int(part.height * k)), Image.LANCZOS)
        base = Image.new("RGB", (W, H), (0x1d, 0x4d, 0x32)); base.paste(part, ((W - part.width) // 2, 0 if h == 17 else (H - part.height) // 3)); return base
    for i, ((name, n, h, w, look, show), (r, c, hit)) in enumerate(zip(LEVELS, picks)):
        a = reel.t; reel.add(panel(img, r, c, h, w), int(look * FPS)); b = reel.t
        solved = img.copy(); ring(solved, hit, xs, ys, DONE, DONE_FILL, 24); reel.add(panel(solved, r, c, h, w), int(show * FPS))
        ev += [(a, b, "Hook", 540, HOOK_Y, hook if i == 0 else "now 4 in one box\\Nthat make 10" if i == 1 else "now 5 in a row\\Nthat make 10"),
               (a, b, "Sub", 540, SUB_Y, f"{name} · {n} apples · one answer"), bar(a, b)]
        ev += [(b, reel.t, "Hook", 540, HOOK_Y, "which level\\Nbeat you?" if i == 2 else ("too easy?" if i == 0 else "still here?"))]
        if i == 2: ev.append((b, reel.t, "Sub", 540, SUB_Y, "comment easy, hard or expert"))
        sounds += [(tick(), a + s) for s in range(int(look))] + [(pop(880), b)]
    dur = reel.t; buf = pad(dur, bpm=96) * 0.8
    for clip, t in sounds: mix_at(buf, clip, t)
    mix_at(buf, chime(), dur - 2.4); write_wav(f"{work}/a.wav", buf)
    ass(ev + [(0, dur, "Sub", 540, URL_Y, "fruitbox.dev")], f"{work}/a.ass")
    compose(reel.folder, f"{work}/a.wav", f"{work}/a.ass", out, dur, GREEN)
    return {"format": "levels", "seed": seed, "duration": round(dur, 1)}

def make_pause(seed, out, hook, work):
    """A box hops over the board and the viewer pauses to land on a 10. It sits squarely on whole
    apples in every frame, looks the same on a 10 as on a miss, and the 10s are only shown at the end."""
    LEVELS = [(2, 5, 30), (3, 3, 50)]                          # apples in the box, frames per hop, hops: 5s each
    REVEAL = 3.2
    grid, code = numbers(seed)
    def path(k, hops, row0):
        out, row = [], row0
        while len(out) < hops:                                 # snake: left to right, then back
            cols = range(0, 10 - k + 1); cols = cols if (row - row0) % 2 == 0 else reversed(cols)
            out += [(row, c, row, c + k - 1) for c in cols]; row += 1
        return out[:hops]
    is10 = lambda p: sum(grid[p[0]][p[1]:p[3] + 1]) == 10
    # choose where each level starts so it crosses a fair number of 10s (about 4), without sharing rows
    best = None; rows1 = -(-LEVELS[0][2] // 9); rows2 = -(-LEVELS[1][2] // 8)
    for a in range(0, 17 - rows1 - rows2 + 1):
        for b in range(a + rows1, 17 - rows2 + 1):
            paths = [path(2, LEVELS[0][2], a), path(3, LEVELS[1][2], b)]; hits = [sum(map(is10, ps)) for ps in paths]
            if is10(paths[0][0]): continue                     # don't open on an answer
            miss = sum(abs(h - 4) for h in hits)
            if min(hits) >= 2 and (best is None or miss < best[0]): best = (miss, paths, hits)
    if not best: raise SystemExit(f"board {seed} has too few 10s for the pause game")
    _, paths, hits = best; board, xs, ys = photo(code, work); reel = Reel(f"{work}/frames_cut"); hops = []
    for (k, hold, _), ps in zip(LEVELS, paths):
        for p in ps:
            img = board.copy(); ring(img, p, xs, ys, BLUE); hops.append(reel.t); reel.add(img, hold)
    split = LEVELS[0][1] * LEVELS[0][2] / FPS; end = reel.t; found = [p for ps in paths for p in ps if is10(p)]
    img = board.copy(); step = max(1, int(1.2 * FPS / len(found)))   # reveal them one after another
    for p in found: ring(img, p, xs, ys, DONE, DONE_FILL); reel.add(img, step)
    reel.add(img, int(REVEAL * FPS) - step * len(found)); dur = reel.t
    buf = pad(dur, bpm=96) * 0.8
    for t in hops: mix_at(buf, tick() * 0.45, t)
    for i in range(len(found)): mix_at(buf, pop(PENTA[i % len(PENTA)]), end + i * step / FPS)
    write_wav(f"{work}/a.wav", buf)
    ev = [(0, end, "Hook", 540, HOOK_Y, hook), bar(0, split), bar(split, end),
          (0, split, "Sub", 540, SUB_Y, "level 1 · 2 apples"), (split, end, "Sub", 540, SUB_Y, "level 2 · 3 apples, faster"),
          (end, dur, "Hook", 540, HOOK_Y, f"there were {len(found)} to catch.\\Nwhat did you land on?"),
          (end, dur, "Sub", 540, SUB_Y, "comment your number"), (0, dur, "Sub", 540, URL_Y, "fruitbox.dev")]
    ass(ev, f"{work}/a.ass"); compose(reel.folder, f"{work}/a.wav", f"{work}/a.ass", out, dur, GREEN, board_box(board))
    return {"format": "pause", "seed": seed, "tens": len(found), "tens_by_level": hits, "duration": round(dur, 1)}

def make_list(seed, out, list_id, work):
    """A countdown of five original answers over a computer-played round, with number one last."""
    HOOK, ITEM, TOP1 = 2.4, 2.8, 4.0
    spec = next(l for l in json.load(open(f"{HERE}/lists.json")) if l["id"] == list_id)
    dur = HOOK + ITEM * 4 + TOP1; r = bot("solve", seed, 40); times = [t for t in clear_times(r["code"]) if t < dur - 0.2]
    render(r["code"], f"{work}/frames", int(dur * FPS))
    buf = pad(dur)
    for k, t in enumerate(times): mix_at(buf, pop(PENTA[k % len(PENTA)]) * 0.45, t)
    ev = [(0, dur, "Hook", 540, HOOK_Y, spec["hook"]), (0, HOOK, "Sub", 540, SUB_Y, "number 1 is too real")]
    for i, text in enumerate(spec["items"]):
        a = HOOK + ITEM * i; b = dur if i == 4 else a + ITEM
        lines = "\\N".join(textwrap.wrap(text, 21))
        ev += [(a, b, "Num", 540, MID - 190, str(5 - i)), (a, b, "Item", 540, MID, lines)]
        ev.append((a, b, "Sub", 540, SUB_Y, spec["ask"] if i == 4 else "every box adds up to 10" if i == 0 else f"{5 - i} of 5"))
        mix_at(buf, chime() if i == 4 else pop(660), a)
    write_wav(f"{work}/a.wav", buf); ass(ev + [(0, dur, "Sub", 540, URL_Y, "fruitbox.dev")], f"{work}/a.ass")
    compose(f"{work}/frames", f"{work}/a.wav", f"{work}/a.ass", out, dur, GREEN, board_box(Image.open(f"{work}/frames/f00000.jpg")))
    return {"format": "list", "list": list_id, "seed": seed, "duration": round(dur, 1)}

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("fmt", choices=["series", "levels", "pause", "list"]); ap.add_argument("seed", type=int); ap.add_argument("out")
    ap.add_argument("--hook"); ap.add_argument("--attempt", type=int, default=1); ap.add_argument("--best", type=int, default=0)
    ap.add_argument("--list"); ap.add_argument("--work", default="/tmp/fbvid")
    a = ap.parse_args(); os.makedirs(a.work, exist_ok=True)
    if a.fmt == "series": info = make_series(a.seed, a.out, a.attempt, a.best, a.work)
    elif a.fmt == "levels": info = make_levels(a.seed, a.out, a.hook or "find 3 apples in a row\\Nthat add up to 10", a.work)
    elif a.fmt == "pause": info = make_pause(a.seed, a.out, a.hook or "can you pause it when\\Nthe apples add up to 10?", a.work)
    else: info = make_list(a.seed, a.out, a.list, a.work)
    print(json.dumps(info))
