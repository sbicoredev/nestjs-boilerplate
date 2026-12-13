import { describe, expect, it } from "vitest";

import { parseRedisUrl } from "./parse-redis-url.js";

const BAD_SCHEME = /redis:\/\/ or rediss:\/\//u;
const NOT_A_URL = /not a valid URL/u;

describe("parseRedisUrl", () => {
  it("extracts host, port, credentials and the given db", () => {
    expect(
      parseRedisUrl("redis://default:s3cret@cache.internal:6380", 2)
    ).toEqual({
      host: "cache.internal",
      port: 6380,
      username: "default",
      password: "s3cret",
      db: 2,
    });
  });

  it("defaults the port and omits absent credentials", () => {
    expect(parseRedisUrl("redis://localhost", 0)).toEqual({
      host: "localhost",
      port: 6379,
      db: 0,
    });
  });

  it("decodes percent-encoded credentials", () => {
    const options = parseRedisUrl("redis://us%40er:p%2Fw%3Aord@h:1", 1);
    expect(options).toMatchObject({ username: "us@er", password: "p/w:ord" });
  });

  it("enables TLS for rediss://", () => {
    expect(parseRedisUrl("rediss://h:6379", 1)).toMatchObject({ tls: {} });
    expect(parseRedisUrl("redis://h:6379", 1)).not.toHaveProperty("tls");
  });

  it("ignores any db path in the URL: QUEUE_DB always wins", () => {
    expect(parseRedisUrl("redis://h:6379/7", 3)).toMatchObject({ db: 3 });
  });

  it("rejects non-redis schemes and garbage", () => {
    expect(() => parseRedisUrl("http://h", 0)).toThrow(BAD_SCHEME);
    expect(() => parseRedisUrl("not a url", 0)).toThrow(NOT_A_URL);
  });
});
