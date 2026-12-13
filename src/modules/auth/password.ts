import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

/**
 * Password hashing with scrypt from `node:crypto` — no native dependency.
 *
 * Stored format: `scrypt$N$r$p$<salt base64>$<hash base64>`. The cost
 * parameters travel with the hash, so they can be raised later without
 * invalidating existing passwords (see `needsRehash`).
 *
 * N=2^15, r=8, p=1 (~32 MiB, tens of milliseconds) follows the OWASP
 * guidance for scrypt when memory is limited; raise N as hardware allows.
 */
const COST = { N: 2 ** 15, r: 8, p: 1 } as const;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const SCHEME = "scrypt";
const MAX_N = 2 ** 20; // refuse absurd parameters read back from storage
const MAX_PASSWORD_LENGTH = 1024;

/** scrypt needs ~128*N*r bytes; Node's default maxmem (32 MiB) is too tight. */
function maxmemFor(N: number, r: number): number {
  return 128 * N * r * 2;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await scryptAsync(password, salt, KEY_LENGTH, {
    ...COST,
    maxmem: maxmemFor(COST.N, COST.r),
  });
  return [
    SCHEME,
    COST.N,
    COST.r,
    COST.p,
    salt.toString("base64"),
    hash.toString("base64"),
  ].join("$");
}

interface ParsedHash {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

function parseHash(stored: string): ParsedHash | undefined {
  const [scheme, n, r, p, salt, hash, ...rest] = stored.split("$");
  if (scheme !== SCHEME || !hash || rest.length > 0) {
    return;
  }
  const parsed = {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    salt: Buffer.from(salt ?? "", "base64"),
    hash: Buffer.from(hash, "base64"),
  };
  const valid =
    Number.isInteger(parsed.N) &&
    parsed.N > 1 &&
    parsed.N <= MAX_N &&
    // scrypt requires N to be a power of two
    // biome-ignore lint/suspicious/noBitwiseOperators: power-of-two check
    (parsed.N & (parsed.N - 1)) === 0 &&
    Number.isInteger(parsed.r) &&
    parsed.r > 0 &&
    parsed.r <= 32 &&
    Number.isInteger(parsed.p) &&
    parsed.p > 0 &&
    parsed.p <= 16 &&
    parsed.salt.length > 0 &&
    parsed.hash.length > 0;
  return valid ? parsed : undefined;
}

/** Constant-time comparison. Returns false (never throws) for malformed input. */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const parsed = parseHash(stored);
  if (!parsed || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  const candidate = await scryptAsync(
    password,
    parsed.salt,
    parsed.hash.length,
    {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: maxmemFor(parsed.N, parsed.r),
    }
  );
  return timingSafeEqual(candidate, parsed.hash);
}

/** True when the stored hash was made with weaker parameters than today's. */
export function needsRehash(stored: string): boolean {
  const parsed = parseHash(stored);
  return !parsed || parsed.N < COST.N || parsed.r < COST.r || parsed.p < COST.p;
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns the same CPU as a real verification. Used when a login names an
 * unknown email so response time doesn't reveal whether the account exists.
 */
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummyHash);
}
