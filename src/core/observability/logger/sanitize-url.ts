import { SENSITIVE_QUERY_PARAMS } from "../observability.constants.js";

const REDACTED = "[Redacted]";
const SENSITIVE = new Set(SENSITIVE_QUERY_PARAMS);

/**
 * Masks the values of sensitive query parameters (`?token=...`) in a
 * request URL or path. Everything else, including the order and the
 * parameter names, is left untouched so the line stays useful.
 */
export function sanitizeUrl(url: string | undefined): string {
  if (!url) {
    return "";
  }
  const queryStart = url.indexOf("?");
  if (queryStart === -1) {
    return url;
  }
  const hashStart = url.indexOf("#", queryStart);
  const query = url.slice(
    queryStart + 1,
    hashStart === -1 ? undefined : hashStart
  );
  const rest = hashStart === -1 ? "" : url.slice(hashStart);

  const masked = query
    .split("&")
    .map((pair) => {
      const eq = pair.indexOf("=");
      const name = eq === -1 ? pair : pair.slice(0, eq);
      return SENSITIVE.has(safeDecode(name).toLowerCase())
        ? `${name}=${REDACTED}`
        : pair;
    })
    .join("&");

  return `${url.slice(0, queryStart)}?${masked}${rest}`;
}

/** Same as sanitizeUrl for an already-parsed query object. */
export function sanitizeQuery(query: unknown): unknown {
  if (typeof query !== "object" || query === null) {
    return query;
  }
  return Object.fromEntries(
    Object.entries(query).map(([name, value]) => [
      name,
      SENSITIVE.has(name.toLowerCase()) ? REDACTED : value,
    ])
  );
}

/** URL without its query string: safe and low-cardinality for messages. */
export function pathOnly(url: string | undefined): string {
  return (url ?? "").split("?")[0] ?? "";
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
