// The lookups the port makes of pictures, films and masks, as the scripts that rewrite the picture sets
// (trim-pictures, convert-pictures) check them: each must find the same thing in the new copy as in the
// sets it was made from.

import { BG03_NAMES } from '../public/js/title-layers.js';

// the archives a picture can come from, each a place its mask is looked for first
export const PICTURE_ARCHIVES = ['eve2048', 'eve1024', 'event', 'film2048', 'film1024', 'bg02', 'frame', 'stafroll'];

/** The masks the scripts give %sprite pictures: loadAND's picture, loadPaintAndMask's second one. */
export function scriptMasks(store) {
  const masks = new Set(['bg02msk1']); // the title picture's (stage-core.js _bg03Pic)
  for (const sc of store.scripts.values()) {
    for (const ins of sc.instructions) {
      if (ins.op !== 'cmd') continue;
      const m = ins.cmd === '%sprite.loadAND' ? ins.args[0]
        : ins.cmd === '%sprite.loadPaintAndMask' || ins.cmd === '%sprite.loadPaintAndMask2' ? ins.args[1] : null;
      if (m && m.trim()) masks.add(m.trim().toLowerCase());
    }
  }
  return [...masks];
}

/** Every name a picture or film of PICTURE_ARCHIVES has. */
export function pictureNames(store) {
  const names = new Set();
  for (const arc of PICTURE_ARCHIVES) for (const e of store.sets[arc].list) names.add(e.stem);
  return [...names];
}

/**
 * Every lookup the port can make of a picture, film or mask, with what it finds: an archive entry, or
 * for the album's captions the largest set holding a name, or the album's list.
 */
export function lookups(store, names, masks) {
  const out = [];
  for (const n of names) {
    out.push([`picture ${n}`, store.findImageEntry(n, undefined, 2)]);
    for (const arc of ['bg02', 'frame']) out.push([`picture ${n} from ${arc}`, store.findImageEntry(n, arc, 2)]);
    out.push([`film ${n}`, store.findFilmEntry(n, 2)]);
    out.push([`set of ${n}`, store.getImageTier(n)]);
  }
  for (const n of BG03_NAMES) out.push([`title picture ${n}`, store.findImageEntry(n, 'event', null, true)]);
  for (const m of masks) {
    for (const arc of PICTURE_ARCHIVES) out.push([`mask ${m} next to ${arc}`, store.findImageEntry(m, arc)]);
  }
  out.push(['album', store.albumCgs.join(' ')]);
  return out;
}
