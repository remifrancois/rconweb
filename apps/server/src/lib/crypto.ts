import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Loads a 32-byte key from env, or from a file created on first run with owner-only permissions. */
export function loadKey(dataDir: string, fileName: string, envHex: string | null): Buffer {
  if (envHex) {
    if (!/^[0-9a-fA-F]{64}$/.test(envHex)) throw new Error("RCON_SECRET_KEY must be 64 hex characters");
    return Buffer.from(envHex, "hex");
  }
  const file = path.join(dataDir, fileName);
  if (fs.existsSync(file)) {
    const hex = fs.readFileSync(file, "utf8").trim();
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`${file} is corrupt`);
    return Buffer.from(hex, "hex");
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key.toString("hex"), { mode: 0o600, flag: "wx" });
  return key;
}

/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export class SecretBox {
  constructor(private readonly key: Buffer) {}

  encrypt(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.key, iv, { authTagLength: 16 });
    const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
  }

  decrypt(blob: string): string {
    const raw = Buffer.from(blob, "base64");
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ct = raw.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", this.key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  }
}

/** OWASP's 16 MB scrypt profile. The parameters are stored in each hash, so they can be raised later. */
const SCRYPT = { N: 16384, r: 8, p: 5, keylen: 64 } as const;

/** Runs on a worker thread: sign-in attempts must not freeze the panel. */
const scrypt = (password: string, salt: Buffer, keylen: number, options: crypto.ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => crypto.scrypt(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64!, "base64");
  if (!expected.length) return false;
  const actual = await scrypt(password, Buffer.from(saltB64!, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return crypto.timingSafeEqual(actual, expected);
}

/** True for hashes made with other parameters than the current ones. */
export const needsRehash = (stored: string): boolean => !stored.startsWith(`scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$`);

/** A hash to compare against when the user doesn't exist, so timing doesn't reveal valid usernames. */
export const DUMMY_HASH = await hashPassword(crypto.randomBytes(16).toString("hex"));
