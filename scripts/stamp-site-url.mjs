#!/usr/bin/env node
// Link previews (iMessage, WhatsApp, Discord, X…) only show the share image when og:image is an
// absolute address, and the site does not know its own address until it is deployed. So the deploy
// job stamps the address into the copy of index.html that gets published:
//
//   node scripts/stamp-site-url.mjs docs/index.html https://owner.github.io/repo
//
// The file in the repository keeps its relative addresses, which is what local previews need.

import { readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const SHARE_IMAGE = /(<meta\s+(?:property|name)="(?:og:image|twitter:image)"\s+content=")([^"]+)(")/g;
const OG_URL = /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/;
const OG_TYPE = /^([ \t]*)(<meta\s+property="og:type"[^>]*>)/m;

/** The page with its share image made absolute and og:url set to the site's address. */
export function stampSiteUrl(html, siteUrl) {
  const base = new URL(/\/$/.test(siteUrl) ? siteUrl : `${siteUrl}/`);
  if (base.protocol !== 'https:' && base.protocol !== 'http:') throw new Error(`"${siteUrl}" is not a web address`);

  let stamped = html.replace(SHARE_IMAGE, (tag, before, address, after) => (HAS_SCHEME.test(address) ? tag : `${before}${new URL(address, base).href}${after}`));
  const ogUrl = `<meta property="og:url" content="${base.href}" />`;
  if (OG_URL.test(stamped)) stamped = stamped.replace(OG_URL, ogUrl);
  else stamped = stamped.replace(OG_TYPE, (_, indent, ogType) => `${indent}${ogUrl}\n${indent}${ogType}`);
  return stamped;
}

async function main([file, siteUrl]) {
  if (!file || !siteUrl) {
    console.error('usage: node scripts/stamp-site-url.mjs <index.html> <site address>');
    process.exitCode = 2;
    return;
  }
  const html = await readFile(file, 'utf8');
  const stamped = stampSiteUrl(html, siteUrl);
  if (stamped === html) {
    console.log(`${file}: nothing to stamp`);
    return;
  }
  // Written beside the page and moved into place, so a failure can never leave half a page behind.
  await writeFile(`${file}.stamped`, stamped);
  await rename(`${file}.stamped`, file);
  console.log(`${file}: share image and og:url now point at ${siteUrl}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
