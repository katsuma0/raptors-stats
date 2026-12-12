// What a stored box score must satisfy. Shared by the scraper, which refuses a game that fails
// (and asks again on its next run), and by scripts/validate-data.mjs, which refuses to publish.
// Because both use this one function, a game the scraper accepted can never block publishing.

import { TEAM_ID } from './sources.mjs';

const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
/** Columns that should add up from the player lines to the team totals. */
const SUMMED = ['fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'ast', 'stl', 'blk', 'pf'];

/**
 * @param {object} detail  GameDetail of a finished game (scripts/DATA_CONTRACT.md)
 * @returns {{ errors: string[], warnings: string[] }}  errors: do not store this; warnings: unusual, but ESPN's to explain
 */
export function gameProblems(detail) {
  const errors = [];
  const warnings = [];
  const tor = detail?.teams?.tor;
  const opp = detail?.teams?.opp;
  if (!tor || !opp) return { errors: ['the teams are missing'], warnings };
  if (tor.team?.id !== TEAM_ID) errors.push('the Raptors are not in this box score');
  if (!detail.status?.completed) errors.push('ESPN does not report the game as final');
  if (!(tor.score > 0 && opp.score > 0)) errors.push('the final score is missing');
  else if (tor.score === opp.score) errors.push(`the final score is a tie (${tor.score}-${opp.score})`);
  if (tor.winner !== tor.score > opp.score || opp.winner !== opp.score > tor.score) errors.push('the winner flags disagree with the score');

  for (const team of [tor, opp]) {
    const who = team.team?.abbr || '?';
    const players = Array.isArray(team.players) ? team.players : [];
    const played = players.filter((p) => p.played);
    if (played.length < 5) {
      errors.push(`${who}: the box score has ${played.length} players who played`);
      continue;
    }
    if (new Set(players.map((p) => p.id)).size !== players.length) errors.push(`${who}: a player is listed twice`);
    const periods = Array.isArray(team.linescores) ? team.linescores : [];
    if (periods.length < 4) errors.push(`${who}: the line score has ${periods.length} periods`);
    else if (sum(periods, (n) => n) !== team.score) errors.push(`${who}: the periods add up to ${sum(periods, (n) => n)}, the final score is ${team.score}`);
    const points = sum(played, (p) => p.pts);
    if (points !== team.score) errors.push(`${who}: the players scored ${points}, the final score is ${team.score}`);
    if (team.totals?.pts !== team.score) errors.push(`${who}: the team total is ${team.totals?.pts} points, the final score is ${team.score}`);

    for (const p of played) {
      if (p.pts !== 2 * p.fgm + p.tpm + p.ftm) errors.push(`${who} ${p.name}: ${p.pts} points from ${p.fgm} FG, ${p.tpm} 3PT, ${p.ftm} FT`);
      if (p.fgm > p.fga || p.tpm > p.tpa || p.ftm > p.fta || p.tpm > p.fgm) errors.push(`${who} ${p.name}: makes exceed attempts`);
      if (p.reb !== p.oreb + p.dreb) warnings.push(`${who} ${p.name}: ${p.reb} rebounds from ${p.oreb} + ${p.dreb}`);
      if (!(p.min >= 0 && p.min <= 70)) warnings.push(`${who} ${p.name}: ${p.min} minutes`);
    }
    const starters = players.filter((p) => p.starter).length;
    if (starters !== 5) warnings.push(`${who}: ${starters} starters`);
    for (const key of SUMMED) {
      const total = sum(played, (p) => p[key]);
      if (team.totals && total !== team.totals[key]) warnings.push(`${who}: the players add up to ${total} ${key}, the team total is ${team.totals[key]}`);
    }
  }
  return { errors, warnings };
}
