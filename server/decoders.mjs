import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const sjisDecoder = new TextDecoder('shift-jis');

// CRC32 table for pure-Node PNG encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Encode top-down RGBA (4 bytes/pixel) or RGB (3 bytes/pixel) buffer to PNG.
 */
export function encodePng(width, height, pixels, channels = 4) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // RGBA or RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowLen = width * channels;
  const raw = Buffer.allocUnsafe(height * (1 + rowLen));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (1 + rowLen);
    raw[dstOff] = 0; // filter None (fastest)
    pixels.copy(raw, dstOff + 1, y * rowLen, (y + 1) * rowLen);
  }
  const idat = zlib.deflateSync(raw, { level: 3 });
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Read a 2006 SE .idx/.lb5 archive index.
 * Returns Map<lowercaseStem, { name, offset, size, archive }>
 */
export function readLb5Index(seDir, base) {
  const idxPath = path.join(seDir, `${base}.idx`);
  const lb5Path = path.join(seDir, `${base}.lb5`);
  const buf = fs.readFileSync(idxPath);
  const count = buf.readUInt32LE(0);
  const map = new Map();
  const list = [];
  for (let i = 0; i < count; i++) {
    const recOff = 4 + i * 24;
    const offset = buf.readUInt32LE(recOff);
    const size = buf.readUInt32LE(recOff + 4);
    let end = recOff + 9;
    while (end < recOff + 24 && buf[end] !== 0) end++;
    const name = buf.subarray(recOff + 9, end).toString('latin1');
    const stem = name.replace(/\.[^.]+$/, '').toLowerCase();
    const entry = { name, stem, offset, size, archive: base, lb5Path };
    map.set(stem, entry);
    map.set(name.toLowerCase(), entry);
    list.push(entry);
  }
  return { map, list, lb5Path };
}

/**
 * Read a 2006 SE .idx/.bin audio archive index (music, se, voice).
 */
export function readBinIndex(seDir, base) {
  const idxPath = path.join(seDir, `${base}.idx`);
  const binPath = path.join(seDir, `${base}.bin`);
  const buf = fs.readFileSync(idxPath);
  const count = buf.readUInt32LE(0);
  const map = new Map();
  const list = [];
  let pos = 4;
  for (let i = 0; i < count; i++) {
    const nameLen = buf.readUInt32LE(pos);
    pos += 4;
    const name = sjisDecoder.decode(buf.subarray(pos, pos + nameLen));
    pos += nameLen;
    const offset = buf.readUInt32LE(pos);
    const size = buf.readUInt32LE(pos + 4);
    pos += 8;
    const stem = name.replace(/\.[^.]+$/, '').toLowerCase();
    const entry = { name, stem, offset, size, archive: base, binPath };
    map.set(stem, entry);
    map.set(name.toLowerCase(), entry);
    list.push(entry);
  }
  return { map, list, binPath };
}

/**
 * Read 1997 Russian patch TEXTBMP.TXT index for TEXTBMP.DAT.
 */
export function readRuTextBmpIndex(ruDir) {
  const txtPath = path.join(ruDir, 'TEXTBMP.TXT');
  const datPath = path.join(ruDir, 'TEXTBMP.DAT');
  const map = new Map();
  if (!fs.existsSync(txtPath) || !fs.existsSync(datPath)) {
    return { map, datPath };
  }
  const lines = fs.readFileSync(txtPath, 'latin1').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const name = parts[0].trim();
    const size = Number.parseInt(parts[1], 10);
    const offset = Number.parseInt(parts[2], 10);
    const stem = name.replace(/\.[^.]+$/, '').toLowerCase();
    map.set(stem, { name, stem, offset, size, datPath });
  }
  return { map, datPath };
}

/**
 * Read slice from a binary container file synchronously via fd.
 */
export function readSlice(fd, offset, size) {
  const buf = Buffer.allocUnsafe(size);
  fs.readSync(fd, buf, 0, size, offset);
  return buf;
}

/**
 * Decrypt a 2006 SE text.lb5 script buffer.
 * Preserves TAB (0x09), CR (0x0D), LF (0x0A); all other bytes b -> (0x0E - b) & 0xFF.
 */
export function decryptScript(buf) {
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    out[i] = (b === 0x09 || b === 0x0d || b === 0x0a) ? b : ((0x0e - b) & 0xff);
  }
  return sjisDecoder.decode(out);
}

const BP3_BIT_COUNT = [0, 8, 8, 8, 4, 8, 16, 24];

/**
 * Decode 2006 SE BP3 image:
 *  - 0x88888888: 24-bit BGR -> top-down RGBA (alpha=255)
 *  - 0x88888899: 32-bit BGRA -> top-down RGBA (true alpha)
 * Always starts lpMem at offset 70 (16 + 54), even if bfOffBits != 54.
 */
export function decodeBp3(buf) {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x88888888 && magic !== 0x88888899) {
    throw new Error(`Unsupported BP3 magic: 0x${magic.toString(16)}`);
  }
  const hasAlpha = magic === 0x88888899;
  const w = buf.readUInt32LE(4);
  const h = buf.readUInt32LE(8);
  const wt = (w + 7) & ~7;
  const ht = (h + 7) & ~7;
  const bxCount = wt >> 3;
  const byCount = ht >> 3;
  const nb = bxCount * byCount;

  const lpOff = 70; // 16-byte BP3 header + 54-byte BMP header
  const cmOff = lpOff + nb;
  const cmStride = hasAlpha ? 4 : 3;
  let pos = cmOff + nb * cmStride;

  const rgba = Buffer.allocUnsafe(w * h * 4);

  let blk = 0;
  for (let by = 0; by < byCount; by++) {
    const y0 = by * 8;
    const cy = Math.min(8, h - y0);
    for (let bx = 0; bx < bxCount; bx++, blk++) {
      const x0 = bx * 8;
      const cx = Math.min(8, w - x0);
      const modeByte = buf[lpOff + blk];
      const rmode = hasAlpha ? (modeByte & 0x0f) : modeByte;
      const amode = hasAlpha ? ((modeByte >> 4) & 0x0f) : -1;

      const c0 = buf[cmOff + blk * cmStride];
      const c1 = buf[cmOff + blk * cmStride + 1];
      const c2 = buf[cmOff + blk * cmStride + 2];
      const c3 = hasAlpha ? buf[cmOff + blk * cmStride + 3] : 255;

      const bitCount = BP3_BIT_COUNT[rmode];
      const rgbRowBytes = (bitCount * cx) >> 3;
      const rgbStart = pos;
      // 4-bit blocks pack their nibbles across the whole block, not byte-aligned per row.
      // Only differs from row alignment when the clipped block width is odd (right-edge blocks).
      pos += rmode === 4 ? (cx * cy * 4 + 7) >> 3 : rgbRowBytes * cy;

      let alphaStart = -1;
      if (hasAlpha && amode === 2) {
        alphaStart = pos;
        pos += cx * cy;
      }

      for (let ly = 0; ly < cy; ly++) {
        // BP3 stores rows bottom-up; flip into top-down RGBA
        const dstY = h - 1 - (y0 + ly);
        const dstRowBase = (dstY * w + x0) * 4;
        const srcRow = rgbStart + ly * rgbRowBytes;

        for (let lx = 0; lx < cx; lx++) {
          let b, g, r;
          if (rmode === 0) {
            b = c0; g = c1; r = c2;
          } else if (rmode === 1) {
            const v = buf[srcRow + lx];
            b = ((v & 7) + c0) & 0xff;
            g = (((v >> 3) & 7) + c1) & 0xff;
            r = (((v >> 6) & 3) + c2) & 0xff;
          } else if (rmode === 2) {
            const v = buf[srcRow + lx];
            b = ((v & 3) + c0) & 0xff;
            g = (((v >> 2) & 7) + c1) & 0xff;
            r = (((v >> 5) & 7) + c2) & 0xff;
          } else if (rmode === 3) {
            const v = buf[srcRow + lx];
            b = ((v & 7) + c0) & 0xff;
            g = (((v >> 3) & 3) + c1) & 0xff;
            r = (((v >> 5) & 7) + c2) & 0xff;
          } else if (rmode === 4) {
            const p = ly * cx + lx;
            const byte = buf[rgbStart + (p >> 1)];
            const d = (p & 1) ? (byte >> 4) : (byte & 0x0f);
            b = (c0 + d) & 0xff;
            g = (c1 + d) & 0xff;
            r = (c2 + d) & 0xff;
          } else if (rmode === 5) {
            const v = buf[srcRow + lx];
            b = v; g = v; r = v;
          } else if (rmode === 6) {
            const b0 = buf[srcRow + lx * 2];
            const b1 = buf[srcRow + lx * 2 + 1];
            b = ((b0 & 31) + c0) & 0xff;
            g = ((((b0 & 0xe0) >> 5) + 8 * (b1 & 3)) + c1) & 0xff;
            r = (((b1 & 0x7c) >> 2) + c2) & 0xff;
          } else {
            b = buf[srcRow + lx * 3];
            g = buf[srcRow + lx * 3 + 1];
            r = buf[srcRow + lx * 3 + 2];
          }

          let a = 255;
          if (hasAlpha) {
            if (amode === 0) a = 0;
            else if (amode === 1) a = c3;
            else if (amode === 2) a = buf[alphaStart + ly * cx + lx];
            else a = 255;
          }

          const dIdx = dstRowBase + lx * 4;
          rgba[dIdx] = r;
          rgba[dIdx + 1] = g;
          rgba[dIdx + 2] = b;
          rgba[dIdx + 3] = a;
        }
      }
    }
  }
  return { width: w, height: h, rgba, hasAlpha };
}

/**
 * Decode BP2 strip RLE used by both 1997 RU TEXTBMP.DAT (.BP2) and DFS0/DFS1 Frame 0.
 * Writes bottom-up BGR (or indexed 8bpp) into `dst` (stride = (w * bpp + 3) & ~3).
 * `srcBpp` is the size of a pixel in the strips when it is not `bpp`: 1 for a 24-bit picture whose strips
 * hold one grey byte per pixel. The rows left over after the last strip are always stored as they are.
 */
function decodeBp2Strips(buf, startPos, w, h, bpp, srcBpp = bpp) {
  const stride = (w * bpp + 3) & ~3;
  const numStrips = Math.floor(h / 8);
  const remRows = h % 8;
  const out = Buffer.alloc(h * stride);
  let pos = startPos;

  for (let s = 0; s < numStrips; s++) {
    const csz = buf.readUInt32LE(pos);
    pos += 4;
    const end = pos + csz;
    const yBase = s * 8;
    let pIdx = 0;
    const maxPixels = w * 8;

    while (pos < end) {
      const code = buf.readUInt16LE(pos);
      pos += 2;
      if (code & 0x8000) {
        const count = code & 0x7fff;
        const p0 = buf[pos];
        const p1 = srcBpp >= 2 ? buf[pos + 1] : srcBpp === bpp ? 0 : p0;
        const p2 = srcBpp >= 3 ? buf[pos + 2] : srcBpp === bpp ? 0 : p0;
        pos += srcBpp;
        for (let k = 0; k < count; k++) {
          if (pIdx < maxPixels) {
            const x = pIdx >> 3;
            const ly = pIdx & 7;
            const o = (yBase + ly) * stride + x * bpp;
            out[o] = p0;
            if (bpp === 3) { out[o + 1] = p1; out[o + 2] = p2; }
          }
          pIdx++;
        }
      } else {
        const count = code;
        for (let k = 0; k < count; k++) {
          if (pIdx < maxPixels) {
            const x = pIdx >> 3;
            const ly = pIdx & 7;
            const o = (yBase + ly) * stride + x * bpp;
            out[o] = buf[pos];
            if (bpp === 3) {
              out[o + 1] = srcBpp === 3 ? buf[pos + 1] : buf[pos];
              out[o + 2] = srcBpp === 3 ? buf[pos + 2] : buf[pos];
            }
          }
          pos += srcBpp;
          pIdx++;
        }
      }
    }
    pos = end;
  }

  if (remRows > 0 && pos + 4 <= buf.length) {
    const rsz = buf.readUInt32LE(pos);
    pos += 4;
    const copyLen = Math.min(rsz, remRows * stride, buf.length - pos);
    buf.copy(out, numStrips * 8 * stride, pos, pos + copyLen);
  }
  return { raw: out, stride };
}

/**
 * Decode 1997 Russian patch .BP2 image from TEXTBMP.DAT -> top-down RGBA.
 */
export function decodeBp2(buf) {
  const magic = buf.readUInt32LE(0);
  if (magic !== 999) {
    throw new Error(`Invalid BP2 magic: ${magic}`);
  }
  const ver = buf.readUInt32LE(4);
  const palSz = buf.readUInt32LE(8);
  const bpp = ver === 1 ? 1 : 3;
  const w = buf.readInt32LE(24 + 18);
  const h = Math.abs(buf.readInt32LE(24 + 22));
  const palOff = 24 + 54;
  const dataOff = palOff + palSz;

  // Version 3 is a 24-bit picture like version 2, but its strips keep one grey byte per pixel.
  const { raw, stride } = decodeBp2Strips(buf, dataOff, w, h, bpp, ver === 3 ? 1 : bpp);
  const rgba = Buffer.allocUnsafe(w * h * 4);

  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * stride;
    const dstRow = y * w * 4;
    if (bpp === 1) {
      for (let x = 0; x < w; x++) {
        const idx = raw[srcRow + x];
        const po = palOff + idx * 4;
        rgba[dstRow + x * 4] = buf[po + 2];
        rgba[dstRow + x * 4 + 1] = buf[po + 1];
        rgba[dstRow + x * 4 + 2] = buf[po];
        rgba[dstRow + x * 4 + 3] = 255;
      }
    } else {
      for (let x = 0; x < w; x++) {
        const so = srcRow + x * 3;
        rgba[dstRow + x * 4] = raw[so + 2];
        rgba[dstRow + x * 4 + 1] = raw[so + 1];
        rgba[dstRow + x * 4 + 2] = raw[so];
        rgba[dstRow + x * 4 + 3] = 255;
      }
    }
  }
  return { width: w, height: h, rgba };
}

function s3(v) { return (v & 4) ? (v - 8) : v; }
function s5(v) { return (v & 16) ? (v - 32) : v; }

/**
 * Decode 2006 SE DFS1 / DFS0 (.ZDF) animation archive.
 * Returns { width, height, numFrames, xo, yo, frames: Buffer[] (top-down RGBA) }.
 */
export function decodeDfs(buf) {
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic !== 'DFS1' && magic !== 'DFS0') {
    throw new Error(`Invalid DFS magic: ${magic}`);
  }
  const w = buf.readUInt32LE(4);
  const h = buf.readUInt32LE(8);
  const bw = buf.readUInt32LE(12);
  const bh = buf.readUInt32LE(16);
  const nf = buf.readUInt32LE(20);
  const xo = magic === 'DFS1' ? buf.readInt32LE(28) : 0;
  const yo = magic === 'DFS1' ? buf.readInt32LE(32) : 0;
  let pos = magic === 'DFS1' ? 36 : 28;

  const pw = bw * 4;
  const ph = bh * 4;
  // Working buffer in bottom-up BGR (size pw * ph * 3)
  const bgr = Buffer.alloc(pw * ph * 3);
  const frames = [];

  for (let f = 0; f < nf; f++) {
    const fTag = buf.subarray(pos, pos + 4).toString('ascii');
    if (fTag !== 'flag') throw new Error(`Expected 'flag' at frame ${f}, got ${fTag}`);
    const flagSz = buf.readUInt32LE(pos + 4);
    const flagOff = pos + 8;
    pos = flagOff + flagSz;

    const iTag = buf.subarray(pos, pos + 4).toString('ascii');
    if (iTag !== 'imag') throw new Error(`Expected 'imag' at frame ${f}, got ${iTag}`);
    const imagSz = buf.readUInt32LE(pos + 4);
    const imagOff = pos + 8;
    pos = imagOff + imagSz;

    if (f === 0 && flagSz === 0) {
      const { raw, stride } = decodeBp2Strips(buf, imagOff, w, h, 3);
      for (let y = 0; y < h; y++) {
        raw.copy(bgr, y * pw * 3, y * stride, y * stride + w * 3);
      }
    } else {
      let ip = imagOff;
      let blkIdx = 0;
      for (let by = 0; by < bh; by++) {
        const y0 = by * 4;
        for (let bx = 0; bx < bw; bx++, blkIdx++) {
          const x0 = bx * 4;
          const code = (buf[flagOff + (blkIdx >> 2)] >> ((blkIdx & 3) * 2)) & 3;
          if (code === 3) continue;
          if (code === 0) {
            for (let ly = 0; ly < 4; ly++) {
              const dstOff = ((y0 + ly) * pw + x0) * 3;
              buf.copy(bgr, dstOff, ip, ip + 12);
              ip += 12;
            }
          } else if (code === 1) {
            const bp = buf.readUInt16LE(ip + 16);
            let p = 0;
            for (let ly = 0; ly < 4; ly++) {
              const rowOff = ((y0 + ly) * pw + x0) * 3;
              for (let lx = 0; lx < 4; lx++, p++) {
                const v = buf[ip + p];
                const d2 = s3(v & 7);
                const d1 = s3((v >> 3) & 7);
                const d0 = s3(((v >> 6) & 3) | (((bp >> (15 - p)) & 1) << 2));
                const o = rowOff + lx * 3;
                bgr[o] = (bgr[o] + d0) & 0xff;
                bgr[o + 1] = (bgr[o + 1] + d1) & 0xff;
                bgr[o + 2] = (bgr[o + 2] + d2) & 0xff;
              }
            }
            ip += 18;
          } else if (code === 2) {
            let p = 0;
            for (let ly = 0; ly < 4; ly++) {
              const rowOff = ((y0 + ly) * pw + x0) * 3;
              for (let lx = 0; lx < 4; lx++, p++) {
                const wv = buf.readUInt16LE(ip + p * 2);
                const d2 = s5(wv & 31);
                const d1 = s5((wv >> 5) & 31);
                const d0 = s5((wv >> 10) & 31);
                const o = rowOff + lx * 3;
                bgr[o] = (bgr[o] + d0) & 0xff;
                bgr[o + 1] = (bgr[o + 1] + d1) & 0xff;
                bgr[o + 2] = (bgr[o + 2] + d2) & 0xff;
              }
            }
            ip += 32;
          }
        }
      }
    }

    // Snapshot frame to top-down RGBA (size w * h * 4)
    const rgba = Buffer.allocUnsafe(w * h * 4);
    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * pw * 3;
      const dstRow = y * w * 4;
      for (let x = 0; x < w; x++) {
        const so = srcRow + x * 3;
        const doff = dstRow + x * 4;
        rgba[doff] = bgr[so + 2];
        rgba[doff + 1] = bgr[so + 1];
        rgba[doff + 2] = bgr[so];
        rgba[doff + 3] = 255;
      }
    }
    frames.push(rgba);
  }

  return { width: w, height: h, numFrames: nf, xo, yo, frames };
}

/**
 * Convert a white-on-black subtitle bitmap (2006 SE textbmp or 1997 RU TEXTBMP.DAT)
 * into transparent-background RGBA with crisp bright letters + dark shadow preserved.
 */
export function makeSubtitleRgba(width, height, rgba) {
  const out = Buffer.allocUnsafe(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
    if (maxC <= 6) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    } else {
      // Un-premultiply over black so anti-aliased edge pixels stay luminous white/tinted
      const alpha = maxC >= 220 ? 255 : Math.min(255, Math.round((maxC / 220) * 255));
      const scale = 255 / maxC;
      out[i] = Math.min(255, Math.round(r * scale));
      out[i + 1] = Math.min(255, Math.round(g * scale));
      out[i + 2] = Math.min(255, Math.round(b * scale));
      out[i + 3] = alpha;
    }
  }
  return out;
}

/**
 * Apply Win32 SRCAND mask (white=transparent, black=opaque) onto color RGBA.
 */
export function applyAndMask(colorImg, maskImg) {
  const w = colorImg.width;
  const h = colorImg.height;
  const out = Buffer.from(colorImg.rgba);
  const mw = maskImg.width;
  const mh = maskImg.height;
  for (let y = 0; y < h; y++) {
    const my = Math.min(mh - 1, Math.floor((y * mh) / h));
    for (let x = 0; x < w; x++) {
      const mx = Math.min(mw - 1, Math.floor((x * mw) / w));
      const mOff = (my * mw + mx) * 4;
      const gray = (maskImg.rgba[mOff] + maskImg.rgba[mOff + 1] + maskImg.rgba[mOff + 2]) / 3;
      const alpha = Math.max(0, Math.min(255, Math.round(255 - gray)));
      out[(y * w + x) * 4 + 3] = alpha;
    }
  }
  return out;
}

/**
 * Key out a solid color (default black for SRCPAINT overlays without AND mask).
 */
export function applyColorKey(rgba, keyMode = 'black') {
  const out = Buffer.from(rgba);
  if (keyMode === 'black') {
    for (let i = 0; i < out.length; i += 4) {
      if (out[i] <= 6 && out[i + 1] <= 6 && out[i + 2] <= 6) {
        out[i + 3] = 0;
      }
    }
  } else if (keyMode === 'magenta') {
    for (let i = 0; i < out.length; i += 4) {
      if (out[i] >= 245 && out[i + 1] <= 10 && out[i + 2] >= 245) {
        out[i + 3] = 0;
      }
    }
  }
  return out;
}
