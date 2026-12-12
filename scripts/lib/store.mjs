// Reads and writes the files in docs/data.
//
// Output is deterministic (object keys sorted, trailing newline) and a file is only rewritten when
// something other than its timestamps changed, so every commit in the data history means something.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Top-level keys that never count as a change on their own. */
export const VOLATILE_KEYS = ['generatedAt', 'scrapedAt'];

/** Parsed JSON, or `fallback` when the file is missing or unreadable as JSON. */
export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT' || err instanceof SyntaxError) return fallback;
    throw err;
  }
}

async function readText(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/** Deep copy with object keys in sorted order. */
function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  }
  return value;
}

/** Canonical JSON text: sorted keys, 1-space indent when `pretty`, trailing newline. */
export function stableStringify(value, { pretty = false } = {}) {
  return `${JSON.stringify(sortKeys(value), null, pretty ? 1 : 0)}\n`;
}

const withoutKeys = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** True when two JSON documents are equal apart from the ignored top-level keys. */
export function sameContent(a, b, ignore = VOLATILE_KEYS) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return stableStringify(withoutKeys(a, ignore)) === stableStringify(withoutKeys(b, ignore));
}

async function replaceFile(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file); // atomic: a crash never leaves a half-written data file behind
}

/**
 * @param {string} dir  the data directory
 * @param {{ dryRun?: boolean }} [options]  dryRun: report what would change without touching the disk
 */
export function createStore(dir, { dryRun = false } = {}) {
  /** Paths (relative to `dir`) written during this run, in order. */
  const changed = [];
  const record = (rel) => {
    if (!changed.includes(rel)) changed.push(rel);
    return true;
  };

  return {
    dir,
    dryRun,
    changed,
    file: (rel) => path.join(dir, rel),
    read: (rel, fallback = null) => readJson(path.join(dir, rel), fallback),

    /**
     * Writes `data` unless the stored file already has the same content.
     * @param {string} rel
     * @param {object} data
     * @param {{ pretty?: boolean, ignore?: string[], force?: boolean }} [options]
     * @returns {Promise<boolean>} whether the file was (or, in a dry run, would be) written
     */
    async writeJson(rel, data, { pretty = true, ignore = VOLATILE_KEYS, force = false } = {}) {
      const file = path.join(dir, rel);
      if (!force && sameContent(await readJson(file), data, ignore)) return false;
      if (!dryRun) await replaceFile(file, stableStringify(data, { pretty }));
      return record(rel);
    },

    /** Same for a text file; `normalize` strips whatever should not count as a change. */
    async writeText(rel, text, { normalize = (t) => t } = {}) {
      const file = path.join(dir, rel);
      const previous = await readText(file);
      if (previous !== null && normalize(previous) === normalize(text)) return false;
      if (!dryRun) await replaceFile(file, text);
      return record(rel);
    },
  };
}
