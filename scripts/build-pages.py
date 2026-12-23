"""Static content pages (guides, about, contact, legal). Run: python3 scripts/build-pages.py"""
import re, os
AD = '  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4940308753521485" crossorigin="anonymous"></script>\n'
NAV = '<nav class="top"><a class="home" href="/">← Fruitbox</a><span class="links"><a href="/how-to-play">How to play</a> · <a href="/strategy">Strategy</a> · <a href="/numbers">By the numbers</a> · <a href="/faq">FAQ</a> · <a href="/about">About</a></span></nav>'
FOOT = '<footer><a href="/">Play Fruitbox</a> · <a href="/how-to-play">How to play</a> · <a href="/strategy">Strategy</a> · <a href="/numbers">By the numbers</a> · <a href="/faq">FAQ</a> · <a href="/whats-new">What\'s new</a> · <a href="/about">About</a> · <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>'

def page(slug, title, desc, h1, sub, body, ads=True, cta=True):
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>{title}</title>
  <meta name="description" content="{desc}" />
  <link rel="canonical" href="https://fruitbox.dev/{slug}" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Fruitbox" />
  <meta property="og:title" content="{title}" />
  <meta property="og:description" content="{desc}" />
  <meta property="og:url" content="https://fruitbox.dev/{slug}" />
  <meta property="og:image" content="https://fruitbox.dev/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="stylesheet" href="/legal.css" />
{AD if ads else ''}</head>
<body>
<main>
  {NAV}
  <article>
    <h1>{h1}</h1>
    <p class="date">{sub}</p>
{body}
{'    <p class="cta"><a class="play" href="/">Play today\'s board</a></p>' if cta else ''}
  </article>
  {FOOT}
</main>
</body>
</html>
'''

P = {}

P['how-to-play'] = ('How to play Fruitbox · Make 10 apple puzzle rules',
 'How to play Fruitbox, the free daily apple puzzle: drag a box around apples that add up to exactly 10. Rules, scoring, game modes, controls and a worked example.',
 'How to play Fruitbox', 'The daily apple puzzle: make 10, clear the crate.', '''
    <p>Fruitbox is a free number puzzle you play in your browser, on a phone, tablet or computer, with nothing to install. The board is a crate of 170 apples in 10 rows of 17, each showing a number from 1 to 9. Your job is to clear as many apples as you can before the clock runs out.</p>

    <h2>The one rule: make exactly 10</h2>
    <p>Drag a box over the board. Every apple inside the box counts. When the numbers inside add up to exactly 10, the box turns green; let go and those apples are cleared. If the total is anything else, nothing happens and you can try again straight away. There is no penalty for a wrong box.</p>
    <ul>
      <li><b>Pairs:</b> 1+9, 2+8, 3+7, 4+6 and 5+5. Two apples side by side or one above the other.</li>
      <li><b>Bigger groups:</b> three or more apples also work, as long as they fit in one rectangle: 2+3+5, 1+2+3+4, 1+1+1+7.</li>
      <li><b>Gaps count as zero:</b> cleared spaces add nothing, so a later box can stretch across empty spots to join apples that started far apart.</li>
    </ul>

    <h2>A worked example</h2>
    <p>Imagine one row reads <b>3 6 4 2 8</b>. The 6 and 4 next to each other make 10, so you clear them. The row is now <b>3 · · 2 8</b>. The 2 and 8 already make 10. But a box from the 3 to the 2 now holds 3 + 0 + 0 + 2 = 5, so that isn't a move yet. Look up and down: if a 5 sits right above the 3 and 2, one box over both rows adds up to 10 and clears three apples at once. Seeing those combinations is the whole game.</p>

    <h2>Scoring</h2>
    <p>Each apple you clear is one point, so a box of four apples is worth twice a pair. Clear all 170 for a perfect crate. Quick clears in a row build a combo; keep it going and the crate catches fire. The fire is just for show, but it's a good sign you've found your rhythm.</p>

    <h2>Game modes</h2>
    <ul>
      <li><b>Daily board:</b> one board a day, the same for everyone, with a 2-minute clock. Your first run counts for the leaderboard and your streak. After that you can replay the same board as practice; practice never changes your official score.</li>
      <li><b>Classic:</b> a fresh board and 2 minutes, as many times as you like.</li>
      <li><b>Zen:</b> no clock. Take your time and plan a full clear.</li>
      <li><b>1v1:</b> race a friend (send them an invite link) or a random player on the same board, with both scores live.</li>
    </ul>

    <h2>Controls</h2>
    <p>Drag with your finger, mouse, trackpad or stylus. On a phone, Fruitbox is forgiving: if your box just misses an apple, or runs slightly past a group that makes 10, it snaps to the box you meant and shows a dashed outline before you let go. On a computer the box follows your pointer exactly.</p>

    <h2>Leaderboard and replays</h2>
    <p>The home screen shows today's top scores. Every run on the leaderboard has a replay you can watch move by move, and they unlock once you've played the day's board yourself, so nobody can study the best run before their one official try. You can also watch and share a replay of any of your own games from the results screen.</p>
''')

P['strategy'] = ('Fruitbox strategy · How to score higher in the apple make-10 game',
 'A complete strategy guide for Fruitbox and other apple sum-to-10 puzzles: openings, bigger groups, using gaps, avoiding stranded 9s, combos and how to practise.',
 'Fruitbox strategy guide', 'How to score higher in Fruitbox and other make-10 apple puzzles.', '''
    <p>Two minutes goes fast. Most players start around 60 to 90 points; strong players regularly pass 140. The difference is rarely raw arithmetic speed. It is a handful of habits about where you look and which boxes you take first.</p>

    <h2>1. Make the pairs automatic</h2>
    <p>1+9, 2+8, 3+7, 4+6 and 5+5 should jump out without counting. Across the 3,000 boards in our library, about two thirds of the valid boxes on a fresh board are pairs (see <a href="/numbers">Fruitbox by the numbers</a>), so pair-spotting speed sets your baseline. A good drill is Classic mode where you only allow yourself pairs for the first 30 seconds.</p>

    <h2>2. Sweep the board in one direction</h2>
    <p>Jumping around the crate wastes time re-reading numbers you've already checked. Pick a pattern, such as left to right a few columns at a time, and sweep it. You'll spot more combinations, and when you reach the far edge, the area you started in will have changed enough to be worth a second pass.</p>

    <h2>3. Take bigger groups when they're there</h2>
    <p>Every apple is a point, so a box of three or four small numbers (1+2+3+4, 2+2+6, 1+1+3+5) is worth more than a pair and clears more of the crate. Small numbers are also the most plentiful: 1s make up about 15% of all apples and 9s only about 8%. Low numbers clustered together are where three- and four-apple boxes hide.</p>

    <h2>4. Don't strand the big numbers</h2>
    <p>A 9 can only ever be cleared with a 1 (or, late in the round, a 1 reached across empty gaps). An 8 needs a 2 or two 1s. Before you use a 1 or a 2 in some other box, glance around: if it's the only partner near a 9 or an 8, you may be throwing that apple away for the rest of the round. Strong players clear 9s and 8s early, while partners are still around them.</p>

    <h2>5. Use the gaps</h2>
    <p>Cleared spaces count as zero. Once a few apples are gone, a long thin box can reach across empty spots to join a 3 and a 7 that started far apart. In the second half of a round, most of the remaining clears are gap clears, so start scanning for lines and columns with only two or three apples left in them.</p>

    <h2>6. Look in both directions</h2>
    <p>Vertical pairs are almost exactly as common as horizontal ones, but most people read the board like text and miss them. Make a habit of checking straight up and down from every number you look at. It roughly doubles the boxes you notice.</p>

    <h2>7. Keep a rhythm for combos</h2>
    <p>Clears in quick succession build a combo, and a long combo sets the crate on fire. Small, fast clears keep a combo alive better than long searches for a perfect box. If you've stared at one area for more than a few seconds, move on and come back.</p>

    <h2>8. The last 20 seconds</h2>
    <p>Late in the round, stop planning and take anything that adds up. Read your score out loud if it helps you focus. This is also when wide boxes through big gaps pay off: scan whole rows and columns, not just neighbours.</p>

    <h2>9. On the daily board, accuracy beats speed</h2>
    <p>Only your first daily run counts, so don't rush into a box that strands a 9 just to save half a second. Practise speed in Classic, and use Zen to study a board with no clock at all. After your official run you can replay the day's board as practice and try a different opening.</p>

    <h2>10. Learn from the best runs</h2>
    <p>Every daily leaderboard entry has a replay. Step through a top run one clear at a time to see which groups strong players take first, and how early they deal with the big numbers.</p>

    <h2>Phone, trackpad or mouse?</h2>
    <p>All three work, and the game adjusts to each. Phones get the most forgiving snapping, which helps with small apples. A mouse is the most precise for long, thin gap boxes. If you play on a laptop trackpad, try dragging with one finger while the other hand rests, rather than click-and-hold with one hand.</p>
''')

P['numbers'] = ('Fruitbox by the numbers · What 3,000 apple boards tell us',
 'Original statistics from 3,000 Fruitbox boards: how often each number appears, how many moves a board starts with, how big the boxes are, and how close a computer gets to a perfect 170.',
 'Fruitbox by the numbers', 'What we learned by analysing all 3,000 boards in the Fruitbox library.', '''
    <p>Every Fruitbox board, from the daily board to Classic and 1v1, comes from a library of 3,000 boards. We ran every one of them through a small analysis program to answer the questions players ask most: which numbers are common, how many moves a board really offers, and whether a perfect clear is realistic. Here is what came out.</p>

    <h2>Small numbers are the most common</h2>
    <p>Apples are not spread evenly across 1 to 9. The lower the number, the more often it appears:</p>
    <table>
      <thead><tr><th>Number</th><th>Share of all apples</th><th>Its only pair partner</th></tr></thead>
      <tbody>
        <tr><td>1</td><td>14.7%</td><td>9</td></tr>
        <tr><td>2</td><td>13.4%</td><td>8</td></tr>
        <tr><td>3</td><td>12.6%</td><td>7</td></tr>
        <tr><td>4</td><td>11.6%</td><td>6</td></tr>
        <tr><td>5</td><td>10.8%</td><td>5</td></tr>
        <tr><td>6</td><td>10.1%</td><td>4</td></tr>
        <tr><td>7</td><td>9.5%</td><td>3</td></tr>
        <tr><td>8</td><td>8.8%</td><td>2</td></tr>
        <tr><td>9</td><td>8.4%</td><td>1</td></tr>
      </tbody>
    </table>
    <p>That tilt matters. There are more small numbers than big ones, so every big number has more potential partners than it needs, and the extra small numbers are what make three- and four-apple boxes possible. It also means a board where the 1s get used up carelessly is a board full of stuck 9s.</p>

    <h2>Every board adds up to a multiple of 10</h2>
    <p>Add up all 170 apples on any board in the library and the total is always a multiple of 10: 3,000 out of 3,000 boards. That is what makes a perfect clear possible in principle, because every box you clear removes exactly 10. It doesn't promise a perfect clear is possible in practice, as you'll see below.</p>

    <h2>A fresh board offers about 82 moves</h2>
    <p>Before you touch anything, a typical board has <b>82</b> different boxes that add up to exactly 10. The sparsest board in the library starts with 54 and the richest with 109. Most of those overlap, so taking one box usually destroys several others, which is why the order you clear in matters so much.</p>
    <p>Here is how big those starting boxes are, counted across all 3,000 boards:</p>
    <table>
      <thead><tr><th>Apples in the box</th><th>Share of starting moves</th></tr></thead>
      <tbody>
        <tr><td>2 (a pair)</td><td>65.2%</td></tr>
        <tr><td>3</td><td>22.8%</td></tr>
        <tr><td>4</td><td>10.2%</td></tr>
        <tr><td>5</td><td>1.3%</td></tr>
        <tr><td>6 or more</td><td>0.4%</td></tr>
      </tbody>
    </table>
    <p>Pairs dominate, but roughly a third of all opening moves use three or more apples. Players who only look for pairs are ignoring a third of the board.</p>
    <p>Pairs also split almost exactly evenly by direction: 51% sit side by side and 49% sit one above the other. If you only scan rows, you are missing half the pairs.</p>

    <h2>How close can a computer get to 170?</h2>
    <p>We also had a simple computer player work through 600 of the boards with no time limit at all.</p>
    <ul>
      <li><b>The simplest strategy</b>, always taking the first valid box it finds, averaged <b>145</b> points, ranging from 121 to 165.</li>
      <li><b>A smarter search</b>, trying 30 different random orders that favour small boxes and keeping the best, averaged <b>154.5</b>. It reached 150 or more on 82% of boards.</li>
      <li><b>A perfect 170</b> turned up on just <b>1 board in 600</b>.</li>
    </ul>
    <p>Two lessons for human players. First, a score in the 140s within two minutes is genuinely excellent: it matches a computer that never runs out of time. Second, a perfect crate is rare even with unlimited attempts, so if you ever clear one, screenshot it.</p>

    <h2>How we measured</h2>
    <p>Number frequencies and totals cover all 3,000 boards. "Starting moves" counts every rectangle on a fresh board whose apples add up to exactly 10. The computer-player results come from the first 600 boards in the library, and the "smarter search" is a lower bound on what's possible, not the true maximum: a cleverer program could do better.</p>
''')

P['faq'] = ('Fruitbox FAQ · Daily apple puzzle questions',
 'Answers about Fruitbox: is it free, when the daily board changes, practice runs, playing friends 1v1, replays, saving progress and adding it to your home screen.',
 'Fruitbox FAQ', 'Answers to common questions about Fruitbox.', '''
    <h2>What is Fruitbox?</h2>
    <p>A free browser puzzle game: drag a box around apples whose numbers add up to exactly 10 to clear them, and clear as many of the 170 apples as you can. It works on phones, tablets and computers with nothing to install. <a href="/how-to-play">Full rules here</a>.</p>

    <h2>Is it free?</h2>
    <p>Yes, completely. Ads keep it free, and they never appear while you're playing a round.</p>

    <h2>When does the daily board change?</h2>
    <p>At midnight, your local time. Everyone plays the same board that day, and your first run is the one that counts for the leaderboard and your streak.</p>

    <h2>Can I play the daily board again?</h2>
    <p>Yes, as practice, as many times as you like. Practice runs never change your official score, streak or leaderboard spot.</p>

    <h2>Why are leaderboard replays locked?</h2>
    <p>Replays of other players' daily runs unlock after you've played that day's board yourself. Otherwise anyone could watch the best run first and copy it on their one official try.</p>

    <h2>How do I play with a friend?</h2>
    <p>Tap <b>Play a friend</b>, copy the invite link and send it. When you're both in the room and ready, a 3-2-1 countdown starts and you race on the same board with live scores. <b>Quick match</b> pairs you with a random player instead.</p>

    <h2>Can every apple be cleared?</h2>
    <p>Sometimes, but rarely. Every board's apples add up to a multiple of 10, so a perfect clear is possible in principle, yet a computer search with unlimited time found one on only 1 board in 600. See <a href="/numbers">Fruitbox by the numbers</a> and the <a href="/strategy">strategy guide</a>.</p>

    <h2>Can I watch or share a replay?</h2>
    <p>Yes. Every run can be replayed at real speed or one clear at a time, and you can copy a link so anyone can watch it. Replays are checked against the game's rules before they play, so a shared replay can't be faked.</p>

    <h2>Does it work on my phone's home screen?</h2>
    <p>You can add Fruitbox to your home screen from your browser's share or menu button, and it opens full screen like an app. Leaderboards and 1v1 need a connection.</p>

    <h2>Where is my progress saved?</h2>
    <p>In your browser, on your device. Clearing your browser data resets it. See the <a href="/privacy">privacy policy</a> for details.</p>

    <h2>I found a bug or have an idea.</h2>
    <p>Please tell us. Details are on the <a href="/contact">contact page</a>.</p>
''')

P['about'] = ('About Fruitbox · The daily make-10 apple puzzle',
 'Fruitbox is a free daily number puzzle made by an independent developer. What it is, what makes it different, and where the idea comes from.',
 'About Fruitbox', 'A small, free puzzle game made by one developer.', '''
    <p>Fruitbox is a free browser game built around one simple rule: draw a box around apples that add up to exactly 10. It is made and run by a single independent developer, and it launched on December 14, 2026.</p>

    <h2>Where the idea comes from</h2>
    <p>Make-10 apple puzzles have been popular for years, especially in Japan and Korea, where versions of the "apple game" are a common quick break between classes and meetings. Fruitbox is our take on that classic idea, built from scratch for modern phones and browsers, with a few things we always wished those games had.</p>

    <h2>What makes Fruitbox different</h2>
    <ul>
      <li><b>A daily board for everyone.</b> Everyone in the world gets the same board each day, with one official try and a shared leaderboard, so there's something to compare at school or work.</li>
      <li><b>Real-time 1v1.</b> Send a friend a link and race on the same board with both scores live, or get matched with a stranger.</li>
      <li><b>Replays you can trust.</b> Every run is saved as a replay you can watch move by move or share as a link, and every replay is checked against the rules, so leaderboard scores are real.</li>
      <li><b>Built for touch.</b> Box-drawing snaps to what you meant on a phone and stays precise with a mouse, so the game feels fair on any device.</li>
      <li><b>No account, no install.</b> Open the page and play. Your progress stays in your browser.</li>
    </ul>

    <h2>Guides</h2>
    <p>New to the game? Start with <a href="/how-to-play">How to play</a>. Want a higher score? Read the <a href="/strategy">strategy guide</a>. Curious how the boards work? <a href="/numbers">Fruitbox by the numbers</a> has statistics from all 3,000 boards in the library.</p>

    <h2>How Fruitbox stays free</h2>
    <p>Fruitbox is supported by ads shown around the game and between rounds, never while you're playing. There are no in-app purchases.</p>

    <h2>Get in touch</h2>
    <p>Bug reports, board suggestions and feedback are all welcome. See the <a href="/contact">contact page</a>.</p>
''')

P['contact'] = ('Contact Fruitbox',
 'How to contact the Fruitbox developer with bug reports, feedback, privacy questions or press enquiries.',
 'Contact', 'We read every message.', '''
    <p>Fruitbox is made by one developer, so your message goes straight to the person who builds the game.</p>

    <h2>Email</h2>
    <p><a href="mailto:privacy@fruitbox.dev">privacy@fruitbox.dev</a></p>
    <p>Use this address for anything: bug reports, feedback, ideas for new modes, privacy requests about your data, or press questions.</p>

    <h2>Reporting a bug</h2>
    <p>It helps a lot to include:</p>
    <ul>
      <li>what device and browser you were using (for example "iPhone, Safari" or "Windows laptop, Chrome")</li>
      <li>which mode you were playing and roughly when</li>
      <li>if it happened during a round, the replay link from the results screen (tap Watch replay, then Copy link)</li>
    </ul>
''', False, False)

P['whats-new'] = ("What's new in Fruitbox",
 'Updates and new features in Fruitbox, the free daily make-10 apple puzzle.',
 "What's new", 'Recent updates to Fruitbox, newest first.', '''
    <h2>December 23, 2026</h2>
    <ul>
      <li>New guide: <a href="/numbers">Fruitbox by the numbers</a>, with statistics from all 3,000 boards.</li>
      <li>A longer <a href="/strategy">strategy guide</a>, plus new <a href="/about">About</a> and <a href="/contact">Contact</a> pages.</li>
    </ul>

    <h2>December 19, 2026</h2>
    <ul>
      <li>Today's top scores now show right on the home screen, with the time of each run and a replay. Replays unlock once you've played the day's board.</li>
      <li>After a daily run, the results screen now leads straight into a Classic game or a no-stakes practice run of the same board.</li>
    </ul>

    <h2>December 15, 2026</h2>
    <ul>
      <li>Added the <a href="/how-to-play">How to play</a>, <a href="/strategy">Strategy</a> and <a href="/faq">FAQ</a> guides.</li>
    </ul>

    <h2>December 14, 2026</h2>
    <ul>
      <li>Fruitbox launched with the daily board, Classic, Zen, 1v1 against friends or random players, leaderboards and shareable replays.</li>
    </ul>
''')

for slug,(t,d,h1,sub,body,*rest) in P.items():
    ads = rest[0] if len(rest)>0 else True
    cta = rest[1] if len(rest)>1 else True
    open(f'public/{slug}.html','w').write(page(slug,t,d,h1,sub,body,ads,cta))

# legal pages: keep their text, swap nav/footer, drop the ad script (no ads on thin legal pages)
for slug in ['privacy','terms']:
    p=f'public/{slug}.html'; s=open(p).read()
    s=s.replace(AD,'')
    s=re.sub(r'<nav class="top">.*?</nav>', NAV, s, flags=re.S) if '<nav class="top">' in s else s
    s=re.sub(r'<footer>.*?</footer>', FOOT, s, flags=re.S) if '<footer>' in s else s
    open(p,'w').write(s)

urls=['','how-to-play','strategy','numbers','faq','about','whats-new','contact','privacy','terms']
open('public/sitemap.xml','w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+''.join(f'  <url><loc>https://fruitbox.dev/{u}</loc><lastmod>2026-12-23</lastmod></url>\n' for u in urls)+'</urlset>\n')
