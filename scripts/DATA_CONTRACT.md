# Data contract

Everything the site renders comes from static JSON in `docs/data/`, written by `scripts/scrape.mjs`
and read by the browser. This file is the single source of truth for those shapes. The scraper and
the front end are developed against it independently, so **do not change a field without updating
both sides**.

Conventions

- All ids are **strings** (ESPN ids). The Raptors' ESPN team id is `"28"`, abbreviation `TOR`.
- All instants are UTC ISO-8601 strings parseable by `new Date()` (ESPN style `2026-12-11T01:00Z` is fine).
  The browser converts to the visitor's time zone. "Local game date" for matching/labels means the
  date in `America/Toronto`.
- Numbers are numbers, not strings. Percentages are 0–100 with one decimal (`48.5`), `null` when the
  denominator is 0. Averages are rounded to one decimal.
- Every top-level file carries `schema` (currently `1`) and `generatedAt`. A file is only rewritten
  when something other than `generatedAt`/`scrapedAt` changed, so git history stays meaningful.
- `tor` always means the Raptors' side, `opp` the opponent, regardless of home/away.
- Stat keys used everywhere (box lines, totals, averages):
  `min pts reb ast stl blk tov fgm fga tpm tpa ftm fta oreb dreb pf plusMinus`
  (`tp*` = three-pointers, `tov` = turnovers).

```ts
type ISO = string;
type TeamRef = {
  id: string; abbr: string;          // "15", "MIL"
  name: string;                      // "Milwaukee Bucks"
  short: string;                     // "Bucks"
  location: string;                  // "Milwaukee"
  logo: string;                      // https://a.espncdn.com/i/teamlogos/nba/500/mil.png
  color: string; altColor: string;   // hex without '#', e.g. "00471b"
};
type StatLine = {                    // numeric box-score line
  min: number; pts: number; reb: number; ast: number; stl: number; blk: number; tov: number;
  fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  oreb: number; dreb: number; pf: number; plusMinus: number;
};
type Highlight = {
  provider: 'youtube';
  id: string;                        // YouTube video id
  title: string;
  channel: string;                   // "Toronto Raptors" | "NBA" | ...
  publishedAt: ISO;
  kind: 'game' | 'extended' | 'postgame' | 'player' | 'other';
  thumb: string;                     // https://i.ytimg.com/vi/<id>/hqdefault.jpg
  url: string;                       // https://www.youtube.com/watch?v=<id>
  gameId: string | null;
};
```

## `meta.json`

```ts
{
  schema: 1, generatedAt: ISO,
  siteUrl: string,                   // "https://<owner>.github.io/<repo>/" (best effort)
  season: { year: 2027, display: "2026-27", type: 2, typeName: "Regular Season" },
  team: TeamRef & { venue: string; coach: string | null },
  record: {
    wins: number; losses: number; pct: number;      // pct 0–1, 3 decimals
    home: string; road: string; conf: string; div: string; l10: string;   // "5-7"
    streak: string;                  // "W2"
    seed: number | null;             // conference seed
    gb: string;                      // games behind conference leader, "-" when leading
    ppg: number; oppg: number; diff: number;
    standingSummary: string | null;  // "4th in Atlantic Division"
  },
  lastGameId: string | null,         // most recent completed game that has a detail file
  nextGameId: string | null,         // next game not yet completed (may be in progress)
  counts: { played: number; remaining: number; total: number },
  highlights: {
    raptorsUploadsPlaylist: string;  // YouTube playlist id of the official channel's long-form uploads
    channelUrl: string;
  },
  updatePolicy: { settleMinutes: number; finalPassHours: number }   // for the "how fresh is this" label
}
```

## `schedule.json`

```ts
{ schema: 1, generatedAt: ISO, games: ScheduleGame[] }   // chronological; preseason + regular season + play-in + playoffs

type ScheduleGame = {
  id: string; date: ISO; timeTBD: boolean;
  seasonType: 1 | 2 | 3 | 5;         // 1 preseason, 2 regular, 3 playoffs, 5 play-in
  seasonTypeName: string;
  countsForStats: boolean;           // false for preseason, play-in and the NBA Cup championship game
  home: boolean;                     // Raptors are the home team
  neutral: boolean;
  opp: TeamRef;
  venue: { name: string; city: string | null; state: string | null };
  broadcasts: string[];              // e.g. ["TSN", "NBA League Pass"], may be empty
  note: string | null;               // e.g. "NBA Cup - Group Play"
  status: {
    state: 'pre' | 'in' | 'post';
    detail: string;                  // "Final", "Final/OT", "Sun, December 13th at 3:30 PM EST", "Postponed"
    completed: boolean;
    postponed: boolean;
  };
  result: null | { win: boolean; tor: number; opp: number; margin: number; ot: number };   // ot = number of overtime periods
  recordAfter: string | null;        // Raptors' record after this game, "10-13"
  leaders: null | {                  // Raptors' leaders in this game (completed games only)
    pts: { id: string; name: string; value: number };
    reb: { id: string; name: string; value: number };
    ast: { id: string; name: string; value: number };
  };
  links: { espn: string; youtubeSearch: string };
  hasDetail: boolean;                // docs/data/games/<id>.json exists
  settled: boolean;                  // the post-game settle pass has run (stats are final)
  highlights: Highlight[];           // matched videos, best first ('game' kind first)
};
```

## `players.json`

Everyone on the current roster **plus** anyone who appeared in a Raptors box score this season.

```ts
{ schema: 1, generatedAt: ISO, teamGames: number, players: Player[] }   // sorted by stats.avg.pts desc, no-stat players last

type Player = {
  id: string; name: string; first: string; last: string; short: string;   // "S. Barnes"
  slug: string;
  jersey: string | null;
  pos: string;                       // "G" | "F" | "C" | "G-F" ...
  posName: string;                   // "Forward"
  headshot: string | null;           // https://a.espncdn.com/i/headshots/nba/players/full/<id>.png (600x436 transparent PNG)
  onRoster: boolean;
  bio: {
    height: string | null;           // "6' 8\""
    heightIn: number | null;
    weight: string | null;           // "237 lbs"
    weightLb: number | null;
    age: number | null; dob: ISO | null;
    birthPlace: string | null;       // "Toronto, ON"
    country: string | null;          // "Canada"
    canadian: boolean;               // born in Canada or Canadian citizenship
    college: string | null;
    experience: number | null;       // completed NBA seasons; 0 = rookie
    debutYear: number | null;
  };
  injury: null | { status: string; date: ISO | null; detail: string | null };   // status "Out" | "Day-To-Day" | ...
  links: { espn: string };
  stats: SeasonStats | null;         // regular season (games with countsForStats); null when no appearances
  playoffs: SeasonStats | null;      // seasonType 3 only; null until the Raptors play a playoff game
};

type Mini = { gp: number; min: number; pts: number; reb: number; ast: number; fgPct: number | null; tpPct: number | null };  // per-game averages

type SeasonStats = {
  gp: number; gs: number;            // games played (min > 0 or any stat), games started
  totals: StatLine;
  avg: StatLine;                     // per game, 1 decimal
  pct: { fg: number | null; tp: number | null; ft: number | null; efg: number | null; ts: number | null };
  per36: { pts: number; reb: number; ast: number; stl: number; blk: number; tov: number };
  adv: {
    usg: number | null;              // usage %, estimated from box scores
    astTo: number | null;            // assist/turnover ratio
    gameScore: number;               // average Hollinger game score
    stocks: number;                  // steals + blocks per game
  };
  highs: {                           // season highs (ties → most recent)
    [K in 'pts' | 'reb' | 'ast' | 'stl' | 'blk' | 'tpm' | 'min']: { value: number; gameId: string } | null
  };
  dd: number; td: number;            // double-doubles, triple-doubles
  last5: Mini | null;                // last five games played
  trend: { pts: number; reb: number; ast: number };   // last5 average minus season average
  teamRank: { pts: number; reb: number; ast: number; stl: number; blk: number; tpm: number; min: number };  // rank among Raptors by per-game average (1 = best)
  splits: {
    home: Mini | null; away: Mini | null; wins: Mini | null; losses: Mini | null;
    starter: Mini | null; bench: Mini | null;
    byMonth: { month: string /* "2026-11" */; label: string /* "Nov" */; line: Mini }[];
  };
  zones: ShotZones | null;           // from play-by-play shot locations
  log: GameLine[];                   // chronological, one per team game in which the player was listed (incl. DNP)
};

type GameLine = StatLine & {
  gameId: string; date: ISO; opp: string;          // opponent abbreviation
  home: boolean; win: boolean; score: string;      // "130-119" (Raptors first)
  played: boolean; dnpReason: string | null; starter: boolean;
  gameScore: number;
};

type ShotZones = {                   // made/attempted by floor zone
  ra: [number, number];              // restricted area
  paint: [number, number];           // paint, non-RA
  mid: [number, number];             // mid-range
  corner3: [number, number];
  above3: [number, number];          // above-the-break three
};
```

## `shots.json`

Season shot locations for Raptors players (regular season), compact. Loaded lazily.

```ts
{
  schema: 1, generatedAt: ISO,
  games: string[],                   // game ids; shot rows reference them by index
  players: { [playerId: string]: [x: number, y: number, made: 0 | 1, value: 2 | 3, gameIdx: number][] }
}
```

Court coordinates (same frame for both teams, as ESPN provides them): feet, `x` 0–50 across the
court (25 = middle), `y` up the court from the basket; the hoop is at about `(25, 1)`, the baseline at
`y ≈ -4.25`, the three-point arc has radius 23.75 around the hoop with the corners at `x = 3` and
`x = 47`. Heaves can have `y > 47`. Shots without a location (free throws, missing data) are omitted.

## `games/<id>.json`

Produced by `normalizeSummary()` in `docs/js/shared/espn-normalize.js`. **The same function is used in
the browser on a live ESPN response**, so a game in progress has exactly this shape.

```ts
type GameDetail = {
  schema: 1; id: string; date: ISO;
  seasonType: number; note: string | null; neutral: boolean;
  status: { state: 'pre' | 'in' | 'post'; detail: string; completed: boolean; period: number; clock: string };
  home: 'tor' | 'opp';
  venue: { name: string; city: string | null; state: string | null };
  attendance: number | null;
  officials: string[];
  broadcasts: string[];
  teams: { tor: TeamGame; opp: TeamGame };
  series: string | null;             // "TOR leads series 2-1"
  odds: null | { details: string; overUnder: number | null };          // pre-game line, if ESPN has one
  flow: {
    points: [t: number, tor: number, opp: number][];   // score after every scoring play; t = elapsed game seconds; starts with [0,0,0]
    periodEnds: number[];            // elapsed seconds at the end of each period played, e.g. [720,1440,2160,2880]
    largestLead: { tor: number; opp: number };
    leadChanges: number; ties: number;
    timeLedPct: { tor: number; opp: number };          // share of game time in the lead, 0–100
    bestRun: { tor: number; opp: number };             // longest unanswered scoring run by each side
  };
  winProb: [t: number, torPct: number][] | null;        // Raptors win probability 0–100 over elapsed seconds
  shots: Shot[];                     // both teams
  plays: Play[];                     // compact play-by-play
  leaders: { tor: GameLeaders; opp: GameLeaders };
  recap: null | { headline: string; description: string; url: string; published: ISO | null };  // short excerpt + link only (the article is ESPN/AP copy)
  highlights: Highlight[];
  links: { espn: string; boxscore: string; youtubeSearch: string };
  scrapedAt: ISO; settled: boolean;
};

type TeamGame = {
  team: TeamRef; homeAway: 'home' | 'away';
  score: number; winner: boolean;
  record: string | null;             // record after the game (or current, for a live game)
  linescores: number[];              // points per period, overtime included
  totals: StatLine & {
    fgPct: number | null; tpPct: number | null; ftPct: number | null;
    fastBreakPts: number | null; paintPts: number | null; ptsOffTov: number | null;
    largestLead: number | null; techs: number | null; flagrants: number | null;
  };                                 // min/plusMinus are 0 for team totals
  players: BoxLine[];                // ESPN order: starters first, then bench, then did-not-play
};

type BoxLine = StatLine & {
  id: string; name: string; short: string; jersey: string | null; pos: string | null; headshot: string | null;
  starter: boolean; played: boolean; dnpReason: string | null; ejected: boolean;
  onCourt: boolean;                  // live games: currently on the floor
  gameScore: number;
};

type GameLeaders = { [K in 'pts' | 'reb' | 'ast']: null | { id: string; name: string; value: number; headshot: string | null } };

type Shot = {
  t: 'tor' | 'opp'; p: string;       // side, shooter id
  x: number; y: number;              // court feet, see shots.json
  m: 0 | 1; v: 2 | 3;                // made, point value attempted
  q: number; c: string;              // period, clock "11:39"
  d: number | null;                  // distance in feet when the text gives it
  a: string | null;                  // assisting player id
  type: string;                      // "Driving Layup Shot"
};

type Play = {
  q: number; c: string; e: number;   // period, clock, elapsed game seconds
  t: 'tor' | 'opp' | null;
  text: string;
  s: [tor: number, opp: number];     // score after the play
  sc: 0 | 1; v: number;              // scoring play?, points scored
  type: string;
};
```

Elapsed game seconds: regulation periods are 720 s, overtime periods 300 s; a play at clock `c` in
period `q` is at `periodStart(q) + (periodLength(q) - secondsLeft(c))`.

Hollinger game score: `PTS + 0.4·FGM − 0.7·FGA − 0.4·(FTA − FTM) + 0.7·OREB + 0.3·DREB + STL + 0.7·AST + 0.7·BLK − 0.4·PF − TOV`.

## `team.json`

```ts
{
  schema: 1, generatedAt: ISO, gp: number,
  avg: TeamAvg; opp: TeamAvg;                           // Raptors per game, opponents per game
  adv: {                                                // estimates from box scores
    pace: number; ortg: number; drtg: number; netRtg: number;
    efg: number; tovPct: number; orbPct: number; ftRate: number;          // the "four factors"
    oppEfg: number; oppTovPct: number; drbPct: number; oppFtRate: number;
    astPct: number;                                     // assisted share of made field goals
  };
  quarters: { tor: number[]; opp: number[] };           // average points per regulation quarter [q1..q4]
  splits: {
    home: WL; road: WL; east: WL; west: WL; cup: WL;
    close: WL;                                          // decided by 5 or fewer
    blowout: WL;                                        // decided by 15 or more
    overtime: WL;
    byMonth: ({ month: string; label: string } & WL & { ppg: number; oppg: number })[];
  };
  streaks: { current: string; longestWin: number; longestLoss: number };
  form: { gameId: string; date: ISO; opp: string; home: boolean; win: boolean; tor: number; opp_pts: number; margin: number }[];   // every completed counted game
  leagueRanks: { ppg: Rank; oppg: Rank; diff: Rank; pct: Rank };          // from the standings table; oppg rank 1 = fewest allowed
  records: {
    biggestWin: GameRef | null; worstLoss: GameRef | null;
    mostPoints: GameRef | null; fewestAllowed: GameRef | null;
    bestPlayerGame: (GameRef & { playerId: string; name: string; line: string }) | null;   // highest game score of the season
  };
  leaders: { [K in 'pts' | 'reb' | 'ast' | 'stl' | 'blk' | 'tpm' | 'min' | 'fgPct' | 'tpPct' | 'ftPct' | 'plusMinus']: { id: string; value: number }[] };
  // top 8 by per-game average; percentage leaders need a minimum volume (fg ≥ 3 FGA/g, tp ≥ 1.5 3PA/g, ft ≥ 1 FTA/g) and gp ≥ 30% of team games
}
type TeamAvg = StatLine & { fgPct: number; tpPct: number; ftPct: number; paintPts: number | null; fastBreakPts: number | null; ptsOffTov: number | null };
type WL = { w: number; l: number };
type Rank = { rank: number; of: number; value: number };
type GameRef = { gameId: string; date: ISO; opp: string; value: number; label: string };   // label e.g. "135-92 vs CHI"
```

## `standings.json`

```ts
{
  schema: 1, generatedAt: ISO,
  conferences: { id: 'east' | 'west'; name: string; teams: StandingRow[] }[],   // seed order
  divisions: { name: string; conference: 'east' | 'west'; teams: string[] }[],  // team ids in division order
  raptors: { conference: 'east'; division: string }
}
type StandingRow = {
  id: string; abbr: string; name: string; short: string; logo: string;
  seed: number; w: number; l: number; pct: number;      // pct 0–1
  gb: string; home: string; road: string; div: string; conf: string; l10: string; streak: string;
  ppg: number; oppg: number; diff: number;
};
```

## `highlights.json`

Every video the scraper has matched or collected from the official channels, newest first, capped at 200.

```ts
{ schema: 1, generatedAt: ISO, videos: Highlight[] }
```

## `news.json`

```ts
{ schema: 1, generatedAt: ISO, articles: { id: string; type: string; headline: string; description: string; published: ISO; url: string; image: string | null }[] }
```
Raptors-related ESPN headlines only (max 12), link out — never republish article bodies.

## `state.json`

Scraper bookkeeping (not rendered).

```ts
{
  schema: 1,
  seasonYear: number,
  lastFullRefreshAt: ISO | null, lastSuccessAt: ISO | null, lastHeartbeatAt: ISO | null,
  games: { [id: string]: { endedAt: ISO | null; firstFinalAt: ISO | null; lastScrapedAt: ISO | null; passes: number; settled: boolean; done: boolean } }
}
```

## `raptors.ics`

iCalendar feed of the whole schedule (one `VEVENT` per game, stable `UID`s, UTC times, final scores in
the summary of completed games) for "subscribe to calendar".
