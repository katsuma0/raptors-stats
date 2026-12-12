// Player sheet (#/player/<id>): the full picture of one Raptor — photo and bio, season averages,
// recent form, every game as a bar, where he shoots from, splits, season highs and the game log.

import { h, clear, fmt, dates, headshot, img } from '../util.js';
import { icon, leaf } from '../icons.js';
import { bus, db, loadShots } from '../data.js';
import { motion } from '../motion.js';
import { closeOverlay, openGame, openPlayer, currentRoute } from '../router.js';
import { createOverlay } from '../overlay.js';
import { statTable } from '../table.js';
import { segmented, statTile, pill, emptyState, shareButton } from '../ui.js';
import { columns, court, meters } from '../charts.js';
import { LOG_COLUMNS, ZONES, seasonShots, experienceLabel } from '../model.js';

const rankText = (n) => (n ? `${fmt.ordinal(n)} on the team` : null);

function panel(title, note, body, cls = '') {
  return h(`section.panel.pl__panel${cls ? `.${cls}` : ''}`, { 'data-reveal': 'up', 'data-in': '' }, h('header.panel__head', h('h3.panel__title', title), note ? (note instanceof Node ? note : h('span.panel__note', note)) : null), h('div.panel__body', body));
}

/* ───────────── banner ───────────── */
function banner(p) {
  const b = p.bio || {};
  const facts = [
    ['Height', b.height],
    ['Weight', b.weight],
    ['Age', b.age],
    ['Experience', experienceLabel(p)],
    ['College', b.college],
    ['From', b.birthPlace],
  ].filter(([, v]) => v != null && v !== '');
  return h(
    'header.ph',
    { class: [b.canadian ? 'is-can' : null, p.injury ? 'is-hurt' : null] },
    h('div.ph__stage', { 'aria-hidden': 'true' }, p.jersey ? h('span.ph__no', p.jersey) : null, h('span.ph__glow')),
    img(headshot(p.id, 600), `${p.name}, head shot`, { class: 'ph__img', width: 600, height: 436, loading: 'eager' }),
    h(
      'div.ph__id',
      h('p.ph__kicker.t-label', [p.posName || p.pos, p.jersey ? `#${p.jersey}` : null, p.onRoster ? 'Toronto Raptors' : 'No longer on the roster'].filter(Boolean).join(' · ')),
      h('h2.ph__name', h('small', p.first), p.last),
      h(
        'p.ph__tags',
        b.canadian ? h('span.pill.pill--win', leaf({ size: 13 }), h('span', 'Canadian')) : null,
        p.injury ? pill([p.injury.status, p.injury.detail].filter(Boolean).join(' · '), 'gold', { iconName: 'info' }) : null,
        b.experience === 0 ? pill('Rookie', 'white') : null,
      ),
      h('dl.ph__facts', facts.map(([k, v]) => h('div', h('dt.t-mono', k), h('dd', String(v))))),
    ),
  );
}

/* ───────────── averages ───────────── */
function averages(p) {
  const st = p.stats;
  const r = st.teamRank || {};
  const tiles = [
    statTile({ label: 'Points', value: st.avg.pts, sub: rankText(r.pts), tone: 'hot' }),
    statTile({ label: 'Rebounds', value: st.avg.reb, sub: rankText(r.reb) }),
    statTile({ label: 'Assists', value: st.avg.ast, sub: rankText(r.ast) }),
    statTile({ label: 'Steals', value: st.avg.stl, sub: rankText(r.stl) }),
    statTile({ label: 'Blocks', value: st.avg.blk, sub: rankText(r.blk) }),
    statTile({ label: 'Minutes', value: st.avg.min, sub: `${st.gp} games · ${st.gs} starts` }),
    statTile({ label: 'Field goal %', value: st.pct.fg, sub: `${fmt.n(st.avg.fgm, 1)} of ${fmt.n(st.avg.fga, 1)} a game` }),
    statTile({ label: 'Three-point %', value: st.pct.tp, sub: `${fmt.n(st.avg.tpm, 1)} of ${fmt.n(st.avg.tpa, 1)} a game` }),
    statTile({ label: 'Free throw %', value: st.pct.ft, sub: `${fmt.n(st.avg.ftm, 1)} of ${fmt.n(st.avg.fta, 1)} a game` }),
    statTile({ label: 'Plus / minus', value: st.avg.plusMinus, signed: true, sub: 'Per game' }),
  ];
  const el = h('div.tiles.pl__avgs', { 'data-reveal-group': '', 'data-stagger': '0.04' });
  for (const t of tiles) {
    t.dataset.reveal = 'up';
    el.append(t);
  }
  return el;
}

/* ───────────── recent form ───────────── */
function form(p) {
  const st = p.stats;
  const l5 = st.last5;
  if (!l5 || st.gp < 3) return null;
  const row = (label, now, season, digits = 1, suffix = '') => {
    const d = now - season;
    return h(
      'div.pl__form-row',
      h('span.t-label', label),
      h('b.t-num', `${fmt.n(now, digits)}${suffix}`),
      h('span.pl__delta.t-mono', { class: d > 0.05 ? 'is-up' : d < -0.05 ? 'is-down' : null }, d > 0.05 ? '▲' : d < -0.05 ? '▼' : '■', ` ${fmt.signed(d, 1)} vs season`),
    );
  };
  return panel(
    `Last ${l5.gp} games`,
    'Against his season average',
    h('div.pl__form', row('Points', l5.pts, st.avg.pts), row('Rebounds', l5.reb, st.avg.reb), row('Assists', l5.ast, st.avg.ast), row('Field goal %', l5.fgPct, st.pct.fg, 1, '%'), row('Minutes', l5.min, st.avg.min)),
    'pl__panel--form',
  );
}

/* ───────────── every game as a bar ───────────── */
const TREND = [
  { key: 'pts', label: 'Points', unit: 'PTS' },
  { key: 'reb', label: 'Rebounds', unit: 'REB' },
  { key: 'ast', label: 'Assists', unit: 'AST' },
  { key: 'min', label: 'Minutes', unit: 'MIN' },
  { key: 'plusMinus', label: '+/−', unit: '+/−', diverging: true },
];

function trend(p) {
  const st = p.stats;
  const log = st.log || [];
  if (!log.length) return null;
  let key = 'pts';
  const stage = h('div.pl__trend');
  const draw = (replay = false) => {
    const def = TREND.find((t) => t.key === key);
    const items = log.map((l) => ({
      value: l.played ? l[key] : null,
      tone: l.played ? 'tor' : 'muted',
      date: l.date,
      title: `${dates.monthDay(l.date)} ${l.home ? 'vs' : '@'} ${l.opp}${l.played ? '' : ' · did not play'}`,
      rows: l.played
        ? [
            { label: def.unit, value: def.diverging ? fmt.signed(l[key]) : fmt.int(l[key]) },
            { label: 'Line', value: `${l.pts}/${l.reb}/${l.ast}` },
          ]
        : [],
      note: `${l.win ? 'W' : 'L'} ${l.score} · open the game`,
      onClick: () => openGame(l.gameId),
    }));
    clear(stage).append(
      columns(items, {
        height: 230,
        diverging: !!def.diverging,
        reference: def.diverging ? null : { value: st.avg[key], label: 'Avg' },
        label: `${p.name}: ${def.label.toLowerCase()} in every game this season`,
      }),
    );
    if (replay) motion.replay(stage.closest('[data-in]'));
  };
  const seg = segmented({ label: 'Statistic', value: key, size: 'sm', options: TREND.map((t) => ({ value: t.key, label: t.label })), onChange: (v) => ((key = v), draw(true)) });
  draw();
  return panel('Game by game', seg.el, [stage, h('p.viz-legend', h('span', h('i.viz-key.viz-key--tor'), 'Played'), h('span', h('i.viz-key.viz-key--muted'), 'Did not play'), h('span.pl__hint', 'Tap a bar to open that game'))], 'pl__panel--trend');
}

/* ───────────── shooting ───────────── */
function shooting(p) {
  const st = p.stats;
  const z = st.zones;
  const stage = h('div.pl__court', h('p.sheet__loading.t-mono', 'Loading shot chart…'));
  loadShots().then((file) => {
    const shots = seasonShots(file, p.id);
    clear(stage);
    if (!shots.length) {
      stage.append(h('p.pl__nochart.t-mono', 'No shot locations recorded yet.'));
      return;
    }
    stage.append(court(shots, { label: `${p.name}: every shot this season, ${shots.filter((s) => s.made).length} of ${shots.length} made`, dense: true }));
  });
  const rows = z
    ? ZONES.map((zone) => {
        const [made, att] = z[zone.key] || [0, 0];
        return { label: zone.label, sub: `${made}/${att}`, value: att ? (made / att) * 100 : 0, display: att ? `${Math.round((made / att) * 100)}%` : '—', tone: att ? 'tor' : 'muted' };
      })
    : [];
  const zones = meters(rows, { max: 100, label: 'Shooting percentage by zone' });
  zones.classList.add('viz-meters--plain');
  const nums = h(
    'div.pl__shoot-nums',
    ...[
      ['FG', st.pct.fg, `${st.totals.fgm}/${st.totals.fga}`],
      ['3PT', st.pct.tp, `${st.totals.tpm}/${st.totals.tpa}`],
      ['FT', st.pct.ft, `${st.totals.ftm}/${st.totals.fta}`],
      ['eFG', st.pct.efg, 'Effective'],
      ['TS', st.pct.ts, 'True shooting'],
    ].map(([label, v, sub]) => h('div', h('span.t-label', label), h('b.t-num', v == null ? '—' : `${fmt.n(v, 1)}%`), h('span.t-mono', sub))),
  );
  return panel('Where he shoots from', `${st.totals.fga} attempts`, h('div.pl__shoot', stage, h('div.pl__shoot-side', nums, rows.length ? zones : null)), 'pl__panel--shots');
}

/* ───────────── splits ───────────── */
function splits(p) {
  const sp = p.stats.splits;
  if (!sp) return null;
  const defs = [
    ['Home', sp.home],
    ['Road', sp.away],
    ['In wins', sp.wins],
    ['In losses', sp.losses],
    ['As a starter', sp.starter],
    ['Off the bench', sp.bench],
    ...(sp.byMonth || []).map((m) => [m.label, m.line]),
  ].filter(([, line]) => line && line.gp > 0);
  if (!defs.length) return null;
  const cols = ['GP', 'MIN', 'PTS', 'REB', 'AST', 'FG%', '3P%'];
  const cell = (v, d = 1) => (v == null ? '—' : fmt.n(v, d));
  const table = h(
    'table.pl__splits',
    h('caption.sr-only', `${p.name}: season splits`),
    h('thead', h('tr', h('th', { scope: 'col' }, 'Split'), cols.map((c) => h('th', { scope: 'col' }, c)))),
    h(
      'tbody',
      defs.map(([label, l]) => h('tr', h('th', { scope: 'row' }, label), h('td', String(l.gp)), h('td', cell(l.min)), h('td.is-strong', cell(l.pts)), h('td', cell(l.reb)), h('td', cell(l.ast)), h('td', cell(l.fgPct)), h('td', cell(l.tpPct)))),
    ),
  );
  return panel('Splits', 'Per game', h('div.pl__splits-wrap', table), 'pl__panel--splits');
}

/* ───────────── season highs ───────────── */
function highs(p, data) {
  const hs = p.stats.highs;
  if (!hs) return null;
  const LABEL = { pts: 'Points', reb: 'Rebounds', ast: 'Assists', stl: 'Steals', blk: 'Blocks', tpm: 'Threes', min: 'Minutes' };
  const cards = Object.entries(LABEL)
    .filter(([k]) => hs[k]?.value > 0)
    .map(([k, label]) => {
      const g = data.gamesById.get(hs[k].gameId);
      const b = h(
        'button.pl__high',
        { type: 'button', disabled: !g, 'aria-label': `Season high ${label.toLowerCase()}: ${hs[k].value}${g ? `, ${dates.monthDay(g.date)} ${g.home ? 'against' : 'at'} ${g.opp.name}. Open the game.` : ''}` },
        h('b.t-num', String(hs[k].value)),
        h('span.t-label', label),
        g ? h('span.t-mono', `${g.home ? 'vs' : '@'} ${g.opp.abbr} · ${dates.monthDay(g.date)}`) : null,
      );
      b.addEventListener('click', () => g && openGame(g.id));
      return b;
    });
  if (!cards.length) return null;
  const extras = [p.stats.dd ? `${p.stats.dd} double-double${p.stats.dd === 1 ? '' : 's'}` : null, p.stats.td ? `${p.stats.td} triple-double${p.stats.td === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ');
  return panel('Season highs', extras || 'Tap for the game', h('div.pl__highs', cards), 'pl__panel--highs');
}

/* ───────────── game log ───────────── */
function gameLog(p) {
  const log = [...(p.stats.log || [])].reverse();
  if (!log.length) return null;
  const table = statTable({
    caption: `${p.name}: game log, most recent first`,
    lead: {
      label: 'Game',
      render: (l) => h('span.pl__game', h('span.pl__game-date.t-mono', dates.monthDay(l.date)), h('b', `${l.home ? 'vs' : '@'} ${l.opp}`), h('span.pl__game-res', { class: l.win ? 'is-win' : 'is-loss' }, h('i', l.win ? 'W' : 'L'), ` ${l.score}`)),
    },
    columns: LOG_COLUMNS,
    rows: log,
    rowKey: (l) => l.gameId,
    inactive: (l) => !l.played,
    note: (l) => (l.dnpReason ? `Did not play · ${l.dnpReason}` : 'Did not play'),
    onRow: (l) => openGame(l.gameId),
    markBest: true,
  });
  return h('section.pl__log', { 'data-reveal': 'up' }, h('p.rule.t-label', h('b', 'Game log'), h('span', `${log.filter((l) => l.played).length} games · tap a row for the box score`)), table.el);
}

function sheet(p, data) {
  const list = data.roster;
  const i = list.indexOf(p);
  const nav = (delta, label, name) => {
    const target = i < 0 ? null : list[(i + delta + list.length) % list.length];
    const b = h('button.btn.btn--ghost.btn--sm', { type: 'button', disabled: !target, 'aria-label': target ? `${label}: ${target.name}` : label }, delta < 0 ? icon(name, { size: 16 }) : null, h('span', target ? target.last : label), delta > 0 ? icon(name, { size: 16 }) : null);
    b.addEventListener('click', () => target && openPlayer(target.id));
    return b;
  };
  const head = h('header.sheet-head', h('p.sheet-head__kicker.t-mono', `Raptors roster · ${data.meta.season?.display || ''}`), h('div.sheet-head__nav', nav(-1, 'Previous player', 'arrow-left'), nav(1, 'Next player', 'arrow-right')));

  const body = h('div.sheet.pl');
  body.append(banner(p));
  if (!p.stats?.gp) {
    body.append(emptyState('No minutes yet this season', p.injury ? `${p.first} is listed as ${String(p.injury.status).toLowerCase()}${p.injury.detail ? ` (${p.injury.detail})` : ''}.` : 'His numbers appear here after his first regular-season game.'));
  } else {
    const blocks = [averages(p), h('div.pl__row', form(p), trend(p)), shooting(p), h('div.pl__row.pl__row--even', splits(p), highs(p, data)), gameLog(p)];
    body.append(...blocks.filter(Boolean));
  }
  body.append(
    h(
      'p.pl__foot',
      p.links?.espn ? h('a.link', { href: p.links.espn, target: '_blank', rel: 'noopener' }, 'Full profile on ESPN', icon('arrow-up-right', { size: 16 })) : null,
      shareButton(() => ({ title: `${p.name} · Raptors`, text: p.stats?.gp ? `${fmt.n(p.stats.avg.pts, 1)} PTS, ${fmt.n(p.stats.avg.reb, 1)} REB, ${fmt.n(p.stats.avg.ast, 1)} AST` : p.name, url: `${location.origin}${location.pathname}#/player/${p.id}` }), { text: 'Share' }),
    ),
  );
  return [head, body];
}

export function createPlayerOverlay() {
  const overlay = createOverlay({ kind: 'player', label: 'Player', onRequestClose: closeOverlay });

  function render(id) {
    const data = db();
    const p = data?.playersById.get(id);
    if (!p) {
      overlay.setLabel('Player not found');
      overlay.setContent(h('div.sheet', emptyState('Player not found', 'He is not on this season’s roster.', h('button.btn.btn--solid', { type: 'button', on: { click: closeOverlay } }, 'Back to the board'))));
      return;
    }
    overlay.setLabel(`${p.name}, ${p.posName || p.pos}`);
    overlay.setContent(...sheet(p, data));
    motion.scan(overlay.body);
  }

  bus.on('data', () => {
    const route = currentRoute();
    if (overlay.isOpen && route?.kind === 'player') render(route.id);
  });

  return {
    async open(id, { from = null } = {}) {
      render(id);
      await overlay.open({ from });
    },
    async close() {
      await overlay.close();
    },
  };
}
