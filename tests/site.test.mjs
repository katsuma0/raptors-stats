// The site ships without a build step, so nothing would catch a mistyped path before a visitor
// does. These tests read the files as the browser would and follow every local reference.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { ROOT } from './helpers.mjs';

const DOCS = path.join(ROOT, 'docs');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(path.join(dir, name)).isDirectory() ? walk(path.join(dir, name)) : [path.join(dir, name)]));
const rel = (file) => path.relative(ROOT, file);
const html = readFileSync(path.join(DOCS, 'index.html'), 'utf8');
const modules = walk(path.join(DOCS, 'js')).filter((file) => file.endsWith('.js'));
const styles = walk(path.join(DOCS, 'css')).filter((file) => file.endsWith('.css'));
const local = (url) => !/^(https?:|data:|mailto:|#|%23|\/\/)/.test(url);

test('every import in the site’s modules points at a file that exists', () => {
  assert.ok(modules.length >= 20);
  for (const file of modules) {
    const source = readFileSync(file, 'utf8');
    const specifiers = [...source.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g), ...source.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g), ...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
    for (const specifier of specifiers) {
      assert.ok(specifier.startsWith('.'), `${rel(file)}: "${specifier}" is not a relative path (there is no bundler to resolve it)`);
      assert.ok(existsSync(path.resolve(path.dirname(file), specifier)), `${rel(file)}: imports "${specifier}", which does not exist`);
    }
  }
});

test('index.html only references local files that exist', () => {
  const urls = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter(local);
  assert.ok(urls.length >= 8);
  for (const url of urls) {
    assert.ok(!url.startsWith('/'), `"${url}" is root-relative: the site is served from a sub-folder on GitHub Pages`);
    assert.ok(existsSync(path.join(DOCS, url.split(/[?#]/)[0])), `index.html references "${url}", which does not exist`);
  }
});

test('stylesheets only reference local files that exist', () => {
  for (const file of styles) {
    const css = readFileSync(file, 'utf8');
    for (const [, raw] of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
      if (!local(raw)) continue;
      assert.ok(existsSync(path.resolve(path.dirname(file), raw.split(/[?#]/)[0])), `${rel(file)}: url(${raw}) does not exist`);
    }
    for (const [, raw] of css.matchAll(/@import\s+['"]([^'"]+)['"]/g)) {
      assert.ok(existsSync(path.resolve(path.dirname(file), raw)), `${rel(file)}: @import "${raw}" does not exist`);
    }
  }
});

test('the board opens whichever folder GitHub Pages publishes', () => {
  // Whole repository published: the root page forwards to docs/. Only docs/ published: …/docs/
  // forwards one level up. Either way a shared game or player link survives the hop.
  const signposts = [
    [path.join(ROOT, 'index.html'), 'docs/'],
    [path.join(DOCS, 'docs/index.html'), '../'],
  ];
  for (const [file, target] of signposts) {
    const page = readFileSync(file, 'utf8');
    const quoted = target.replace(/[.\/]/g, '\\$&');
    assert.match(page, new RegExp(`location\\.replace\\('${quoted}' \\+ location\\.search \\+ location\\.hash\\)`), `${rel(file)} keeps the query and the #/… link`);
    assert.match(page, new RegExp(`<meta http-equiv="refresh" content="0; url=${quoted}"`), `${rel(file)} also forwards without JavaScript`);
    assert.match(page, new RegExp(`<a href="${quoted}">`), `${rel(file)} offers a plain link`);
    for (const [, url] of page.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
      if (!local(url)) continue;
      assert.ok(!url.startsWith('/'), `${rel(file)}: "${url}" is root-relative`);
      assert.ok(existsSync(path.resolve(path.dirname(file), url.split(/[?#]/)[0])), `${rel(file)} references "${url}", which does not exist`);
    }
  }
  const rootPage = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const shareImage = /<meta property="og:image" content="([^"]+)"/.exec(rootPage)?.[1];
  assert.ok(shareImage && existsSync(path.join(ROOT, shareImage)), 'the root page carries a share image that exists');
  // Jekyll would drop files and render the README over the root page
  assert.ok(existsSync(path.join(ROOT, '.nojekyll')), 'the repository root is published as plain files');
  assert.ok(existsSync(path.join(DOCS, '.nojekyll')), 'docs/ is published as plain files');
});

test('the web app manifest and its icons are in place', () => {
  const manifest = JSON.parse(readFileSync(path.join(DOCS, 'manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.name && manifest.short_name && manifest.start_url && manifest.display);
  assert.ok(manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(!icon.src.startsWith('/'), 'icon paths are relative');
    assert.ok(existsSync(path.join(DOCS, icon.src)), `manifest icon ${icon.src} does not exist`);
  }
});

test('the page states what it is: a title, a description, a language and an unofficial-site notice', () => {
  assert.match(html, /<html[^>]*\blang="en/);
  assert.match(html, /<title>[^<]{10,}<\/title>/);
  assert.match(html, /<meta\s+name="description"\s+content="[^"]{50,}"/);
  assert.match(html, /<meta name="viewport" content="[^"]*width=device-width/);
  assert.match(html, /not affiliated with/i);
});

test('the content security policy allows what the page loads, and nothing is inlined', () => {
  const csp = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
  assert.ok(csp, 'index.html carries a content security policy');
  const directive = (name) => (new RegExp(`(?:^|;)\\s*${name}\\s+([^;]+)`).exec(csp)?.[1] || '').trim().split(/\s+/);
  assert.ok(!directive('script-src').includes("'unsafe-inline'") && !directive('script-src').includes("'unsafe-eval'"));
  assert.ok(directive('connect-src').includes('https://site.api.espn.com'), 'live scores come straight from ESPN');
  assert.ok(directive('frame-src').some((src) => /youtube-nocookie\.com/.test(src)), 'highlights play in the privacy-friendly player');
  assert.ok(directive('img-src').some((src) => /espncdn\.com/.test(src)) && directive('img-src').some((src) => /ytimg\.com/.test(src)));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[^<]*\S[^<]*<\/script>/.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')), 'no inline scripts');
  assert.ok(!/\son[a-z]+="/.test(html), 'no inline event handlers');
});

test('no secrets are committed with the site or the scraper', () => {
  const files = [...walk(DOCS), ...walk(path.join(ROOT, 'scripts')), ...walk(path.join(ROOT, '.github'))].filter((file) => /\.(js|mjs|json|html|css|yml|yaml|md|webmanifest)$/.test(file) && statSync(file).size < 2_000_000);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/AIza[0-9A-Za-z_-]{35}/.test(text), `${rel(file)}: looks like it contains a Google API key`);
    assert.ok(!/gh[pousr]_[0-9A-Za-z]{36,}/.test(text), `${rel(file)}: looks like it contains a GitHub token`);
  }
});

test('the scheduled job runs the same commands a person would', () => {
  const workflow = readFileSync(path.join(ROOT, '.github/workflows/update.yml'), 'utf8');
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const script of ['scripts/scrape.mjs', 'scripts/validate-data.mjs']) {
    assert.ok(workflow.includes(script), `the workflow runs ${script}`);
    assert.ok(existsSync(path.join(ROOT, script)));
  }
  for (const [name, command] of Object.entries(pkg.scripts)) {
    const file = /node (?:--test )?(\S+)/.exec(command)?.[1];
    // "tests/*.test.mjs" is a pattern: its folder has to exist
    const target = file?.includes('*') ? path.dirname(file) : file;
    assert.ok(target && existsSync(path.join(ROOT, target)), `npm run ${name} points at ${file}, which does not exist`);
    if (command.includes('--test')) assert.ok(workflow.includes(command), `the workflow runs the tests the same way as npm test (${command})`);
  }
  assert.match(workflow, /cron:\s*'[^']+'/);
  assert.ok(!/YOUTUBE_API_KEY:\s*['"]?AIza/.test(workflow), 'the optional YouTube key comes from a repository secret');
});
