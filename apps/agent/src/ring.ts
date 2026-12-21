/** Fixed-capacity line buffer (oldest lines dropped first). */
export class RingBuffer {
  private buf: string[] = [];
  private start = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error("capacity must be a positive integer");
  }

  push(line: string): void {
    if (this.buf.length < this.capacity) {
      this.buf.push(line);
      return;
    }
    this.buf[this.start] = line;
    this.start = (this.start + 1) % this.capacity;
  }

  get size(): number {
    return this.buf.length;
  }

  /** Last `n` lines, oldest first. */
  tail(n = this.capacity): string[] {
    const ordered = this.start === 0 ? this.buf.slice() : [...this.buf.slice(this.start), ...this.buf.slice(0, this.start)];
    return n >= ordered.length ? ordered : ordered.slice(ordered.length - Math.max(0, n));
  }
}

export const MAX_LINE_CHARS = 4096;

/** Splits a byte stream into lines (handles \n, \r\n, \r) and bounds partial-line growth. */
export class LineSplitter {
  private partial = "";

  constructor(private readonly onLine: (line: string) => void) {}

  write(chunk: Buffer | string): void {
    const text = this.partial + (typeof chunk === "string" ? chunk : chunk.toString("utf8"));
    const parts = text.split(/\r\n|\n|\r/);
    this.partial = parts.pop() ?? "";
    for (const p of parts) this.onLine(p.slice(0, MAX_LINE_CHARS));
    if (this.partial.length > MAX_LINE_CHARS) {
      this.onLine(this.partial.slice(0, MAX_LINE_CHARS));
      this.partial = "";
    }
  }

  flush(): void {
    if (this.partial) this.onLine(this.partial);
    this.partial = "";
  }
}
