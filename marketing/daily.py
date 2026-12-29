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
}

def sh(*a, cwd=ROOT, **k): return subprocess.run(a, check=True, cwd=cwd, **k)
def load():
    try: return json.load(open(STATE))
    except Exception: return {"posts": [], "pending": None}
def save(s): json.dump(s, open(STATE, "w"), indent=1)

def pick_seed(used, fmt, n):
    rnd = random.Random()
    for _ in range(400):
        seed = rnd.randrange(365, 3000)
        if seed in used: continue
        if fmt == "puzzle":
            r = subprocess.run(["npx", "tsx", f"{HERE}/bot.mts", "puzzle", str(seed), str(n)], cwd=ROOT, capture_output=True, text=True, check=True)
            if not json.loads(r.stdout.strip().splitlines()[-1]).get("ok"): continue
        return seed
    raise SystemExit("no board found")

def build():
    st = load()
    if st.get("pending"): raise SystemExit("a post is still pending; run cleanup first")
    day = datetime.date.today()
    stamp = datetime.datetime.now().strftime("%Y-%m-%d-%H%M")
    last = st["posts"][-1]["format"] if st["posts"] else "solve"
    fmt = "puzzle" if last == "solve" else "solve"   # alternate every post (runs twice a day)
    used = {p["seed"] for p in st["posts"]}
    recent_h = [p["hook"] for p in st["posts"][-6:]]; recent_c = [p["caption_idx"] for p in st["posts"][-4:] if p["format"] == fmt]
    n = random.choice([4, 5, 5, 6]) if fmt == "puzzle" else None
    seed = pick_seed(used, fmt, n)
    hook = random.choice([h for h in HOOKS[fmt] if h not in recent_h] or HOOKS[fmt]).replace("{n}", str(n))
    ci = random.choice([i for i in range(len(CAPTIONS[fmt])) if i not in recent_c] or list(range(len(CAPTIONS[fmt]))))
    sh("npm", "run", "build:single", capture_output=True)
    out = f"/tmp/fruitbox_{stamp}.mp4"
    args = ["python3", f"{HERE}/make_video.py", fmt, str(seed), out, "--hook", hook, "--work", "/tmp/fbwork"]
    if n: args += ["--apples", str(n)]
    info = json.loads(subprocess.run(args, cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip().splitlines()[-1])
    title, desc = CAPTIONS[fmt][ci]
    vals = {"n": n, "score": info.get("score"), "left": 170 - (info.get("score") or 0)}
    title, desc = title.format(**vals), desc.format(**vals)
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
    post = {"date": day.isoformat(), "stamp": stamp, "format": fmt, "seed": seed, "hook": hook, "caption_idx": ci,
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
