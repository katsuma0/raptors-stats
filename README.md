# The North Board

An unofficial, fan-made Toronto Raptors stats board. It rebuilds itself after every game: every
player's stat line, the box score, shot charts, highlights, standings and the schedule, on a page
built to feel like an arena scoreboard on a phone, a tablet or a laptop.

**Site:** https://katsuma0.github.io/raptors-stats/ (GitHub forwards this to the custom domain
when one is set up)

## Put it online (one time, about a minute)

Open the repository's **Settings → Pages** and pick either source under **Build and deployment**.
Both keep the site up to date on their own:

- **GitHub Actions** (recommended). The update job publishes the site itself, right after each
  scrape. Nothing else to choose.
- **Deploy from a branch.** Choose the default branch and the **/docs** folder. If the folder is
  left on **/ (root)** the site still works: its address forwards to `…/docs/`, where the board
  lives. Switching to `/docs` later gives the shorter address, and old `…/docs/` links keep
  working.

Then open the **Actions** tab, pick **Update stats & deploy** and press **Run workflow** (or
simply wait for the next scheduled run, at most 20 minutes away).

Pick the setup before sharing the address widely: people who subscribe to the season calendar
keep the exact address they subscribed with.

## What is on it

| Section | What you get |
| --- | --- |
| **Hero / next tip** | Record, streak, standing, countdown to the next game, last result |
| **Last game** | Final score by quarter, the full box score for both teams with every stat line, scoring flow, team comparison, shot chart, top performers and the game's highlight videos |
| **Live** | While the Raptors are playing, the score, clock, box score and shot chart refresh every 12 seconds in the browser, with no page reload |
| **Roster** | Every player with headshot, number, position and season averages; injuries are flagged |
| **Player pages** | Season averages and totals, shooting splits, career highs this season, a sortable game log, a form chart and a shot chart for each player |
| **Leaders and season** | Team leaders per category, home/road and close-game splits, results strip, scoring trends |
| **Schedule** | Month calendar and list of every game; each game can be added to Google Calendar, Apple Calendar or Outlook, or you can subscribe to the whole season (`data/raptors.ics`) |
| **Standings** | Both conferences with the Raptors' line picked out |
| **Highlights and news** | Official Raptors and NBA YouTube videos matched to each game, and the latest headlines with links |

Every past game has its own page (`#/game/<id>`) and every player has one (`#/player/<id>`), so
links can be shared.

## How the updates work

One workflow, [`.github/workflows/update.yml`](.github/workflows/update.yml), wakes up every
20 minutes. Most runs finish in seconds without a single request, because the scraper first reads
the schedule it already has and only goes to work when something is due:

| When | What happens |
| --- | --- |
| From 10 minutes before tip-off | Watches the scoreboard for the final buzzer |
| At the final buzzer | First pass: the box score and every player's stat line are published |
| About 1 h 45 min after the game | Settle pass: picks up the league's stat corrections, plus the highlight videos |
| About 10 hours after the game | Final pass: last corrections, late highlight uploads |
| Every 6 hours | Schedule, roster, injuries, standings and news |
| Every 7 days | A heartbeat, so the schedule keeps running through the off-season |

Before anything is committed, `scripts/validate-data.mjs` checks the whole data set: scores must add
up by quarter, every player's points must match their makes, season totals must equal the sum of
the box scores, the calendar must be well formed, and so on. If a check fails, nothing is published
and the next run tries again, so a bad response from upstream can never replace good data.

During a game the page itself talks to ESPN's public scoreboard, so live numbers do not wait for
the scheduled job.

### Optional: highlights for every past game

The scraper reads the official channels' public feeds, which list only their most recent uploads.
To backfill highlights for the whole season, create a YouTube Data API key and save it as a
repository secret named `YOUTUBE_API_KEY` (**Settings → Secrets and variables → Actions**), then
run the workflow once with mode **full**. The key is only ever read from that secret.

## Run it locally

Node 20 or newer; there is nothing to install.

```bash
npm run dev
```

Serves the site at http://localhost:4173.

```bash
npm test
```

Runs the tests (scheduling decisions, ESPN normalisation, aggregation, highlight matching,
calendar output, data validation and the site's own wiring).

```bash
npm run scrape
```

Runs the same smart pass as the scheduled job; `npm run scrape:full` refreshes everything.
`node scripts/scrape.mjs --help` lists the other switches (`--game <id>`, `--dry-run`, `--now`).

```bash
node scripts/validate-data.mjs
```

Checks the published data.

Two URL switches help when working on the page:

- `?demo=live` replays the last game as if it were being played now.
- `?still` turns the motion off (the page also respects the system's reduced-motion setting).

## How it is built

```
index.html             a signpost to docs/, for when Pages publishes the whole repository
docs/                  the site (GitHub Pages serves this folder as-is; no build step)
  index.html
  css/  js/            vanilla CSS and ES modules
  data/                JSON written by the scraper, one file per game in data/games/
  vendor/              GSAP and Lenis, vendored (see docs/vendor/README.md)
scripts/
  scrape.mjs           the scraper
  lib/                 scheduling decisions, sources, aggregation, highlights, calendar, checks
  validate-data.mjs    the gate in front of every data commit
  DATA_CONTRACT.md     the shape of every file in docs/data
tests/                 node --test
```

## If something looks wrong

- **The site is not published.** Check **Settings → Pages**: a source must be chosen (see above).
  Each run's summary says so when Pages is off.
- **The address shows a plain page or this README instead of the board.** Pages is publishing a
  branch that does not have the site yet, or an old copy. Point it at the default branch, or
  switch Source to **GitHub Actions**.
- **The deploy job says the branch is not allowed to deploy.** Open **Settings → Environments →
  github-pages** and add the repository's default branch under *Deployment branches*. This can
  happen after the default branch is renamed or changed.
- **A game is missing.** Run the workflow by hand with mode **full**; it fetches every finished
  game that has no box score yet.
- **Scheduled runs are late.** GitHub delays scheduled jobs when it is busy, typically by a few
  minutes. The site shows when its data was last updated.

## Credits

Scores, box scores, schedule, standings, headshots and headlines come from ESPN's public
endpoints; videos are the official uploads of the Toronto Raptors and NBA YouTube channels, shown
with YouTube's own player. News items show a headline and a short summary and link to the full
story at the source.

This is a fan project. It is not affiliated with, endorsed by or sponsored by the Toronto
Raptors, Maple Leaf Sports & Entertainment, the NBA, ESPN or YouTube. Team names, logos and
player likenesses belong to their owners.
