"""One day's automated post: picks a format, board, hook and caption, renders the short,
hosts it on fruitbox.dev at an unlisted address, and prints what to post.
   python3 marketing/daily.py build     -> builds + hosts, prints JSON {url, youtube_title, caption, ...}
   python3 marketing/daily.py cleanup   -> removes hosted media and records the post as done
State lives in marketing/posted.json (committed), so boards and hooks don't repeat."""
import json, os, random, subprocess, sys, secrets, datetime, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
STATE = f"{HERE}/posted.json"

HOOKS = {
  "solve": [
    "watching a computer try to\\Nclear all 170 apples",
    "can a computer clear\\Nthe whole box?",
    "the computer only takes\\Nboxes that add up to 10",
    "I let a computer play\\Nmy game. it got...",
    "how close can a bot get\\Nto a perfect 170?",
    "oddly satisfying:\\Na computer clearing 170 apples",
  ],
  "puzzle": [
    "there's only ONE {n}-apple 10\\Non this board. find it",
    "find the {n} apples\\Nthat add up to 10",
    "one box. {n} apples. adds up to 10.\\Nyou have 7 seconds",
    "99% miss the {n}-apple 10\\Non this board",
    "spot the {n}-apple 10\\Nbefore the timer ends",
  ],
  "pause": [
    "can you pause it when\\Nthe apples add up to 10?",
    "pause when the box\\Nadds up to 10",
    "you get one pause.\\Nland on a 10",
  ],
}
CAPTIONS = {
  "solve": [
    ("a computer tried to clear all 170 apples", "it got {score}. I've never beaten it 😭"),
    ("can a bot clear the whole box?", "{score}/170. so close"),
    ("oddly satisfying apple clearing", "the computer got {score}. what's your best?"),
    ("I made a bot play my game", "it got {score}/170. can you beat it?"),
    ("watching a computer play fruitbox", "{score} apples cleared, {left} left behind"),
  ],
  "puzzle": [
    ("find the {n}-apple 10", "did you get it before the timer? be honest"),
    ("only one box works", "how long did it take you?"),
    ("can you find it in 7 seconds?", "comment how many seconds it took"),
    ("there's only one {n}-apple 10", "found it instantly or never?"),
    ("spot the {n} apples that make 10", "this one took me way too long"),
  ],
  "pause": [
    ("can you pause it on a 10?", "comment what you landed on"),
    ("pause when the box adds up to 10", "what number did you get? be honest"),
    ("one pause. land on a 10", "{tens} chances. comment your number"),
  ],
}

def sh(*a, cwd=ROOT, **k): return subprocess.run(a, check=True, cwd=cwd, **k)
def load():
    try: return json.load(open(STATE))
    except Exception: return {"posts": [], "pending": None}
def save(s): json.dump(s, open(STATE, "w"), indent=1)

def pick_seed(used, fmt, n):
    rnd = random.Random()
    for _ in range(400):
        seed = rnd.randrange(100_000, 110_000)  # practice seeds only (PRACTICE_START in src/core/modes.ts)
        if seed in used: continue
        if fmt == "puzzle":
            r = subprocess.run(["npx", "tsx", f"{HERE}/bot.mts", "puzzle", str(seed), str(n)], cwd=ROOT, capture_output=True, text=True, check=True)
            if not json.loads(r.stdout.strip().splitlines()[-1]).get("ok"): continue
        return seed
    raise SystemExit("no board found")


# ---------------------------------------------------------------- learning what works
# Numbers are frozen at the first reading 48h+ after posting, so posts are compared at a similar age.
# Score = log(1 + Instagram views) + share of the video watched (0..1) + share of viewers who stayed
# past the first 3 seconds (1 - Instagram's skip rate). choose() keeps exploring 30% of the time and
# otherwise picks the option with the best average score. Options with fewer than 3 scored posts go
# first, least-posted first, so every version gets 3 tries before anything is judged.
import math
EXPLORE = 0.3
FINAL_AGE_H = 48
def post_score(p):
    m = p.get("ig")
    if not m or not m.get("final"): return None
    skip = m.get("skip_rate")
    return math.log1p(m.get("views") or 0) + watched_share(p) + (0.5 if skip is None else 1 - skip)

def watched_share(p):
    return min(1.0, (p["ig"].get("avg_watch_ms") or 0) / 1000 / max(1.0, p.get("duration") or 30))

def arm_stats(st, key, where=None):
    out = {}
    for p in st["posts"]:
        if where and any(str(p.get(k)) != str(v) for k, v in where.items()): continue
        sc = post_score(p)
        if sc is None or p.get(key) is None: continue
        out.setdefault(str(p[key]), []).append(sc)
    return out

def choose(st, key, options, where=None):
    stats = arm_stats(st, key, where)
    thin = [o for o in options if len(stats.get(str(o), [])) < 3]
    if thin:
        posted = lambda o: sum(str(p.get(key)) == str(o) for p in st["posts"] if all(str(p.get(k)) == str(v) for k, v in (where or {}).items()))
        fewest = min(map(posted, thin))
        return random.choice([o for o in thin if posted(o) == fewest])
    if random.random() < EXPLORE: return random.choice(options)
    return max(options, key=lambda o: sum(stats[str(o)]) / len(stats[str(o)]))

def record_stats(rows):
    """rows: Instagram rows from Windsor (media_id, media_views, media_reach, media_like_count,
    media_comments_count, media_shares, media_saved, media_reel_avg_watch_time, media_reel_skip_rate)."""
    st = load(); now = datetime.datetime.now(datetime.timezone.utc); n = 0
    by_id = {str(r.get("media_id")): r for r in rows}
    for p in st["posts"]:
        r = by_id.get(str(p.get("instagram")))
        if not r or (p.get("ig") or {}).get("final"): continue
        posted = datetime.datetime.fromisoformat(r["timestamp"].replace("+0000", "+00:00")) if r.get("timestamp") else None
        age_h = (now - posted).total_seconds() / 3600 if posted else 0
        p["ig"] = {"views": r.get("media_views"), "reach": r.get("media_reach"), "likes": r.get("media_like_count"),
                   "comments": r.get("media_comments_count"), "shares": r.get("media_shares"), "saves": r.get("media_saved"),
                   "avg_watch_ms": r.get("media_reel_avg_watch_time"), "skip_rate": r.get("media_reel_skip_rate"),
                   "age_h": round(age_h, 1), "final": age_h >= FINAL_AGE_H, "fetched": now.isoformat(timespec="minutes")}
        p["ig"]["watched_share"] = round(watched_share(p), 3)
        n += 1
    save(st)
    sh("git", "add", STATE)
    if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT).returncode:
        sh("git", "-c", "user.name=Ten Apples", "-c", "user.email=dev@localhost", "commit", "-qm", "Record short performance"); sh("git", "push", "-q")
    print(json.dumps({"updated": n}))

def report():
    st = load(); lines = []
    for key, where, label in [("format", None, "Format"), ("opening", {"format": "solve"}, "Solve opening"), ("apples", {"format": "puzzle"}, "Puzzle size"), ("hook_t", None, "Hook")]:
        stats = arm_stats(st, key, where)
        rows = sorted(((sum(v) / len(v), k, len(v)) for k, v in stats.items()), reverse=True)
        for avg, k, cnt in rows:
            ps = [p for p in st["posts"] if post_score(p) is not None and str(p.get(key)) == k and (not where or all(str(p.get(a)) == str(b) for a, b in where.items()))]
            views = sorted(p["ig"]["views"] or 0 for p in ps)
            skips = [p["ig"]["skip_rate"] for p in ps if p["ig"].get("skip_rate") is not None]
            skip = f"{100 * sum(skips) / len(skips):.0f}%" if skips else "n/a"
            watched = f"{100 * sum(map(watched_share, ps)) / len(ps):.0f}%"
            lines.append(f"{label}: {k.replace(chr(92) + 'N', ' ')[:60]} | posts {cnt} | median views {views[len(views)//2]} | skipped in 3s {skip} | share watched {watched} | score {avg:.2f}")
    print("\n".join(lines) or "no scored posts yet")

def build():
    st = load()
    if st.get("pending"): raise SystemExit("a post is still pending; run cleanup first")
    day = datetime.date.today()
    stamp = datetime.datetime.now().strftime("%Y-%m-%d-%H%M")
    fmt = choose(st, "format", list(HOOKS))
    used = {p["seed"] for p in st["posts"]}
    recent_h = [p["hook"] for p in st["posts"][-6:]]; recent_c = [p["caption_idx"] for p in st["posts"][-4:] if p["format"] == fmt]
    n = int(choose(st, "apples", ["4", "5", "6"], where={"format": "puzzle"})) if fmt == "puzzle" else None
    seed = pick_seed(used, fmt, n)
    # Test: open a solve on its last stuck apples ("last"), or on the full board ("full").
    opening = choose(st, "opening", ["full", "last"], where={"format": "solve"}) if fmt == "solve" else None
    # The "last" opening writes its own hook from how the run ended.
    hook_t = "{left} apples left. no moves." if opening == "last" else choose(st, "hook_t", [h for h in HOOKS[fmt] if h not in recent_h] or HOOKS[fmt], where={"format": fmt})
    hook = hook_t.replace("{n}", str(n))
    ci = random.choice([i for i in range(len(CAPTIONS[fmt])) if i not in recent_c] or list(range(len(CAPTIONS[fmt]))))
    sh("npm", "run", "build:single", capture_output=True)
    out = f"/tmp/fruitbox_{stamp}.mp4"
    args = ["python3", f"{HERE}/make_video.py", fmt, str(seed), out, "--hook", hook, "--work", "/tmp/fbwork"]
    if n: args += ["--apples", str(n)]
    if opening: args += ["--opening", opening]
    for tries_left in (4, 3, 2, 1, 0):
        r = subprocess.run(args, cwd=ROOT, capture_output=True, text=True)
        if r.returncode == 0: break
        if fmt != "pause" or not tries_left: raise SystemExit(r.stderr[-2000:])
        used.add(seed); seed = pick_seed(used, fmt, n); args[3] = str(seed)   # a few boards have too few 10s to be fair
    info = json.loads(r.stdout.strip().splitlines()[-1])
    title, desc = CAPTIONS[fmt][ci]
    vals = {"n": n, "tens": info.get("tens"), "score": info.get("score"), "left": 170 - (info.get("score") or 0)}
    title, desc = title.format(**vals), desc.format(**vals)
    hook = hook.replace("{left}", str(vals["left"]))
    key = secrets.token_hex(8); rel = f"public/media/{key}/{stamp}.mp4"
    os.makedirs(os.path.dirname(f"{ROOT}/{rel}"), exist_ok=True); sh("cp", out, rel)
    sh("git", "add", rel); sh("git", "-c", "user.name=Ten Apples", "-c", "user.email=dev@localhost", "commit", "-qm", f"Host daily short {day}")
    sh("git", "push", "-q")
    url = f"https://fruitbox.dev/media/{key}/{stamp}.mp4"
    for _ in range(40):  # wait for the Cloudflare deploy
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD", headers={"User-Agent": "Mozilla/5.0 (fruitbox-daily)"}), timeout=10) as r:
                if r.status == 200 and "video" in r.headers.get("content-type", ""): break
        except Exception: pass
        time.sleep(10)
    else: raise SystemExit("video URL never went live")
    post = {"date": day.isoformat(), "stamp": stamp, "format": fmt, "seed": seed, "hook": hook, "hook_t": hook_t, "apples": n, "opening": opening, "caption_idx": ci,
            "youtube_title": title, "description": desc, "caption": (f"{title} {desc}" if title[-1] in "?!" else f"{title}. {desc}"), "url": url, "media_dir": f"public/media/{key}", **info}
    st["pending"] = post; save(st)
    sh("git", "add", STATE); sh("git", "-c", "user.name=Ten Apples", "-c", "user.email=dev@localhost", "commit", "-qm", "Record pending daily short"); sh("git", "push", "-q")
    print(json.dumps(post))

def cleanup(extra):
    st = load(); p = st.get("pending")
    if not p: raise SystemExit("nothing pending")
    if os.path.isdir(f"{ROOT}/{p['media_dir']}"): sh("git", "rm", "-rq", p["media_dir"])
    p.update(extra); st["posts"].append(p); st["pending"] = None; save(st)
    sh("git", "add", STATE); sh("git", "-c", "user.name=Ten Apples", "-c", "user.email=dev@localhost", "commit", "-qm", f"Daily short {p['date']} posted"); sh("git", "push", "-q")
    print(json.dumps({"ok": True, "date": p["date"]}))

if __name__ == "__main__":
    if sys.argv[1] == "build": build()
    elif sys.argv[1] == "cleanup": cleanup(json.loads(sys.argv[2]) if len(sys.argv) > 2 else {})
    elif sys.argv[1] == "stats": record_stats(json.load(open(sys.argv[2])) if len(sys.argv) > 2 else json.load(sys.stdin))
    elif sys.argv[1] == "report": report()
