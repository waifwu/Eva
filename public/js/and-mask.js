/**
 * A picture with its AND mask laid over it: the mask's darkness becomes the picture's alpha (black shows
 * the picture, white hides it). A mask of another size is stretched to the picture's, each pixel taking
 * the mask pixel it falls in. Used by the page, which lays masks over pictures as it loads them, and by
 * the server's checks; plain arrays of RGBA bytes, so it runs in both.
 *
 * @param {Uint8Array|Uint8ClampedArray} rgba  the picture, width x height
 * @param {Uint8Array|Uint8ClampedArray} mask  the mask, maskW x maskH
 * @returns {Uint8ClampedArray} the picture's colours with the mask's alpha
 */
export function andMask(rgba, width, height, mask, maskW, maskH) {
  const out = new Uint8ClampedArray(rgba);
  for (let y = 0; y < height; y++) {
    const my = Math.min(maskH - 1, Math.floor((y * maskH) / height));
    for (let x = 0; x < width; x++) {
      const mx = Math.min(maskW - 1, Math.floor((x * maskW) / width));
      const m = (my * maskW + mx) * 4;
      const gray = (mask[m] + mask[m + 1] + mask[m + 2]) / 3;
      out[(y * width + x) * 4 + 3] = Math.max(0, Math.min(255, Math.round(255 - gray)));
    }
  }
  return out;
}
