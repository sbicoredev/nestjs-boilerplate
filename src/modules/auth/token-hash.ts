import { createHash, randomBytes } from "node:crypto";

/** sha256 hex digest: how refresh and one-time tokens are stored. */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** 32 random bytes, base64url encoded (43 chars). */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}
