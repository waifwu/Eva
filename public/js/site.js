/**
 * Where the page fetches the game's files from. Served by the port's server (`npm start`), it asks the
 * server at /api/... as it always has. A static copy of the game (`npm run build:pages`, for a host with no
 * server of its own) has a site.json listing what it holds, and each /api/... address is turned into the
 * file's own address there (asset-paths.js). The page keeps making /api/... addresses: they are turned only
 * where a request goes out.
 */

import { readSite, staticArchive, staticPath, staticTier } from './asset-paths.js';

const site = await fetch('/site.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => (j ? readSite(j) : null))
  .catch(() => null);

/**
 * True inside the port's own apps (desktop/, android/). Each adds GirlfriendOfSteelApp/<its version> to the
 * name its browser gives (navigator.userAgent), and that is how the page knows.
 */
export const inApp = /\bGirlfriendOfSteelApp\//.test(navigator.userAgent);

/** True on a static copy, which comes with the game's files: the player brings no copy of the game. */
export const staticCopy = site != null;

/** Where to fetch what the server answers at `url`. */
export const at = (url) => (site ? staticPath(url, site) : url);

/**
 * Where a media element should play the sound at `url` (an address at() gave) from. A static host may answer
 * a request for part of a file with the whole file (Cloudflare documents it for Workers' static assets), and
 * a sound that cannot be read from its middle may not resume or loop reliably, or in Safari play at all. So a
 * static copy's sound is fetched whole and played from memory; give the source back with releaseMediaSource
 * once it is replaced.
 * The server answers such requests, and its sound plays from its address as it is.
 */
export async function mediaSource(url) {
  if (!site) return url;
  try {
    const r = await fetch(url);
    return r.ok ? URL.createObjectURL(await r.blob()) : url;
  } catch {
    return url; // the element fails to load it, as it would have
  }
}

/** Frees what mediaSource made for a sound no longer played. */
export function releaseMediaSource(src) {
  if (typeof src === 'string' && src.startsWith('blob:')) URL.revokeObjectURL(src);
}

/** The picture set a picture came from, as the server says in X-Image-Archive, or a static copy's address does. */
export function archiveOf(res) {
  return res.headers.get('X-Image-Archive') || (site ? staticArchive(new URL(res.url).pathname) : '');
}

/** The largest set holding `name` as a picture or a film: 2, 1, 0, or -1 for none (the album's captions). */
export async function tierOf(name) {
  if (site) return staticTier(name, site);
  try {
    const r = await fetch(`/api/imgtier/${encodeURIComponent(name)}`);
    const j = r.ok ? await r.json() : null;
    return j && Number.isInteger(j.tier) ? j.tier : -1;
  } catch {
    return -1;
  }
}
