/**
 * The decoded pictures and films the stage keeps, under one budget of bytes.
 *
 * A decoded picture takes 4 bytes a pixel, whatever its file took: a 1894 x 1024 picture is about 7.5 MB, and
 * a film holds every frame (c256all, 43 frames of 1024 x 554, is about 93 MB). Entries are promises; one is
 * counted once it has resolved to something. When the total passes the budget, the least recently used go
 * first. An entry that goes is only let go of, not closed: a picture still on the stage keeps showing, and
 * its memory comes back once nothing shows it.
 */
export class DecodedCache {
  constructor(budget) {
    this.budget = budget;
    this.bytes = 0;
    this._entries = new Map(); // key -> { p, bytes }, least recently used first
  }

  get size() { return this._entries.size; }

  /** The entry for `key`, which is now the most recently used. */
  get(key) {
    const e = this._entries.get(key);
    if (!e) return undefined;
    this._entries.delete(key);
    this._entries.set(key, e);
    return e.p;
  }

  /** The entry for `key`, left where it is in the order. */
  peek(key) { return this._entries.get(key)?.p; }

  /** Keeps `p` as `key`; `bytesOf(value)` is what its value takes once it has resolved. Returns `p`. */
  set(key, p, bytesOf) {
    this.delete(key);
    const e = { p, bytes: 0 };
    this._entries.set(key, e);
    p.then((v) => {
      if (!v || this._entries.get(key) !== e) return;
      e.bytes = bytesOf(v);
      this.bytes += e.bytes;
      this._trim(e);
    }, () => {});
    return p;
  }

  delete(key) {
    const e = this._entries.get(key);
    if (!e) return;
    this._entries.delete(key);
    this.bytes -= e.bytes;
  }

  // Least recently used first. Entries still loading are passed over, as letting them go frees nothing yet,
  // and so is the one just counted, so that a single entry over the whole budget is still kept.
  _trim(keep) {
    for (const [key, e] of this._entries) {
      if (this.bytes <= this.budget) return;
      if (e !== keep && e.bytes) this.delete(key);
    }
  }
}
