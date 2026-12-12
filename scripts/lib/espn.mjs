// HTTP client for the scraper: plain GET requests with a descriptive User-Agent, a hard timeout,
// bounded retries for transient failures, a global concurrency limit and an optional on-disk cache
// of raw responses (development only, enabled with RAPTORS_CACHE_DIR).
//
// Etiquette: 4xx answers (including 403 and 429) are never retried – a block or a rate limit is
// respected, not worked around. Only 5xx answers, timeouts and network errors are retried.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const USER_AGENT = 'raptors-stats/1.0 (fan stats site; GitHub Actions)';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const SITE_V2 = 'https://site.api.espn.com/apis/v2/sports/basketball/nba';

/** ESPN endpoints used by the scraper (public, no key). */
export const espnUrl = {
  teams: () => `${SITE}/teams?limit=40`,
  team: (team) => `${SITE}/teams/${team}`,
  /** Without arguments: the current season and season type. */
  schedule: (team, year = null, seasonType = null) =>
    `${SITE}/teams/${team}/schedule` + (year && seasonType ? `?season=${year}&seasontype=${seasonType}` : ''),
  roster: (team) => `${SITE}/teams/${team}/roster`,
  summary: (eventId) => `${SITE}/summary?event=${eventId}`,
  /** All games of one day; `day` is the North-American date as YYYYMMDD. */
  scoreboard: (day) => `${SITE}/scoreboard?dates=${day}`,
  news: (team, limit = 30) => `${SITE}/news?team=${team}&limit=${limit}`,
  standings: (level = null) => `${SITE_V2}/standings` + (level ? `?level=${level}` : ''),
};

export class HttpError extends Error {
  constructor(url, status, message = `HTTP ${status}`) {
    super(`${message} for ${url}`);
    this.name = 'HttpError';
    this.url = url;
    this.status = status;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs at most `max` tasks at a time, in arrival order. */
function createLimiter(max) {
  let active = 0;
  const waiting = [];
  const release = () => {
    active -= 1;
    waiting.shift()?.();
  };
  return async (task) => {
    if (active >= max) await new Promise((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

const cacheFile = (dir, url) => {
  const { host, pathname, search } = new URL(url);
  return path.join(dir, `${host}${pathname}${search}`.replace(/[^a-zA-Z0-9.=-]+/g, '_'));
};

/**
 * @param {object} [options]
 * @param {string|null} [options.cacheDir]  raw responses are read from / written to this directory
 * @param {number} [options.concurrency]    simultaneous requests (all hosts together)
 * @param {number} [options.retries]        extra attempts after a transient failure
 * @param {number} [options.timeoutMs]      per attempt
 * @param {number} [options.backoffMs]      first retry delay; doubles on every retry
 * @param {(line: string) => void} [options.log]  called once per request
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createClient({
  cacheDir = process.env.RAPTORS_CACHE_DIR || null,
  concurrency = 4,
  retries = 3,
  timeoutMs = 20000,
  backoffMs = 1000,
  log = () => {},
  fetchImpl = globalThis.fetch,
} = {}) {
  const limit = createLimiter(concurrency);
  const stats = { requests: 0, cacheHits: 0, bytes: 0, retries: 0 };

  /** One attempt. Resolves with the body text; rejects with `transient` set when a retry makes sense. */
  async function attempt(url, headers, validate) {
    let res;
    try {
      res = await fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json, application/atom+xml;q=0.9, */*;q=0.5', ...headers },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      const reason = cause?.name === 'TimeoutError' ? `timeout after ${timeoutMs} ms` : cause?.cause?.code || cause?.message || 'network error';
      throw Object.assign(new HttpError(url, 0, `Request failed (${reason})`), { transient: true });
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw Object.assign(new HttpError(url, res.status), { transient: res.status >= 500 });
    }
    const text = await res.text();
    try {
      validate?.(text);
    } catch (cause) {
      // A 200 with a broken body (truncated JSON, an HTML error page) is as transient as a 5xx.
      throw Object.assign(new HttpError(url, res.status, `Unusable response body (${cause.message})`), { transient: true });
    }
    return text;
  }

  /**
   * GET `url` as text.
   * @param {string} url
   * @param {{ headers?: Record<string,string>, cache?: boolean, validate?: (text: string) => void }} [opts]
   */
  async function getText(url, { headers = {}, cache = true, validate = null } = {}) {
    const file = cacheDir && cache ? cacheFile(cacheDir, url) : null;
    if (file) {
      try {
        const text = await readFile(file, 'utf8');
        stats.cacheHits += 1;
        log(`cache  ${url}`);
        return text;
      } catch {
        // not cached yet
      }
    }
    return limit(async () => {
      for (let n = 0; ; n++) {
        const started = Date.now();
        try {
          const text = await attempt(url, headers, validate);
          stats.requests += 1;
          stats.bytes += text.length;
          log(`GET    ${url} → ${(text.length / 1024).toFixed(0)} KB in ${Date.now() - started} ms`);
          if (file) {
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file, text);
          }
          return text;
        } catch (err) {
          stats.requests += 1;
          if (!err.transient || n >= retries) {
            log(`FAIL   ${url} → ${err.message}`);
            throw err;
          }
          stats.retries += 1;
          const wait = backoffMs * 2 ** n;
          log(`retry  ${url} in ${wait} ms (${err.message})`);
          await sleep(wait);
        }
      }
    });
  }

  /** GET `url` and parse it as JSON (a body that does not parse is retried like a 5xx). */
  async function getJson(url, opts = {}) {
    return JSON.parse(await getText(url, { ...opts, validate: (text) => JSON.parse(text) }));
  }

  return { getText, getJson, stats };
}
