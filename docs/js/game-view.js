// The full view of one game: scoreboard, line score, top performers, game flow, shot chart,
// team comparison, box score, play-by-play, highlights and recap. Used three ways:
//   • the "last game" section on the page          (mode: 'section')
//   • the game sheet overlay for any finished game (mode: 'overlay')
//   • the live game centre while a game is on      (mode: 'live' — call update(detail) on each poll)
// Input is a GameDetail (scripts/DATA_CONTRACT.md), which is the same shape live and final.

import { h, clear, img, headshot, fmt, dates } from './util.js';
import { db } from './data.js';
import { motion } from './motion.js';
import { icon } from './icons.js';
import { flowChart, court, versus, meters, shotZone } from './charts.js';
import { statTable } from './table.js';
import { segmented, teamMark, playerChip, pill, statTile, roller, liveBadge } from './ui.js';
import { BOX_COLUMNS, ZONES, topPerformers, feats, compareRows, gameShots, otLabel } from './model.js';
import { openPlayer } from './router.js';
import { playVideo } from './overlay.js';

const periodName = (i, total) => (i < 4 ? `Q${i + 1}` : total === 5 ? 'OT' : `${i - 3}OT`);

/* ───────────────────────── scoreboard ───────────────────────── */

function statusText(detail) {
  const st = detail.status;
  if (st.state === 'post') return `Final${otLabel(Math.max(0, detail.teams.tor.linescores.length - 4))}`.replace(' (', '/').replace(')', '');
  if (st.state === 'in') {
    if (/half/i.test(st.detail)) return 'Halftime';
    if (/end/i.test(st.detail)) return st.detail;
    return `${periodName(st.period - 1, st.period)} · ${st.clock}`;
  }
  return dates.time(detail.date);
}

function scoreboard(detail) {
  const sides = {};
  const el = h('div.sb.panel.panel--lit');
  const main = h('div.sb__main');
  const mid = h('div.sb__mid');
  const sub = h('div.sb__line');

  for (const side of ['tor', 'opp']) {
    const t = detail.teams[side];
    const score = roller(t.score, { label: `${t.team.short} score` });
    const record = h('span.sb__record.t-mono');
    const node = h(
      `div.sb__side.sb__side--${side}`,
      h(
        'div.sb__team',
        teamMark(t.team, { size: 104, class: 'sb__logo' }),
        h('div.sb__name', h('small.t-label', t.team.location), h('strong', t.team.short), record),
      ),
      h(`div.sb__score.t-led${side === 'opp' ? '.t-led--dim' : ''}`, score.el),
    );
    sides[side] = { node, score, record };
  }
  main.append(sides.tor.node, mid, sides.opp.node);
  el.append(main, sub);

  function update(d) {
    const live = d.status.state === 'in';
    const final = d.status.state === 'post';
    el.dataset.state = d.status.state;
    for (const side of ['tor', 'opp']) {
      const t = d.teams[side];
      sides[side].score.set(t.score);
      sides[side].record.textContent = [t.record, t.homeAway === 'home' ? 'Home' : 'Away'].filter(Boolean).join(' · ');
      sides[side].node.classList.toggle('is-winner', final && t.winner);
      sides[side].node.classList.toggle('is-leading', !final && t.score > d.teams[side === 'tor' ? 'opp' : 'tor'].score);
    }
    // status + margin
    clear(mid);
    const margin = d.teams.tor.score - d.teams.opp.score;
    mid.append(live ? h('span.pill.pill--live', h('span.pip'), h('span', statusText(d))) : h('span.pill.pill--white', h('span', statusText(d))));
    if (final) {
      mid.append(h('span.sb__result', { class: margin > 0 ? 'is-win' : 'is-loss' }, margin > 0 ? 'W' : 'L', h('i', fmt.signed(margin))));
    } else if (live) {
      mid.append(h('span.sb__result.is-live', margin === 0 ? 'TIED' : [margin > 0 ? 'TOR' : d.teams.opp.team.abbr, h('i', `+${Math.abs(margin)}`)]));
    }
    if (d.note) mid.append(h('span.sb__note.t-mono', d.note));

    // line score
    clear(sub);
    const n = Math.max(4, d.teams.tor.linescores.length, d.teams.opp.linescores.length);
    const head = h('tr', h('th', { scope: 'col' }, h('span.sr-only', 'Team')));
    for (let i = 0; i < n; i++) head.append(h('th.t-label', { scope: 'col' }, periodName(i, n)));
    head.append(h('th.t-label', { scope: 'col' }, final ? 'Final' : 'Total'));
    const body = h('tbody');
    for (const side of ['tor', 'opp']) {
      const t = d.teams[side];
      const other = d.teams[side === 'tor' ? 'opp' : 'tor'];
      const tr = h('tr', h('th', { scope: 'row' }, h('span.ls__team', teamMark(t.team, { size: 30 }), h('b', t.team.abbr))));
      for (let i = 0; i < n; i++) {
        const v = t.linescores[i];
        const won = v != null && other.linescores[i] != null && v > other.linescores[i];
        tr.append(h('td', h(`span.ls__q.t-led${side === 'tor' ? '' : '.t-led--dim'}`, { class: won ? 'is-won' : null }, v == null ? '–' : String(v))));
      }
      tr.append(h('td', h(`span.ls__t.t-led${side === 'tor' ? '' : '.t-led--dim'}`, String(t.score))));
      body.append(tr);
    }
    const foot = h('tr', h('th.t-mono', { scope: 'row' }, 'Qtr margin'));
    for (let i = 0; i < n; i++) {
      const a = d.teams.tor.linescores[i];
      const b = d.teams.opp.linescores[i];
      const diff = a != null && b != null ? a - b : null;
      foot.append(h('td.t-mono', { class: diff > 0 ? 'is-up' : null }, diff == null ? '' : fmt.signed(diff)));
    }
    foot.append(h('td.t-mono', { class: margin > 0 ? 'is-up' : null }, fmt.signed(margin)));
    sub.append(h('table.ls', h('caption.sr-only', 'Score by quarter'), h('thead', head), body, h('tfoot', foot)));
  }

  update(detail);
  return { el, update };
}

/* ───────────────────────── facts strip ───────────────────────── */

function facts(detail) {
  const el = h('div.tiles.game__facts', { 'data-reveal-group': '', 'data-stagger': '0.05' });
  function update(d) {
    clear(el);
    const f = d.flow;
    const items = [
      { label: 'Biggest Raptors lead', value: f.largestLead.tor, decimals: 0, prefix: f.largestLead.tor ? '+' : '', tone: 'hot' },
      { label: `Biggest ${d.teams.opp.team.abbr} lead`, value: f.largestLead.opp, decimals: 0, prefix: f.largestLead.opp ? '+' : '', tone: 'dim' },
      { label: 'Lead changes', value: f.leadChanges, decimals: 0, sub: `${f.ties} ${f.ties === 1 ? 'tie' : 'ties'}` },
      { label: 'Time in front', value: f.timeLedPct.tor, decimals: 0, suffix: '%', sub: `${d.teams.opp.team.abbr} ${fmt.int(f.timeLedPct.opp)}%` },
      { label: 'Best run', value: f.bestRun.tor, decimals: 0, suffix: '–0', sub: `${d.teams.opp.team.abbr} best ${f.bestRun.opp}–0` },
    ];
    if (d.attendance) items.push({ label: 'Attendance', value: d.attendance, decimals: 0, group: true, sub: d.venue?.name || null, tone: 'dim' });
    el.dataset.n = String(items.length);
    for (const item of items) {
      const tile = statTile(item);
      tile.dataset.reveal = 'up';
      el.append(tile);
    }
    motion.scan(el);
  }
  update(detail);
  return { el, update };
}

/* ───────────────────────── top performers ───────────────────────── */

function splitName(name) {
  const i = name.indexOf(' ');
  return i === -1 ? ['', name] : [name.slice(0, i), name.slice(i + 1)];
}

function shotDots(made, att) {
  const dots = h('span.perf__dots', { 'aria-hidden': 'true' });
  for (let i = 0; i < Math.min(att, 30); i++) dots.append(h('i', { class: i < made ? 'is-made' : null }));
  return dots;
}

function performerCard(line, { lead = false, tag = null, onPlayer }) {
  const [first, last] = splitName(line.name);
  const notable = feats(line);
  const label = `${line.name}: ${line.pts} points, ${line.reb} rebounds, ${line.ast} assists`;
  const extras = [
    line.stl ? `${line.stl} STL` : null,
    line.blk ? `${line.blk} BLK` : null,
    line.tpa ? `${line.tpm}-${line.tpa} 3PT` : null,
    line.fta ? `${line.ftm}-${line.fta} FT` : null,
    `${line.tov} TO`,
  ].filter(Boolean);
  const clickable = !!onPlayer;
  const el = h(
    clickable ? 'button.perf' : 'div.perf',
    { class: lead ? 'perf--lead' : null, type: clickable ? 'button' : null, 'aria-label': clickable ? `${label}. Open player page` : label, 'data-reveal': 'up', 'data-tilt': lead ? '4' : '6' },
    h('span.perf__no', { 'aria-hidden': 'true' }, line.jersey || ''),
    img(headshot(line.id, 600), '', { class: 'perf__img', width: 600, height: 436 }),
    h(
      'span.perf__body',
      tag,
      h('span.perf__name', h('small', first), last),
      h('span.perf__meta.t-mono', [line.jersey ? `#${line.jersey}` : null, line.pos, `${line.min} MIN`, `${fmt.signed(line.plusMinus)} +/−`, line.starter ? null : 'Bench'].filter(Boolean).join(' · ')),
      h(
        'span.perf__stats',
        h('span.is-hot', h('b', String(line.pts)), h('i.t-label', 'PTS')),
        h('span', h('b', String(line.reb)), h('i.t-label', 'REB')),
        h('span', h('b', String(line.ast)), h('i.t-label', 'AST')),
      ),
      h('span.perf__shots.t-mono', h('span', 'FG ', h('b', `${line.fgm}/${line.fga}`)), shotDots(line.fgm, line.fga)),
      h('span.perf__extra.t-mono', extras.join(' · ')),
      notable.length ? h('span.perf__feats', notable.slice(0, 2).map((f) => pill(f, 'accent'))) : null,
    ),
  );
  if (clickable) el.addEventListener('click', () => onPlayer(line.id, el));
  return el;
}

function performers(detail, { onPlayer }) {
  const el = h('div.perfs');
  let signature = '';
  function update(d) {
    const top = topPerformers(d, 'tor', 3);
    const best = topPerformers(d, 'opp', 1)[0];
    const sig = JSON.stringify([top.map((p) => [p.id, p.pts, p.reb, p.ast, p.fga, p.min]), best && [best.id, best.pts, best.reb, best.ast]]);
    if (sig === signature) return;
    const first = !signature;
    signature = sig;
    clear(el);
    top.forEach((line, i) => {
      const tag = i === 0 ? h('span.pill.pill--gold', icon('star', { size: 12 }), h('span', d.status.state === 'post' ? 'Player of the game' : 'Leading the way')) : null;
      const card = performerCard(line, { lead: i === 0, tag, onPlayer: onPlayer && db()?.playersById.has(line.id) ? onPlayer : null });
      el.append(card);
    });
    if (best) {
      el.append(
        h(
          'p.perfs__opp',
          { 'data-reveal': 'up' },
          h('span.t-label', `${d.teams.opp.team.short} — top line`),
          playerChip(best, { size: 40, jersey: best.jersey, sub: `${best.min} MIN · ${best.fgm}-${best.fga} FG` }),
          h('span.stat-line', ['pts', 'reb', 'ast'].map((k) => h('span.stat-line__item', h('b', String(best[k])), ` ${k.toUpperCase()}`))),
        ),
      );
    }
    if (first) return; // the caller scans the whole view once
    for (const node of el.children) node.removeAttribute('data-reveal');
    motion.scan(el);
  }
  update(detail);
  return { el, update };
}

/* ───────────────────────── flow ───────────────────────── */

function flowBlock(detail) {
  let mode = 'lead';
  let current = detail;
  const host = h('div.game__chart', { 'data-in': '' });
  const seg = segmented({
    label: 'Chart type',
    size: 'sm',
    value: mode,
    options: [
      { value: 'lead', label: 'Lead tracker' },
      { value: 'prob', label: 'Win probability' },
    ],
    onChange(v) {
      mode = v;
      draw(true);
    },
  });
  function draw(replay = false) {
    clear(host);
    host.append(flowChart(current, { mode, height: window.matchMedia('(max-width: 599px)').matches ? 220 : 300 }));
    if (replay) motion.replay(host);
  }
  draw();
  const el = h(
    'section.game__block.game__block--flow.panel',
    { 'data-reveal': 'up' },
    h('header.panel__head', h('h3.panel__title', 'Game flow'), detail.winProb?.length ? seg.el : null),
    h('div.panel__body', host),
  );
  return {
    el,
    update(d) {
      const changed = d.flow.points.length !== current.flow.points.length || d.status.state !== current.status.state;
      current = d;
      if (changed) draw();
    },
  };
}

/* ───────────────────────── shots ───────────────────────── */

function zoneRows(shots) {
  const acc = Object.fromEntries(ZONES.map((z) => [z.key, [0, 0]]));
  for (const sh of shots) {
    const z = shotZone(sh.x, sh.y, sh.value);
    acc[z][1] += 1;
    if (sh.made) acc[z][0] += 1;
  }
  return ZONES.map((z) => {
    const [made, att] = acc[z.key];
    return { label: z.label, sub: `${made}/${att}`, value: att ? (made / att) * 100 : 0, display: att ? `${Math.round((made / att) * 100)}%` : '—', tone: att ? 'tor' : 'muted' };
  });
}

function shotsBlock(detail) {
  let side = 'tor';
  let playerId = '';
  let current = detail;
  const stage = h('div.game__court', { 'data-in': '' });
  const zones = h('div.game__zones', { 'data-in': '' });
  const select = h('select.select', { 'aria-label': 'Filter shots by player' });
  const seg = segmented({
    label: 'Team',
    size: 'sm',
    value: side,
    options: [
      { value: 'tor', label: detail.teams.tor.team.abbr },
      { value: 'opp', label: detail.teams.opp.team.abbr },
    ],
    onChange(v) {
      side = v;
      playerId = '';
      fillSelect();
      draw(true);
    },
  });

  function fillSelect() {
    clear(select);
    const team = current.teams[side];
    const counts = new Map();
    for (const sh of current.shots) if (sh.t === side) counts.set(sh.p, (counts.get(sh.p) || 0) + 1);
    select.append(h('option', { value: '' }, `All ${team.team.short} shots`));
    for (const p of team.players) {
      if (!counts.get(p.id)) continue;
      select.append(h('option', { value: p.id, selected: p.id === playerId }, `${p.name} (${counts.get(p.id)})`));
    }
    select.value = playerId;
  }
  select.addEventListener('change', () => {
    playerId = select.value;
    draw(true);
  });

  function draw(replay = false) {
    const team = current.teams[side];
    const shots = gameShots(current, { side, playerId: playerId || null });
    clear(stage);
    clear(zones);
    const who = playerId ? team.players.find((p) => p.id === playerId)?.name : team.team.short;
    const chart = court(shots, { label: `Shot chart: ${who}, ${shots.filter((s) => s.made).length} of ${shots.length} made` });
    chart.dataset.side = side;
    stage.append(chart);
    const made = shots.filter((s) => s.made).length;
    const threes = shots.filter((s) => s.value === 3);
    zones.append(
      h(
        'div.game__zone-head',
        h('p.t-label', who),
        h('p.game__zone-big', h('b.t-num', shots.length ? `${Math.round((made / shots.length) * 100)}%` : '—'), h('span.t-mono', `${made}/${shots.length} from the field · ${threes.filter((s) => s.made).length}/${threes.length} from three`)),
      ),
      (() => {
        const m = meters(zoneRows(shots), { max: 100, label: 'Shooting by zone' });
        m.classList.add('viz-meters--plain');
        m.dataset.side = side;
        return m;
      })(),
    );
    if (replay) {
      motion.replay(stage);
      motion.replay(zones);
    }
  }
  fillSelect();
  draw();

  const el = h(
    'section.game__block.game__block--shots.panel',
    { 'data-reveal': 'up' },
    h('header.panel__head', h('h3.panel__title', 'Shot chart'), h('div.game__controls', seg.el, h('label.select-wrap', select, icon('chevron-down', { size: 14 })))),
    h('div.panel__body.game__shots', stage, zones),
  );
  return {
    el,
    update(d) {
      const changed = d.shots.length !== current.shots.length;
      current = d;
      if (changed) {
        fillSelect();
        draw();
      }
    },
  };
}

/* ───────────────────────── team comparison ───────────────────────── */

function compareBlock(detail) {
  const host = h('div', { 'data-in': '' });
  let sig = '';
  function draw(d) {
    const rows = compareRows(d);
    const next = JSON.stringify(rows.map((r) => [r.tor, r.opp]));
    if (next === sig) return;
    sig = next;
    clear(host);
    host.append(versus(rows, { torLabel: d.teams.tor.team.abbr, oppLabel: d.teams.opp.team.abbr, label: 'Team comparison' }));
  }
  draw(detail);
  const el = h('section.game__block.game__block--compare.panel', { 'data-reveal': 'up' }, h('header.panel__head', h('h3.panel__title', 'Tale of the tape')), h('div.panel__body', host));
  return { el, update: draw };
}

/* ───────────────────────── box score ───────────────────────── */

function totalsFooter(team) {
  const t = team.totals;
  return {
    label: 'Team',
    cells(col) {
      if (col.key === 'min' || col.key === 'plusMinus') return '';
      return col.text(t);
    },
  };
}

function boxBlock(detail, { onPlayer }) {
  let side = 'tor';
  let current = detail;
  const host = h('div.game__box');
  let table = null;
  const seg = segmented({
    label: 'Team',
    size: 'sm',
    value: side,
    options: [
      { value: 'tor', label: detail.teams.tor.team.short },
      { value: 'opp', label: detail.teams.opp.team.short },
    ],
    onChange(v) {
      side = v;
      build();
      motion.enter([host], { y: 16 });
    },
  });

  function build() {
    const team = current.teams[side];
    const known = (row) => side === 'tor' && onPlayer && db()?.playersById.has(row.id);
    table = statTable({
      caption: `${team.team.name} box score`,
      lead: {
        label: 'Player',
        render: (row) => playerChip(row, { size: 34, jersey: row.jersey, starter: row.starter && row.played, onCourt: row.onCourt, sub: row.pos || null }),
        sortValue: (row) => row.name,
      },
      columns: BOX_COLUMNS,
      rows: team.players,
      rowKey: (row) => row.id,
      inactive: (row) => !row.played,
      note: (row) => row.dnpReason || 'Did not play',
      onRow: side === 'tor' && onPlayer ? (row, tr) => known(row) && onPlayer(row.id, tr) : null,
      footer: totalsFooter(team),
    });
    clear(host);
    host.append(table.el);
  }
  build();

  const el = h(
    'section.game__block.game__block--box.panel',
    { 'data-reveal': 'up' },
    h('header.panel__head', h('h3.panel__title', 'Box score'), seg.el),
    h('div.game__box-wrap', host),
    h('p.game__hint.t-mono', 'Tap a column to sort · tap a Raptor for his season page'),
  );
  return {
    el,
    update(d) {
      current = d;
      const team = d.teams[side];
      table.update(team.players, totalsFooter(team));
    },
  };
}

/* ───────────────────────── play-by-play ───────────────────────── */

function playRow(play, d) {
  return h(
    'li.play',
    { class: [play.sc ? 'is-score' : null, play.t ? `play--${play.t}` : null] },
    h('span.play__clock.t-mono', `Q${play.q} ${play.c}`),
    h('span.play__team.t-label', play.t ? d.teams[play.t].team.abbr : ''),
    h('span.play__text', play.text),
    h('span.play__score.t-mono', play.sc ? h('b', `${play.s[0]}–${play.s[1]}`) : `${play.s[0]}–${play.s[1]}`),
  );
}

function playsBlock(detail, { live }) {
  let current = detail;
  let period = live ? detail.status.period || 1 : 1;
  let only = live ? 'all' : 'scores';
  const list = h('ol.plays', { reversed: live ? '' : null });
  const periods = () => [...new Set(current.plays.map((p) => p.q))].sort((a, b) => a - b);
  const segP = segmented({ label: 'Period', size: 'sm', value: String(period), options: [], onChange: (v) => ((period = Number(v)), draw(true)) });
  const segF = segmented({
    label: 'Plays shown',
    size: 'sm',
    value: only,
    options: [
      { value: 'scores', label: 'Scoring plays' },
      { value: 'all', label: 'Every play' },
    ],
    onChange: (v) => ((only = v), draw(true)),
  });
  function syncPeriods() {
    const ps = periods();
    segP.setOptions(ps.map((q) => ({ value: String(q), label: periodName(q - 1, Math.max(4, ps.length)) })));
    if (!ps.includes(period) && ps.length) period = ps.at(-1);
    segP.set(String(period), { silent: true });
  }
  function draw(animate = false) {
    clear(list);
    let rows = current.plays.filter((p) => p.q === period && (only === 'all' || p.sc));
    if (live) rows = rows.slice().reverse();
    if (!rows.length) list.append(h('li.play.play--empty', 'Nothing here yet.'));
    for (const p of rows) list.append(playRow(p, current));
    if (animate) motion.enter(Array.from(list.children).slice(0, 14), { y: 12, stagger: 0.02, duration: 0.45 });
  }
  syncPeriods();
  draw();

  const body = h('div.panel__body', h('div.game__controls', segP.el, segF.el), h('div.plays-wrap', { 'data-lenis-prevent': '' }, list));
  const el = live
    ? h('section.game__block.game__block--plays.panel', { 'data-reveal': 'up' }, h('header.panel__head', h('h3.panel__title', 'Play-by-play'), liveBadge('Updating')), body)
    : h(
        'details.game__block.game__block--plays.panel',
        { 'data-reveal': 'up' },
        h('summary.panel__head', h('h3.panel__title', 'Play-by-play'), h('span.t-mono.game__toggle', h('span', `${detail.plays.length} plays`), icon('chevron-down', { size: 16 }))),
        body,
      );
  return {
    el,
    update(d) {
      const grew = d.plays.length !== current.plays.length;
      const follow = live && period === (current.status.period || period);
      current = d;
      if (!grew) return;
      if (follow && d.status.period) period = d.status.period;
      syncPeriods();
      draw();
    },
  };
}

/* ───────────────────────── watch: highlights + recap ───────────────────────── */

function videoCard(video) {
  const el = h(
    'button.clip',
    { type: 'button', 'aria-label': `Play video: ${video.title}` },
    h('span.clip__thumb', img(video.thumb, '', { width: 480, height: 360 }), h('span.clip__play', icon('play', { size: 22 }))),
    h('span.clip__meta', h('span.clip__channel.t-mono', `${video.channel} · ${dates.ago(video.publishedAt)}`), h('span.clip__title', video.title)),
  );
  el.addEventListener('click', () => playVideo(video, el));
  return el;
}

function watchBlock(detail, game) {
  const el = h('section.game__block.game__block--watch', { 'data-reveal': 'up' });
  function update(d) {
    clear(el);
    const vids = (d.highlights?.length ? d.highlights : game?.highlights) || [];
    const links = d.links || {};
    const recap = d.recap;
    const clips = h('div.game__clips');
    if (vids.length) {
      for (const v of vids.slice(0, 3)) clips.append(videoCard(v));
    } else if (d.status.state === 'post') {
      clips.append(
        h(
          'a.clip.clip--search',
          { href: links.youtubeSearch || game?.links?.youtubeSearch, target: '_blank', rel: 'noopener' },
          h('span.clip__thumb', h('span.clip__play', icon('play', { size: 22 }))),
          h('span.clip__meta', h('span.clip__channel.t-mono', 'YouTube'), h('span.clip__title', 'Find the highlights of this game ↗'), h('span.clip__note', 'Official clips are linked here automatically once the team or the NBA posts them.')),
        ),
      );
    }
    const side = h('div.game__recap');
    if (recap) {
      side.append(
        h('p.t-label', 'Recap'),
        h('h3.game__headline', recap.headline),
        h('p.t-body', recap.description),
        h('a.link', { href: recap.url, target: '_blank', rel: 'noopener' }, 'Read the full recap on ESPN', icon('arrow-up-right', { size: 16 })),
      );
    }
    const extra = h('p.game__links.t-mono');
    if (links.boxscore || links.espn) extra.append(h('a', { href: links.boxscore || links.espn, target: '_blank', rel: 'noopener' }, 'ESPN box score ↗'));
    if (d.officials?.length) extra.append(h('span', `Officials: ${d.officials.join(', ')}`));
    side.append(extra);
    el.append(h('div.game__watch', clips.children.length ? clips : null, side));
  }
  update(detail);
  return { el, update };
}

/* ───────────────────────── the view ───────────────────────── */

/**
 * @param {object} detail GameDetail
 * @param {{ game?: object|null, mode?: 'section'|'overlay'|'live', onPlayer?: (id: string, from: Element) => void }} [opts]
 * @returns {{ el: HTMLElement, update: (detail: object) => void }}
 */
export function gameView(detail, { game = null, mode = 'section', onPlayer = (id, from) => openPlayer(id, from) } = {}) {
  const live = mode === 'live';
  const hasFlow = detail.flow?.points?.length > 1;
  const parts = [];
  const add = (part) => {
    parts.push(part);
    return part.el;
  };

  const el = h(`div.game.game--${mode}`, { dataset: { state: detail.status.state } });
  el.append(add(scoreboard(detail)));
  if (hasFlow || live) el.append(add(facts(detail)));
  if (detail.teams.tor.players.some((p) => p.played)) {
    el.append(h('div.game__perfs', h('h3.game__sub.t-label', live ? 'Who is cooking' : 'Top performers'), add(performers(detail, { onPlayer }))));
  }
  const grid = h('div.game__grid');
  if (hasFlow || live) grid.append(add(flowBlock(detail)));
  if (detail.shots?.length || live) grid.append(add(shotsBlock(detail)));
  grid.append(add(compareBlock(detail)));
  el.append(grid);
  el.append(add(boxBlock(detail, { onPlayer })));
  if (detail.plays?.length || live) el.append(add(playsBlock(detail, { live })));
  el.append(add(watchBlock(detail, game)));

  return {
    el,
    update(next) {
      el.dataset.state = next.status.state;
      for (const part of parts) {
        try {
          part.update(next);
        } catch (err) {
          console.error('[game-view] update failed', err);
        }
      }
    },
  };
}

/** Compact "score bug" for a game in a list: logos, scores, status. */
export function scoreBug(detailOrGame) {
  const d = detailOrGame;
  if (d.teams) {
    return h(
      'span.bug',
      h('span.bug__side', teamMark(d.teams.tor.team, { size: 28 }), h('b', String(d.teams.tor.score))),
      h('span.bug__mid.t-mono', statusText(d)),
      h('span.bug__side', h('b', String(d.teams.opp.score)), teamMark(d.teams.opp.team, { size: 28 })),
    );
  }
  return null;
}
