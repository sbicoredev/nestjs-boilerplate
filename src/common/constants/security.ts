import type { HelmetOptions } from "helmet";

export const CORS_HEADERS = [
  "Accept",
  "Content-Type",
  "Authorization",
  "X-Requested-With",
  "X-Request-Id",
  "X-Correlation-Id",
  // W3C Trace Context, so browser RUM / other services can join a trace.
  "Traceparent",
  "Tracestate",
];
export const CORS_METHODS = [
  "GET",
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
  "OPTIONS",
  "HEAD",
];

/**
 * Strict CSP for the JSON API, applied to every route except the
 * development-only docs UI. An API never needs to load or embed anything,
 * so everything is denied.
 */
export const API_HELMET_OPTIONS: Readonly<HelmetOptions> = {
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: [`'none'`],
      baseUri: [`'none'`],
      formAction: [`'none'`],
      frameAncestors: [`'none'`],
    },
  },
};

/**
 * Permissive CSP for the API docs UI (Scalar), which needs inline scripts,
 * eval and CDN assets. Only ever applied to the docs path, and only when
 * the docs are mounted (development).
 */
export const DOCS_HELMET_OPTIONS: Readonly<HelmetOptions> = {
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: [`'self'`],
      imgSrc: [`'self'`, "data:", "cdn.jsdelivr.net"],
      fontSrc: [`'self'`, "fonts.scalar.com", "data:"],
      scriptSrc: [
        `'self'`,
        `https: 'unsafe-inline'`,
        "cdn.jsdelivr.net",
        `'unsafe-eval'`,
      ],
      styleSrc: [
        `'self'`,
        `'unsafe-inline'`,
        "cdn.jsdelivr.net",
        "fonts.googleapis.com",
        "unpkg.com",
      ],
      connectSrc: [`'self'`, "cdn.jsdelivr.net", "unpkg.com"],
    },
  },
};
