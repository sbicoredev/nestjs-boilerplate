import { loadEnv } from "./load-env.js";

// Import this module *first* (before anything that reads `process.env` at
// import or construction time, e.g. the OpenTelemetry SDK). ES module
// imports evaluate in order, so this guarantees `.env` is loaded before the
// modules imported after it are evaluated.
loadEnv();
