import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as sources from '../scripts/lib/sources.mjs';
import { BUCKS, HORNETS, NETS, game } from './helpers.mjs';

const NBA = { type: 'league', description: 'NBA', uid: 's:40~l:46' };
const RAPTORS_TAG = { type: 'team', description: 'Toronto Raptors', uid: 's:40~l:46~t:28', teamId: 28 };
const nbaTeam = (id, name) => ({ type: 'team', description: name, uid: `s:40~l:46~t:${id}`, teamId: id });
let articleId = 1;
const article = ({ headline, categories = [NBA, RAPTORS_TAG], type = 'HeadlineNews', published = '2026-12-10T12:00:00Z', href = null, ...rest }) => {
  const id = articleId++;
  return { id, type, headline, description: 'A short summary.', published, links: { web: { href: href || `http://www.espn.com/nba/story/_/id/${id}/x` } }, images: [{ type: 'header', url: 'http://a.espncdn.com/photo/x.jpg' }], categories, ...rest };
};

test('news keeps Raptors stories and drops what only carries the tag', () => {
  const response = {
    articles: [
      article({ headline: "Raptors' Kawhi Leonard (knee) says not playing is 'frustrating'" }),
      article({ headline: 'Kawhi Leonard assigned to G League for practice amid knee rehab' }),
      // a former Raptors assistant hired in the WNBA: filed under another league
      article({
        headline: 'New York Liberty hire former Chicago Sky coach James Wade as new head coach',
        categories: [{ type: 'league', description: 'WNBA', uid: 's:40~l:59' }, { type: 'team', description: 'New York Liberty', uid: 's:40~l:59~t:9', teamId: 9 }, RAPTORS_TAG],
      }),
      // a round-up across sports
      article({
        headline: 'Suspensions, arrests and bans: Sports betting scandals',
        categories: [NBA, { type: 'league', description: 'MLB', uid: 's:1~l:10' }, { type: 'team', description: 'Los Angeles Dodgers', uid: 's:1~l:10~t:19', teamId: 19 }, RAPTORS_TAG],
      }),
      // league-wide lists tag every team
      article({ headline: 'NBA Power Rankings: Where all 30 teams rank this week', categories: [NBA, RAPTORS_TAG, ...[1, 2, 5, 8, 14, 18, 20].map((id) => nbaTeam(id, `Team ${id}`))] }),
      // video clips do not play outside the US
      article({ headline: 'Toronto Raptors vs. Milwaukee Bucks: Game Highlights', type: 'Media' }),
      article({ headline: 'No link', links: {} }),
    ],
  };
  const news = sources.buildNews(response);
  assert.deepEqual(
    news.map((a) => a.headline),
    ["Raptors' Kawhi Leonard (knee) says not playing is 'frustrating'", 'Kawhi Leonard assigned to G League for practice amid knee rehab'],
  );
  for (const a of news) {
    assert.match(a.url, /^https:\/\/www\.espn\.com\//, 'links are upgraded to https');
    assert.match(a.image, /^https:\/\//);
    assert.deepEqual(Object.keys(a).sort(), ['description', 'headline', 'id', 'image', 'published', 'type', 'url'], 'a headline, a summary and a link: never the article');
  }
});

test('news is newest first, capped, keeps stored stories and drops previews of played games', () => {
  const stored = [{ id: 'old', type: 'Recap', headline: 'Stored recap', description: '', published: '2026-12-01T00:00:00Z', url: 'https://www.espn.com/x', image: null }];
  const response = {
    articles: [
      article({ headline: 'Toronto visits Milwaukee', type: 'Preview', published: '2026-12-10T10:00:00Z', href: 'https://www.espn.com/nba/preview?gameId=401937112' }),
      article({ headline: 'Oklahoma City faces Toronto', type: 'Preview', published: '2026-12-12T07:00:00Z', href: 'https://www.espn.com/nba/preview?gameId=401910099' }),
      ...Array.from({ length: 14 }, (_, i) => article({ headline: `Raptors story ${i}`, published: `2026-12-${String(i + 2).padStart(2, '0')}T12:00:00Z` })),
    ],
  };
  const news = sources.buildNews(response, new Set(['401937112']), stored);
  assert.equal(news.length, sources.NEWS_LIMIT);
  assert.equal(news[0].headline, 'Raptors story 13');
  assert.ok(news.every((a, i) => i === 0 || new Date(news[i - 1].published) >= new Date(a.published)));
  assert.ok(news.some((a) => a.headline === 'Oklahoma City faces Toronto'));
  assert.ok(!news.some((a) => a.headline === 'Toronto visits Milwaukee'), 'the game has been played');
  assert.ok(!news.some((a) => a.id === 'old'), 'pushed out by twelve newer stories');
  assert.deepEqual(sources.buildNews({ articles: [] }, new Set(), stored), stored, 'a quiet feed keeps what is stored');
});

test('the record is counted from our own results', () => {
  const standings = {
    conferences: [{ id: 'east', teams: [{ id: '28', seed: 8, gb: '7' }, { id: BUCKS.id, seed: 15, gb: '13' }, { id: HORNETS.id, seed: 14, gb: '11.5' }, { id: NETS.id, seed: 13, gb: '9' }] }, { id: 'west', teams: [{ id: '25', seed: 10, gb: '6' }] }],
    divisions: [{ name: 'Atlantic', conference: 'east', teams: ['20', '2', '18', '28', '17'] }],
  };
  const thunder = { id: '25', abbr: 'OKC', short: 'Thunder', name: 'Oklahoma City Thunder', location: 'Oklahoma City' };
  const games = [
    game({ date: '2026-10-05T23:00Z', score: [90, 99], countsForStats: false, seasonType: 1 }), // preseason
    game({ date: '2026-10-21T23:30Z', opp: NETS, home: true, score: [135, 92] }),
    game({ date: '2026-10-23T23:30Z', opp: BUCKS, home: false, score: [100, 110] }),
    game({ date: '2026-10-25T23:30Z', opp: thunder, home: true, score: [101, 99] }),
    game({ date: '2026-10-27T23:30Z', opp: HORNETS, home: false, score: [120, 111] }),
    game({ date: '2026-10-29T23:30Z', opp: HORNETS, home: true }), // not played yet
  ];
  const record = sources.teamRecord(games, standings);
  assert.equal(record.wins, 3);
  assert.equal(record.losses, 1);
  assert.equal(record.pct, 0.75);
  assert.equal(record.home, '2-0');
  assert.equal(record.road, '1-1');
  assert.equal(record.conf, '2-1');
  assert.equal(record.div, '1-0');
  assert.equal(record.l10, '3-1');
  assert.equal(record.streak, 'W2');
  assert.equal(record.seed, 8);
  assert.equal(record.gb, '7');
  assert.equal(record.ppg, 114);
  assert.equal(record.oppg, 103);
  assert.equal(record.diff, 11);
  assert.equal(record.standingSummary, '4th in Atlantic Division');

  const none = sources.teamRecord([], null);
  assert.deepEqual([none.wins, none.losses, none.pct, none.streak, none.seed, none.l10], [0, 0, 0, '', null, '0-0']);
});

test('which games count for the season stats', () => {
  assert.equal(sources.countsForStats(2, null), true);
  assert.equal(sources.countsForStats(2, 'NBA Cup - Group Play'), true, 'cup group games are regular-season games');
  assert.equal(sources.countsForStats(2, 'NBA Cup - Championship'), false, 'the cup final counts for nothing');
  assert.equal(sources.countsForStats(1, null), false);
  assert.equal(sources.countsForStats(3, null), false);
  assert.equal(sources.isCupGame('Emirates NBA Cup - Quarterfinals'), true);
  assert.equal(sources.isCupGame(null), false);
});

test('names, links and the site address', () => {
  assert.equal(sources.slugify("Ja'Kobe Walter"), 'jakobe-walter');
  assert.equal(sources.slugify('Jonas Valančiūnas'), 'jonas-valanciunas');
  assert.equal(sources.slugify('Kevin McCullar Jr.'), 'kevin-mccullar-jr');
  assert.equal(sources.positionName('G'), 'Guard');
  assert.equal(sources.positionName('F-C'), 'Forward-Center');
  assert.equal(sources.playerUrl('4433134', 'scottie-barnes'), 'https://www.espn.com/nba/player/_/id/4433134/scottie-barnes');
  // a 10 pm Pacific tip-off is listed under the same North-American day
  assert.equal(sources.scoreboardDay('2026-12-11T03:30Z'), '20261210');

  assert.equal(sources.siteUrlFromEnv({ GITHUB_REPOSITORY: 'SomeOne/raptors-stats' }), 'https://someone.github.io/raptors-stats/');
  assert.equal(sources.siteUrlFromEnv({ GITHUB_REPOSITORY: 'someone/someone.github.io' }), 'https://someone.github.io/');
  assert.equal(sources.siteUrlFromEnv({ SITE_URL: 'https://raptors.example.com', GITHUB_REPOSITORY: 'a/b' }), 'https://raptors.example.com/');
  // a project site under somebody's own domain, served without HTTPS, as the Pages API reports it
  assert.equal(sources.siteUrlFromEnv({ SITE_URL: 'http://fan.example/raptors-stats/', GITHUB_REPOSITORY: 'a/b' }), 'http://fan.example/raptors-stats/');
  // an empty or broken answer falls back to the address GitHub gives every repository
  for (const junk of ['', '   ', 'null', 'not a url', 'ftp://fan.example/', 'javascript:alert(1)', 'https://', 'https://fan.example/?x=1', 'https://fan.example/a b/']) {
    assert.equal(sources.siteUrlFromEnv({ SITE_URL: junk, GITHUB_REPOSITORY: 'a/b' }), 'https://a.github.io/b/', `SITE_URL ${JSON.stringify(junk)}`);
  }
  assert.equal(sources.siteUrlFromEnv({}), '');
});
