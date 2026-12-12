// The deploy job rewrites two tags in the published copy of index.html. It must change those and
// nothing else, whatever address the site ends up on.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { stampSiteUrl } from '../scripts/stamp-site-url.mjs';
import { ROOT } from './helpers.mjs';

const page = readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
const SITE = 'https://fan.example/raptors-stats';

/** Lines that differ between two texts, as [before, after] pairs (the texts have equal length). */
function changedLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const changes = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; i += 1, j += 1) {
    if (a[i] === b[j]) continue;
    if (a[i] === b[j + 1]) {
      changes.push([null, b[j]]);
      j += 1;
      continue;
    }
    changes.push([a[i], b[j]]);
  }
  return changes;
}

test('the share image becomes absolute and og:url is added', () => {
  const stamped = stampSiteUrl(page, SITE);
  assert.match(stamped, /<meta property="og:image" content="https:\/\/fan\.example\/raptors-stats\/img\/og\.jpg" \/>/);
  assert.match(stamped, /<meta property="og:url" content="https:\/\/fan\.example\/raptors-stats\/" \/>/);
});

test('nothing else in the page changes', () => {
  const stamped = stampSiteUrl(page, SITE);
  const changes = changedLines(page, stamped);
  assert.equal(changes.length, 2, `expected two changed lines, got ${JSON.stringify(changes)}`);
  const [added, image] = changes;
  assert.equal(added[0], null);
  assert.match(added[1], /^\s*<meta property="og:url"/);
  assert.match(image[0], /og:image" content="img\/og\.jpg"/);
  assert.match(image[1], /og:image" content="https:/);
  // the tags a browser needs to run the page are untouched
  for (const tag of ['Content-Security-Policy', 'js/app.js', 'manifest.webmanifest', 'og:image:width']) {
    assert.equal(stamped.split(tag).length, page.split(tag).length, `${tag} appears as often as before`);
  }
});

test('a trailing slash, a custom domain and a second run all give the same kind of result', () => {
  assert.equal(stampSiteUrl(page, `${SITE}/`), stampSiteUrl(page, SITE));
  const custom = stampSiteUrl(page, 'https://northboard.example');
  assert.match(custom, /og:image" content="https:\/\/northboard\.example\/img\/og\.jpg"/);
  assert.match(custom, /og:url" content="https:\/\/northboard\.example\/"/);
  const once = stampSiteUrl(page, SITE);
  assert.equal(stampSiteUrl(once, SITE), once, 'stamping twice changes nothing more');
  // moving to a new address updates og:url and leaves the already absolute image alone
  const moved = stampSiteUrl(once, 'https://northboard.example');
  assert.match(moved, /og:url" content="https:\/\/northboard\.example\/"/);
  assert.equal(moved.match(/property="og:url"/g).length, 1);
});

test('an address that is not a web address is refused', () => {
  assert.throws(() => stampSiteUrl(page, 'not a url'));
  assert.throws(() => stampSiteUrl(page, 'ftp://fan.example/site'), /not a web address/);
});
