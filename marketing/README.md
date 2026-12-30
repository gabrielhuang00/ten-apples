# Automated shorts

Daily faceless shorts made entirely from the game itself, posted to Instagram Reels and YouTube Shorts.

Formats follow the shared content playbook and are picked by past results (`choose()` in daily.py):
- **pause** — a box hops over the board; pause it when the apples add up to 10. The 10s it crossed are shown at the end.
- **levels** — find the only 10, on an easy, a hard and an expert board. Asks which level beat you.
- **series** — "attempt N until a computer clears all 170 apples". Opens on the apples it got stuck with, then shows the run in under 15 seconds. Always labelled as a computer.
- **list** — a countdown of five original answers over a round, number one last. Scripts are in lists.json, each used once; add more there. Never copy someone else's post.

Layout: all text sits between Instagram's header and its caption area, and left of its buttons.

Practice boards only (library index 365+), so no video ever shows a daily board.

Run: `python3 marketing/daily.py build` → post the printed `url` with `caption` (Instagram) and `youtube_title` / `description` (YouTube) → `python3 marketing/daily.py cleanup '{"instagram":"<id>","youtube":"<id>"}'`.

Learning: `daily.py stats` saves Instagram's views, skip rate (left in the first 3 seconds) and share of the video watched, frozen at the first reading 48h after posting. `daily.py report` ranks formats and hooks by them, against the skip-rate target set before posting.
