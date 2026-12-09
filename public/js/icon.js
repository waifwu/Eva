/**
 * The page's icon: Rei's head, cut from the game's own picture of her face in the plug suit (rei1b, of the
 * 455 x 512 set), as the rest of the game's pictures come from the game's files. Made in the page, so the
 * port carries no copy of it: the tab's icon, and the one a phone puts on its home screen.
 */
import { at } from './site.js';

const FACE = 'rei1b';
const CROP = { x: 35, y: 2, size: 340 }; // the head with its hair clips, down to the chin

function linkTo(rel, href) {
  let link = document.querySelector(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    document.head.append(link);
  }
  link.type = 'image/png';
  link.href = href;
}

/** Sets the icons once the face is in; a face that does not come leaves the browser's own. */
export async function setIcon() {
  const img = new Image();
  img.src = at(`/api/face/${FACE}`);
  await img.decode();
  const made = (n) => {
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, CROP.x, CROP.y, CROP.size, CROP.size, 0, 0, n, n);
    return c.toDataURL('image/png');
  };
  linkTo('icon', made(64));
  linkTo('apple-touch-icon', made(180));
}
