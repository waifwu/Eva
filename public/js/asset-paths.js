/**
 * Where the game's files are looked for. The port's server (server/server.mjs) answers the page's /api/...
 * addresses from the game's own archives; a static copy of the game (scripts/build-pages.mjs, for a host
 * with no server of its own such as Cloudflare Pages) has each file at an address of its own, listed in its
 * site.json, and the page turns its /api/... addresses into those (site.js). Both look in the same order,
 * which is here. Nothing here touches the page or the network, so the server and the build import it too.
 */

/**
 * The sets a picture is looked for in. `set` is the game's EVENT_TEXTURE_SIZE setting less one (0, 1 or 2):
 * the original tries the 1894-wide set only at 2, the 1024-wide set at 1 and 2, and the 740-wide set always
 * (sub_00432bf0); the sets it would not try come last here, so that a picture is still found. `only` keeps
 * the search to `arc` (the title's picture is always the 740-wide one).
 */
export function pictureOrder(arc, set = null, only = false) {
  const bySize = set === 2 ? ['eve2048', 'eve1024', 'event']
    : set === 1 ? ['eve1024', 'event', 'eve2048']
      : set === 0 ? ['event', 'eve1024', 'eve2048']
        : ['eve1024', 'event', 'eve2048'];
  const rest = [...bySize, 'bg02', 'frame', 'stafroll'];
  return only && arc ? [arc] : arc ? [arc, ...rest] : rest;
}

/** The sets a film is looked for in, largest first, as the picture setting allows; the 740-wide set last. */
export function filmOrder(set = 2) {
  return [...(set >= 2 ? ['film2048', 'film1024'] : set === 1 ? ['film1024'] : []), 'event'];
}

/** The sound archives a sound is looked for in. */
export function soundOrder(arc) {
  return arc ? [arc, 'voice', 'se', 'music'] : ['voice', 'se', 'music'];
}

/**
 * The languages whose lines are a fan translation of the 1997 edition (its line pictures, data/<language>).
 * Neither patch has lines for the scenes the 2006 edition added.
 */
export const PATCH_LANGS = ['ru', 'es'];
export const isPatchLang = (lang) => PATCH_LANGS.includes(lang);

/** Languages whose line pictures are lettered from data/lines.json, as English is. */
export const LETTERED_LANGS = ['en', 'pt'];
export const isLetteredLang = (lang) => LETTERED_LANGS.includes(lang);

/**
 * The languages with no lines for the scenes the 2006 edition added, so the story goes round those in them.
 * Russian has its own (data/lines.json), translated after the patch; they have no picture.
 */
export const SKIPS_2006 = ['es'];
export const skips2006 = (lang) => SKIPS_2006.includes(lang);

/** A name as the lookups take it: lower case, without its extension. */
export const stemOf = (name) => String(name ?? '').trim().replace(/\.[^.]+$/, '').toLowerCase();

/**
 * A line of the scenes the 2006 edition added (ja001, ja002, ja003, and the two lines of ava039b that lead
 * into ja003): its id begins with j. No 1997 patch has a picture of one.
 */
export const is2006Line = (id) => stemOf(id).startsWith('j');

const MISSING = '/g/missing';  // a static copy's address for a file it does not have: its 404

/** A static copy's site.json made ready for the lookups: each list of names a Set. */
export function readSite(json) {
  const sets = {};
  for (const [arc, s] of Object.entries(json.sets || {})) {
    sets[arc] = { ext: s.ext, pictures: new Set(s.pictures || []), films: new Set(s.films || []) };
  }
  const sounds = {};
  for (const [arc, s] of Object.entries(json.sounds || {})) sounds[arc] = { ext: s.ext, stems: new Set(s.stems || []) };
  const lines = { en: new Set(json.lines?.en || []), pt: new Set(json.lines?.pt || []) };
  for (const lang of PATCH_LANGS) lines[lang] = new Set(json.lines?.[lang] || []);
  return { sets, sounds, lines };
}

/**
 * Where a static copy (`site`, its site.json as readSite gives it) has what the server would answer at `url`, an /api/... address
 * as the page makes it; other addresses are left as they are. Pictures are at /g/<set>/<name>.<ext>, a
 * film's frames at /g/<set>/<name>/<n>.<ext> with its meta.json, the lines at /g/en, /g/pt, /g/ru and /g/es, the
 * sound at /s/<archive>/<name>.<ext>, the scripts and the page's data at /data.
 */
export function staticPath(url, site) {
  const at = String(url).indexOf('?');
  const path = at < 0 ? String(url) : String(url).slice(0, at);
  if (!path.startsWith('/api/')) return url;
  const q = new URLSearchParams(at < 0 ? '' : String(url).slice(at + 1));
  let parts;
  try {
    parts = path.slice('/api/'.length).split('/').map(decodeURIComponent);
  } catch {
    return MISSING;
  }
  const [kind, ...rest] = parts;
  const has = (arc, what, stem) => !!site.sets[arc]?.[what]?.has(stem);
  const picture = (arc, stem) => `/g/${arc}/${stem}.${site.sets[arc].ext}`;

  switch (kind) {
    case 'info':
    case 'translations':
    case 'lines':
      return rest.length ? MISSING : `/data/${kind}.json`;
    case 'script':
      return `/data/script/${stemOf(rest.join('/'))}.json`;
    case 'img': {
      const stem = stemOf(rest.join('/'));
      const set = q.has('set') ? Number.parseInt(q.get('set'), 10) : null;
      const order = pictureOrder(q.get('arc') || undefined, [0, 1, 2].includes(set) ? set : null, q.get('only') === '1');
      const arc = order.find((a) => has(a, 'pictures', stem));
      return arc ? picture(arc, stem) : MISSING;
    }
    case 'face': {
      const stem = stemOf(rest.join('/'));
      return has('face1024', 'pictures', stem) ? picture('face1024', stem) : MISSING;
    }
    case 'zdf': {
      const stem = stemOf(rest[0]);
      const set = Number.parseInt(q.get('set') ?? '2', 10);
      const arc = filmOrder([0, 1, 2].includes(set) ? set : 2).find((a) => has(a, 'films', stem));
      if (!arc) return MISSING;
      if (rest[1] === 'meta' && rest.length === 2) return `/g/${arc}/${stem}/meta.json`;
      const n = Number(rest[2]);
      if (rest[1] === 'frame' && rest.length === 3 && Number.isInteger(n) && n >= 0) return `/g/${arc}/${stem}/${n}.${site.sets[arc].ext}`;
      return MISSING;
    }
    case 'sub': {
      // a line a 1997 translation (Russian, Spanish) has is its picture; any other is the English one
      const [lang, ...id] = rest;
      const stem = stemOf(id.join('/'));
      if (isPatchLang(lang) && site.lines[lang].has(stem)) return `/g/${lang}/${stem}.png`;
      if (lang === 'pt' && site.lines.pt?.has(stem)) return `/g/pt/${stem}.png`;
      return site.lines.en.has(stem) ? `/g/en/${stem}.png` : MISSING;
    }
    case 'audio': {
      const stem = stemOf(rest.join('/'));
      const arc = soundOrder(q.get('arc') || undefined).find((a) => site.sounds[a]?.stems.has(stem));
      return arc ? `/s/${arc}/${stem}.${site.sounds[arc].ext}` : MISSING;
    }
    default:
      return MISSING;
  }
}

/** The picture set a static copy's picture address is in, which the server says in X-Image-Archive. */
export function staticArchive(path) {
  const m = /^\/g\/([^/]+)\//.exec(String(path));
  return m && m[1] !== 'missing' ? m[1] : '';
}

/**
 * The largest set holding `name` as a picture or a film, in a static copy: 2 (eve2048 / film2048),
 * 1 (eve1024 / film1024), 0 (event), -1 none. The album's captions name a picture's size from it (0x406500 on).
 */
export function staticTier(name, site) {
  const stem = stemOf(name);
  const has = (arc, what) => !!site.sets[arc]?.[what]?.has(stem);
  if (has('eve2048', 'pictures') || has('film2048', 'films')) return 2;
  if (has('eve1024', 'pictures') || has('film1024', 'films')) return 1;
  if (has('event', 'pictures') || has('event', 'films')) return 0;
  return -1;
}
