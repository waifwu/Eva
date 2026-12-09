// What the static copy's page tells the browser to fetch at once.
//
// The page's modules name one another, so a browser finds them a level at a time: main.js, then what it
// imports, then what those import. Only when the last one is in does site.js ask for site.json, and only
// after that does the page ask for the game's lists. On a host some way off each of those steps is a round
// trip, and the lists came more than a second after the page. With every module and the first data named in
// the page's head, they all go out together.
//
// The modules are read from the import lines themselves, so the list is never out of date.

import fs from 'node:fs';
import path from 'node:path';

// `import ... from '...'`, `export ... from '...'` and `import '...'`, at the start of a line
const IMPORT = /^[ \t]*(?:import|export)\b(?:[^'";]*?\bfrom)?[ \t]*['"](\.{1,2}\/[^'"]+)['"]/gm;

/** The modules the page's `entry` reaches (addresses under `publicDir`, without the entry), nearest first. */
export function pageModules(publicDir, entry) {
  const seen = new Set([entry]);
  const order = [];
  let level = [entry];
  while (level.length) {
    const next = [];
    for (const rel of level) {
      const src = fs.readFileSync(path.join(publicDir, rel), 'utf-8');
      for (const m of src.matchAll(IMPORT)) {
        const to = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
        if (to.startsWith('..') || seen.has(to) || !fs.existsSync(path.join(publicDir, to))) continue;
        seen.add(to);
        order.push(to);
        next.push(to);
      }
    }
    level = next;
  }
  return order;
}

/**
 * The page `html` with its modules and the files in `fetches` (addresses the page fetches as it starts)
 * named in its head. The page is given back as it is if it has no module of its own or no head.
 */
export function withPreloads(html, publicDir, fetches = []) {
  const entry = /<script\b[^>]*\btype="module"[^>]*\bsrc="\/([^"]+)"/.exec(html);
  if (!entry || !html.includes('</head>')) return html;
  const links = [
    // what fetch() asks for is found again only if the link asks for it in the same way: crossorigin
    ...fetches.map((href) => `<link rel="preload" href="${href}" as="fetch" crossorigin>`),
    ...pageModules(publicDir, entry[1]).map((rel) => `<link rel="modulepreload" href="/${rel}">`),
  ];
  return html.replace('</head>', `${links.map((l) => `  ${l}\n`).join('')}</head>`);
}
