/**
 * Reassembly of split UDP responses (header FE FF FF FF).
 * Returns the whole payload (starting with FF FF FF FF) once all parts arrived, or null while waiting.
 */

/** Limits for replies from servers we do not control: unfinished answers kept at once, and bytes per answer. */
const MAX_PENDING = 8;
const MAX_BYTES = 1024 * 1024;

interface Partial {
  total: number;
  parts: Map<number, Buffer>;
}

const isSplit = (b: Buffer) => b.length >= 4 && b.readInt32LE(0) === -2;

/** GoldSrc: int32 -2, int32 id, byte (index << 4 | total), payload */
export class GoldSrcSplitAssembler {
  private pending = new Map<number, Partial>();

  push(msg: Buffer): Buffer | null {
    if (!isSplit(msg)) return msg;
    if (msg.length < 9) return null;
    const id = msg.readInt32LE(4);
    const b = msg[8]!;
    const total = b & 0x0f;
    const index = b >> 4;
    return collect(this.pending, id, total, index, msg.subarray(9));
  }
}

/** Source: int32 -2, int32 id, byte total, byte index, int16 maxSize, payload. Compressed (bzip2) parts are not supported. */
export class SourceSplitAssembler {
  private pending = new Map<number, Partial>();

  push(msg: Buffer): Buffer | null {
    if (!isSplit(msg)) return msg;
    if (msg.length < 12) return null;
    const id = msg.readInt32LE(4);
    if (id & 0x80000000) throw new Error("Compressed split packets are not supported");
    const total = msg[8]!;
    const index = msg[9]!;
    return collect(this.pending, id, total, index, msg.subarray(12));
  }
}

function collect(
  pending: Map<number, Partial>,
  id: number,
  total: number,
  index: number,
  payload: Buffer,
): Buffer | null {
  if (total === 0 || index >= total) return null;
  let p = pending.get(id);
  if (!p) {
    if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value!);
    p = { total, parts: new Map() };
    pending.set(id, p);
  }
  p.parts.set(index, payload);
  let bytes = 0;
  for (const part of p.parts.values()) bytes += part.length;
  if (bytes > MAX_BYTES) {
    pending.delete(id);
    return null;
  }
  if (p.parts.size < p.total) return null;
  pending.delete(id);
  const ordered: Buffer[] = [];
  for (let i = 0; i < p.total; i++) {
    const part = p.parts.get(i);
    if (!part) return null;
    ordered.push(part);
  }
  return Buffer.concat(ordered);
}
