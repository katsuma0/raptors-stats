import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as hl from '../scripts/lib/highlights.mjs';
import { BUCKS, HORNETS, NETS, RAPTORS, game } from './helpers.mjs';

const PLAYERS = ['Scottie Barnes', 'RJ Barrett', "Ja'Kobe Walter", 'Jamison Battle'];
const bucks = game({ id: 'bucks', date: '2026-12-11T01:00Z', opp: BUCKS, home: false, score: [130, 119] });
const hornets = game({ id: 'hornets', date: '2026-12-08T00:30Z', opp: HORNETS, home: true, score: [117, 111] });
const nets = game({ id: 'nets', date: '2026-12-12T00:30Z', opp: NETS, home: true });
const games = [hornets, bucks, nets];
const own = { raptors: RAPTORS, leagueChannel: false, playerNames: PLAYERS };
const league = { raptors: RAPTORS, leagueChannel: true, playerNames: PLAYERS };
const video = (title, publishedAt = '2026-12-11T04:10:00Z') => ({ id: 'abcdefghijk', title, publishedAt });

test('an Atom feed becomes a list of videos', () => {
  const xml = `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
    <entry><yt:videoId>eWZk8ih0dvo</yt:videoId><title>Raptors vs Bucks Game Highlights | December 10, 2026</title><published>2026-12-11T04:02:11+00:00</published></entry>
    <entry><yt:videoId>AAAAAAAAAAA</yt:videoId><title>Darko Rajakovi&#263; &amp; the &quot;We The North&quot; night</title><published>2026-12-10T18:00:00+00:00</published></entry>
    <entry><yt:videoId>BBBBBBBBBBB</yt:videoId><title></title><published>2026-12-10T18:00:00+00:00</published></entry>
    <entry><yt:videoId>CCCCCCCCCCC</yt:videoId><title>No date</title><published>not a date</published></entry>
  </feed>`;
  assert.deepEqual(hl.parseFeed(xml), [
    { id: 'eWZk8ih0dvo', title: 'Raptors vs Bucks Game Highlights | December 10, 2026', publishedAt: '2026-12-11T04:02:11Z' },
    { id: 'AAAAAAAAAAA', title: 'Darko Rajaković & the "We The North" night', publishedAt: '2026-12-10T18:00:00Z' },
  ]);
  assert.deepEqual(hl.parseFeed('<html>blocked</html>'), []);
  assert.match(hl.feedUrl(hl.CHANNELS.raptors.uploads), /^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?playlist_id=UULF/);
});

test('the date in a title is the North-American date of the game', () => {
  assert.equal(hl.titleDate('Raptors vs Bucks Game Highlights | December 10, 2026'), '2026-12-10');
  assert.equal(hl.titleDate('RAPTORS at BUCKS | FULL GAME HIGHLIGHTS | Dec. 3rd, 2026'), '2026-12-03');
  assert.equal(hl.titleDate('Scottie Barnes drops 54'), null);
});

test('team names are whole words: Nets is not Hornets', () => {
  assert.equal(hl.mentionsTeam('Raptors vs Hornets Game Highlights', NETS), false);
  assert.equal(hl.mentionsTeam('Raptors vs Hornets Game Highlights', HORNETS), true);
  assert.equal(hl.mentionsTeam('TORONTO at MILWAUKEE | FULL GAME', BUCKS), true, 'by city');
  assert.equal(hl.mentionsTeam('TOR at MIL recap', BUCKS), true, 'by abbreviation');
  assert.equal(hl.mentionsTeam('No way! What a shot', { short: 'Pelicans', location: 'New Orleans', abbr: 'NO' }), false, 'a two-letter abbreviation is also a word');
  assert.equal(hl.mentionsTeam('Sixers hold on late', { short: '76ers', location: 'Philadelphia', abbr: 'PHI' }), true, 'by nickname');
  assert.equal(hl.mentionsTeam('Los Angeles gets it done', { short: 'Lakers', location: 'Los Angeles', abbr: 'LAL' }), false, 'a shared city names neither team');
});

test('kinds of video', () => {
  assert.equal(hl.videoKind('Raptors vs Bucks Game Highlights | December 10, 2026'), 'game');
  assert.equal(hl.videoKind('RAPTORS at BUCKS | EXTENDED HIGHLIGHTS'), 'extended');
  assert.equal(hl.videoKind('Darko Rajakovic | Post Game vs Milwaukee Bucks'), 'postgame');
  assert.equal(hl.videoKind('Toronto Raptors Full Media Availability'), 'postgame');
  assert.equal(hl.videoKind('Scottie Barnes was LOCKED IN', PLAYERS), 'player');
  assert.equal(hl.videoKind('Ja’Kobe Walter from deep', PLAYERS), 'player', 'curly apostrophes');
  assert.equal(hl.videoKind('He dropped 54 PTS tonight'), 'player');
  assert.equal(hl.videoKind('Open Gym: season premiere'), 'other');
});

test('a video is matched to its game by title and time', () => {
  assert.equal(hl.matchGame(video('Raptors vs Bucks Game Highlights | December 10, 2026'), games, own), 'bucks');
  assert.equal(hl.matchGame(video('Darko Rajakovic | Post Game vs Milwaukee Bucks'), games, own), 'bucks', 'no date: published within 30 hours of tip-off');
  assert.equal(hl.matchGame(video('Darko Rajakovic | Post Game vs Milwaukee Bucks', '2026-12-13T12:00:00Z'), games, own), null, 'too long after the game');
  assert.equal(hl.matchGame(video('Raptors vs Bucks Game Highlights | December 10, 2026', '2026-12-10T20:00:00Z'), games, own), null, 'nothing published before tip-off is a highlight');
  assert.equal(hl.matchGame(video('Raptors vs Hornets Game Highlights | December 07, 2026', '2026-12-08T03:30:00Z'), games, own), 'hornets');
  assert.equal(hl.matchGame(video('Raptors vs Hornets Game Highlights | December 10, 2026'), games, own), null, 'the date in the title rules');
  assert.equal(hl.matchGame(video('Open Gym presented by Bell'), games, own), null);
});

test('the league channel must name both teams, or a Raptor and the date', () => {
  assert.equal(hl.matchGame(video('BUCKS vs CELTICS | FULL GAME HIGHLIGHTS | December 10, 2026'), games, league), null, 'another Bucks game');
  assert.equal(hl.matchGame(video('RAPTORS at BUCKS | FULL GAME HIGHLIGHTS | December 10, 2026'), games, league), 'bucks');
  assert.equal(hl.matchGame(video('Jamison Battle was LOCKED IN With 23 PTS | December 10, 2026'), games, league), 'bucks');
  assert.equal(hl.matchGame(video('Jamison Battle was LOCKED IN With 23 PTS'), games, league), null, 'no date and no teams: not enough');
});

test('feed entries become highlights; the league channel only contributes game videos', () => {
  const entries = [
    { id: 'eWZk8ih0dvo', title: 'Raptors vs Bucks Game Highlights | December 10, 2026', publishedAt: '2026-12-11T04:02:11Z' },
    { id: 'AAAAAAAAAAA', title: 'Open Gym presented by Bell', publishedAt: '2026-12-09T18:00:00Z' },
  ];
  const mine = hl.toHighlights(entries, 'raptors', { games, raptors: RAPTORS, playerNames: PLAYERS });
  assert.deepEqual(mine[0], {
    provider: 'youtube',
    id: 'eWZk8ih0dvo',
    title: 'Raptors vs Bucks Game Highlights | December 10, 2026',
    channel: 'Toronto Raptors',
    publishedAt: '2026-12-11T04:02:11Z',
    kind: 'game',
    thumb: 'https://i.ytimg.com/vi/eWZk8ih0dvo/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=eWZk8ih0dvo',
    gameId: 'bucks',
  });
  assert.deepEqual([mine[1].kind, mine[1].gameId], ['other', null]);
  assert.deepEqual(hl.toHighlights(entries, 'nba', { games, raptors: RAPTORS, playerNames: PLAYERS }).map((v) => v.id), ['eWZk8ih0dvo']);
});

test('nothing is ever dropped from the collection, and a video keeps its game', () => {
  const stored = [
    { id: 'a', title: 'old title', gameId: 'bucks', publishedAt: '2026-12-11T04:00:00Z' },
    { id: 'b', title: 'kept', gameId: null, publishedAt: '2026-12-01T00:00:00Z' },
  ];
  const fresh = [
    { id: 'a', title: 'edited title', gameId: null, publishedAt: '2026-12-11T04:00:00Z' }, // would detach it
    { id: 'c', title: 'new', gameId: 'hornets', publishedAt: '2026-12-08T04:00:00Z' },
  ];
  const merged = hl.mergeHighlights(stored, fresh);
  assert.deepEqual(merged.map((v) => v.id).sort(), ['a', 'b', 'c']);
  assert.equal(merged.find((v) => v.id === 'a').title, 'old title');
  assert.deepEqual(hl.latestHighlights(merged).map((v) => v.id), ['a', 'c', 'b'], 'newest first');
});

test('per game: the game highlights lead, the Raptors’ own cut before the league’s', () => {
  const list = [
    { id: 'p', kind: 'postgame', channel: 'Toronto Raptors', gameId: 'bucks', publishedAt: '2026-12-11T03:50:00Z' },
    { id: 'n', kind: 'game', channel: 'NBA', gameId: 'bucks', publishedAt: '2026-12-11T03:55:00Z' },
    { id: 'r', kind: 'game', channel: 'Toronto Raptors', gameId: 'bucks', publishedAt: '2026-12-11T04:02:00Z' },
    { id: 'x', kind: 'other', channel: 'Toronto Raptors', gameId: null, publishedAt: '2026-12-11T04:02:00Z' },
  ];
  const byGame = hl.highlightsByGame(list);
  assert.deepEqual([...byGame.keys()], ['bucks']);
  assert.deepEqual(byGame.get('bucks').map((v) => v.id), ['r', 'n', 'p']);
});
