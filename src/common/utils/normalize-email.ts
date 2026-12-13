/**
 * Canonical form used for storing and looking up email addresses:
 * trimmed and lower-cased. (Plus-addressing and provider-specific dot
 * rules are deliberately left alone: `a+b@x.com` is a different mailbox.)
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
