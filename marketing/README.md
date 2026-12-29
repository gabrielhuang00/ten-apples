# Automated shorts

Daily faceless shorts made entirely from the game itself, posted to Instagram Reels and YouTube Shorts.

Formats (alternate by day):
- **solve** — a computer player clears a practice board, sped up with pops; ends on its score ("can you beat a computer?"). Always labelled as a computer.
- **puzzle** — "find the only N-apple 10" on a practice board, 7-second countdown, then the box is revealed.

Practice boards only (library index 365+), so no video ever shows a daily board.

Run: `python3 marketing/daily.py build` → post the printed `url` with `caption` (Instagram) and `youtube_title` / `description` (YouTube) → `python3 marketing/daily.py cleanup '{"instagram":"<id>","youtube":"<id>"}'`.
