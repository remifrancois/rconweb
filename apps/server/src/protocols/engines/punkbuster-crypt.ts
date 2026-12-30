/**
 * How PunkBuster's UCON hides its text: every byte is XORed with a key stream made from the password alone.
 * The stream starts over for each packet, so this keeps the text from a casual look, not from an attacker.
 *
 *   digest(n)  = MD5 of the password, with n * 11, 71, 37 and 97 added to MD5's four start words
 *   key stream = low byte of each number of MT19937 (1998 seeding), seeded with the first word of digest(3)
 *   proof      = digest(server challenge), XORed with the key stream
 */

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const START = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
const FACTORS = [11, 71, 37, 97];

/** MD5 (RFC 1321) with shifted start words, which node:crypto can't do. `shift` 0 is plain MD5. */
export function pbDigest(data: Buffer, shift: number): Buffer {
  const padded = Buffer.alloc(((data.length + 8) >> 6) * 64 + 64);
  data.copy(padded);
  padded[data.length] = 0x80;
  padded.writeUInt32LE((data.length * 8) >>> 0, padded.length - 8);
  const state = START.map((w, i) => (w + Math.imul(shift, FACTORS[i]!)) >>> 0);
  for (let at = 0; at < padded.length; at += 64) {
    let [a, b, c, d] = state as [number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      let mix: number;
      let word: number;
      if (round === 0) [mix, word] = [(b & c) | (~b & d), i];
      else if (round === 1) [mix, word] = [(d & b) | (~d & c), (5 * i + 1) % 16];
      else if (round === 2) [mix, word] = [b ^ c ^ d, (3 * i + 5) % 16];
      else [mix, word] = [c ^ (b | ~d), (7 * i) % 16];
      const sum = (a + mix + SINES[i]! + padded.readUInt32LE(at + word * 4)) >>> 0;
      const by = SHIFTS[round * 4 + (i % 4)]!;
      [a, d, c, b] = [d, c, b, (b + ((sum << by) | (sum >>> (32 - by)))) >>> 0];
    }
    [a, b, c, d].forEach((w, i) => (state[i] = (state[i]! + w) >>> 0));
  }
  const out = Buffer.alloc(16);
  state.forEach((w, i) => out.writeUInt32LE(w, i * 4));
  return out;
}

/** Length of the key stream: one round of the generator. Nothing longer fits in a packet. */
export const PB_KEY_BYTES = 624;

export function pbKeyStream(password: Buffer): Buffer {
  const n = PB_KEY_BYTES;
  const s = new Uint32Array(n);
  s[0] = pbDigest(password, 3).readUInt32LE(0);
  for (let i = 1; i < n; i++) s[i] = Math.imul(69069, s[i - 1]!);
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const y = (s[i]! & 0x80000000) | (s[(i + 1) % n]! & 0x7fffffff);
    s[i] = s[(i + 397) % n]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
    let t = s[i]!;
    t ^= t >>> 11;
    t ^= (t << 7) & 0x9d2c5680;
    t ^= (t << 15) & 0xefc60000;
    out[i] = (t ^ (t >>> 18)) & 0xff;
  }
  return out;
}

export function pbXor(data: Buffer, key: Buffer): Buffer {
  if (data.length > key.length) throw new Error("Too long for a PunkBuster packet");
  return Buffer.from(data.map((b, i) => b ^ key[i]!));
}
