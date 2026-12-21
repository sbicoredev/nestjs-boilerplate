const TRUE_VALUES = new Set(["true", "1", "yes", "on"]);
const FALSE_VALUES = new Set(["false", "0", "no", "off"]);

/**
 * Parses a boolean written as text (case-insensitive): true/false, 1/0,
 * yes/no, on/off. Returns `undefined` for anything else, including an empty
 * string, so callers decide whether that means "unset" or "invalid".
 *
 * Unrecognised text must never be read as `false`: for flags such as
 * DB_ENABLE_SSL or RATE_LIMIT_ENABLED a typo would silently turn a security
 * control off.
 */
export function parseBoolean(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) {
    return true;
  }
  return FALSE_VALUES.has(normalized) ? false : undefined;
}

/**
 * Reads a boolean from an environment-like object for code that runs before
 * (or outside) Nest's validated config. Unset or empty falls back to
 * `fallback`; an unrecognised value throws.
 */
export function readBooleanEnv(
  env: Record<string, string | undefined>,
  name: string,
  fallback: boolean
): boolean {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const parsed = parseBoolean(raw);
  if (parsed === undefined) {
    throw new Error(
      `${name} must be one of true/false, 1/0, yes/no, on/off (got "${raw}").`
    );
  }
  return parsed;
}
