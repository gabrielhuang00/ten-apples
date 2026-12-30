# Automated shorts

Daily faceless shorts made entirely from the game itself, posted to Instagram Reels and YouTube Shorts.

Formats (picked by past results, see `choose()` in daily.py):
- **solve** — a computer player clears a practice board, sped up with pops; ends on its score ("can you beat a computer?"). Always labelled as a computer. Two openings are being tested: `full` (starts on the full board, about 34s) and `last` (starts on the apples it got stuck with, then the whole run fast, under 15s). Target for `last`: a skip rate under 50%.
- **puzzle** — "find the only N-apple 10" on a practice board, 7-second countdown, then the box is revealed.

Practice boards only (library index 365+), so no video ever shows a daily board.

Run: `python3 marketing/daily.py build` → post the printed `url` with `caption` (Instagram) and `youtube_title` / `description` (YouTube) → `python3 marketing/daily.py cleanup '{"instagram":"<id>","youtube":"<id>"}'`.

Learning: `daily.py stats` saves Instagram's views, skip rate (left in the first 3 seconds) and share of the video watched, frozen at the first reading 48h after posting. `daily.py report` ranks formats, openings and hooks by them.
