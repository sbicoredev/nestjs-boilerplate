import { describe, expect, it } from "vitest";

import {
  assertValidRedisUrl,
  redisConnectionOptions,
  redisUrlForDb,
} from "./redis-url.js";

const BAD_SCHEME = /redis:\/\/ or rediss:\/\//u;
const NOT_A_URL = /not a valid URL/u;
const NO_QUERY = /query string or fragment/u;

describe("redisUrlForDb", () => {
  it("appends the database index", () => {
    expect(redisUrlForDb("redis://localhost:6379", 2)).toBe(
      "redis://localhost:6379/2"
    );
  });

  it.each([
    ["a trailing slash", "redis://localhost:6379/"],
    ["an existing database path", "redis://localhost:6379/7"],
  ])("replaces the path when the URL has %s", (_label, url) => {
    // Plain concatenation used to turn these into ".../7/2" or "...//2".
    expect(redisUrlForDb(url, 2)).toBe("redis://localhost:6379/2");
  });

  it("keeps credentials percent-encoded exactly as given", () => {
    expect(redisUrlForDb("redis://us%40er:p%2Fw%3Aord@h:6380", 1)).toBe(
      "redis://us%40er:p%2Fw%3Aord@h:6380/1"
    );
  });

  it("keeps the rediss:// scheme so TLS stays on", () => {
    expect(redisUrlForDb("rediss://h:6379", 3)).toBe("rediss://h:6379/3");
  });

  it("rejects what assertValidRedisUrl rejects", () => {
    expect(() => redisUrlForDb("http://h", 0)).toThrow(BAD_SCHEME);
  });
});

describe("redisConnectionOptions", () => {
  it("extracts host, port, credentials and the given db", () => {
    expect(
      redisConnectionOptions("redis://default:s3cret@cache.internal:6380", 2)
    ).toEqual({
      host: "cache.internal",
      port: 6380,
      username: "default",
      password: "s3cret",
      db: 2,
    });
  });

  it("defaults the port and omits absent credentials", () => {
    expect(redisConnectionOptions("redis://localhost", 0)).toEqual({
      host: "localhost",
      port: 6379,
      db: 0,
    });
  });

  it("decodes percent-encoded credentials", () => {
    expect(
      redisConnectionOptions("redis://us%40er:p%2Fw%3Aord@h:1", 1)
    ).toMatchObject({ username: "us@er", password: "p/w:ord" });
  });

  it("enables TLS for rediss://", () => {
    expect(redisConnectionOptions("rediss://h:6379", 1)).toMatchObject({
      tls: {},
    });
    expect(redisConnectionOptions("redis://h:6379", 1)).not.toHaveProperty(
      "tls"
    );
  });

  it("ignores any db path in the URL: the per-feature db always wins", () => {
    expect(redisConnectionOptions("redis://h:6379/7", 3)).toMatchObject({
      db: 3,
    });
  });
});

describe("assertValidRedisUrl", () => {
  it.each([
    "redis://localhost:6379",
    "redis://localhost:6379/",
    "rediss://user:pw@host:6380",
  ])("accepts %s", (url) => {
    expect(() => assertValidRedisUrl(url)).not.toThrow();
  });

  it("rejects non-redis schemes and garbage", () => {
    expect(() => assertValidRedisUrl("http://h")).toThrow(BAD_SCHEME);
    expect(() => assertValidRedisUrl("not a url")).toThrow(NOT_A_URL);
  });

  it.each(["redis://h:6379?family=6", "redis://h:6379/0#frag"])(
    "rejects settings that no consumer reads: %s",
    (url) => {
      expect(() => assertValidRedisUrl(url)).toThrow(NO_QUERY);
    }
  );
});
