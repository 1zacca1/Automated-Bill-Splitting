import { randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, RedisStore, getStore, storageReady, type BillStore } from "@/lib/store";

// Set TEST_REDIS_REST_URL and TEST_REDIS_REST_TOKEN to run the same checks on Redis.
const url = process.env.TEST_REDIS_REST_URL;
const token = process.env.TEST_REDIS_REST_TOKEN ?? "";
const stores: [string, () => BillStore][] = [["memory", () => new MemoryStore()]];
if (url) {
  stores.push([
    "redis",
    () =>
      new RedisStore(
        new Redis({ url, token, automaticDeserialization: false, enableTelemetry: false }),
      ),
  ]);
}

describe.each(stores)("%s store", (_name, make) => {
  const id = () => randomBytes(8).toString("hex");

  it("creates, reads and replaces, byte for byte", async () => {
    const store = make();
    const key = id();
    const data = JSON.stringify({ name: "Bjørn 🍷", n: 1, big: "00012345678901234567890" });
    expect(await store.get(key)).toBeNull();
    await store.create(key, data, 60);
    expect(await store.get(key)).toEqual({ data, version: 1 });
    await expect(store.create(key, data, 60)).rejects.toThrow();
    expect(await store.replace(key, 1, "{}")).toBe("ok");
    expect(await store.get(key)).toEqual({ data: "{}", version: 2 });
    expect(await store.replace(id(), 1, "{}")).toBe("missing");
  });

  it("lets only one of many simultaneous saves win", async () => {
    const store = make();
    const key = id();
    await store.create(key, "start", 60);
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => store.replace(key, 1, `save ${i}`)),
    );
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => r === "conflict")).toHaveLength(19);
  });

  it("expires bills, and saving does not extend their life", async () => {
    const store = make();
    const key = id();
    await store.create(key, "x", 1);
    await new Promise((r) => setTimeout(r, 500));
    expect(await store.replace(key, 1, "y")).toBe("ok");
    await new Promise((r) => setTimeout(r, 700));
    expect(await store.get(key)).toBeNull();
  });

  it("counts hits per window", async () => {
    const store = make();
    const key = id();
    expect([await store.hit(key, 1), await store.hit(key, 1), await store.hit(id(), 1)]).toEqual([
      1, 2, 1,
    ]);
    await new Promise((r) => setTimeout(r, 1100));
    expect(await store.hit(key, 1)).toBe(1);
  });
});

describe("choosing a store", () => {
  const names = [
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
  ];
  const clear = () => {
    delete (globalThis as { __billStore?: unknown }).__billStore;
    for (const name of names) vi.stubEnv(name, "");
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    delete (globalThis as { __billStore?: unknown }).__billStore;
  });

  it("refuses to run production without Redis", () => {
    clear();
    vi.stubEnv("NODE_ENV", "production");
    expect(storageReady()).toBe(false);
    expect(() => getStore()).toThrow("storage_missing");
  });

  it("uses memory in development", () => {
    clear();
    vi.stubEnv("NODE_ENV", "development");
    expect(getStore()).toBeInstanceOf(MemoryStore);
  });

  it.each([names.slice(0, 2), names.slice(2)])("accepts %s and %s", (urlName, tokenName) => {
    clear();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(urlName!, "https://example.upstash.io");
    vi.stubEnv(tokenName!, "secret");
    expect(storageReady()).toBe(true);
    expect(getStore()).toBeInstanceOf(RedisStore);
  });
});
