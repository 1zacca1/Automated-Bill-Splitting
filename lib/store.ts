import { Redis } from "@upstash/redis";
import { AppError } from "./errors";

/** The only thing the rest of the app knows about storage. */
export interface BillStore {
  create(id: string, data: string, ttlSeconds: number): Promise<void>;
  get(id: string): Promise<{ data: string; version: number } | null>;
  /** Saves only if nobody else saved since `version`. Keeps the expiry date. */
  replace(id: string, version: number, data: string): Promise<"ok" | "conflict" | "missing">;
  /** Counts a hit and returns how many there were in the current window. */
  hit(key: string, windowSeconds: number): Promise<number>;
}

export class MemoryStore implements BillStore {
  private bills = new Map<string, { data: string; version: number; expires: number }>();
  private counters = new Map<string, { count: number; expires: number }>();
  constructor(private now: () => number = Date.now) {}

  async create(id: string, data: string, ttlSeconds: number) {
    if (this.live(id)) throw new Error("Bill id already exists");
    this.bills.set(id, { data, version: 1, expires: this.now() + ttlSeconds * 1000 });
  }

  async get(id: string) {
    const bill = this.live(id);
    return bill ? { data: bill.data, version: bill.version } : null;
  }

  async replace(id: string, version: number, data: string) {
    const bill = this.live(id);
    if (!bill) return "missing" as const;
    if (bill.version !== version) return "conflict" as const;
    bill.data = data;
    bill.version += 1;
    return "ok" as const;
  }

  async hit(key: string, windowSeconds: number) {
    const existing = this.counters.get(key);
    const counter =
      existing && existing.expires > this.now()
        ? existing
        : { count: 0, expires: this.now() + windowSeconds * 1000 };
    counter.count += 1;
    this.counters.set(key, counter);
    return counter.count;
  }

  private live(id: string) {
    const bill = this.bills.get(id);
    if (bill && bill.expires <= this.now()) {
      this.bills.delete(id);
      return undefined;
    }
    return bill;
  }
}

// Each script runs as one step in Redis, so two guests can never interleave.
const CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'v', 1, 'd', ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
return 1`;
const REPLACE = `
local v = redis.call('HGET', KEYS[1], 'v')
if not v then return -1 end
if v ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'v', tonumber(v) + 1, 'd', ARGV[2])
return 1`;
const HIT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n`;
const GET = `return redis.call('HMGET', KEYS[1], 'v', 'd')`;

export class RedisStore implements BillStore {
  constructor(private redis: Redis) {}

  async create(id: string, data: string, ttlSeconds: number) {
    const ok = await this.redis.eval(CREATE, [`bill:${id}`], [data, String(ttlSeconds)]);
    if (Number(ok) !== 1) throw new Error("Bill id already exists");
  }

  async get(id: string) {
    const row = (await this.redis.eval(GET, [`bill:${id}`], [])) as [string | null, string | null];
    const [version, data] = row;
    if (version === null || data === null) return null;
    return { data, version: Number(version) };
  }

  async replace(id: string, version: number, data: string) {
    const result = Number(
      await this.redis.eval(REPLACE, [`bill:${id}`], [String(version), data]),
    );
    return result === 1 ? "ok" : result === 0 ? "conflict" : "missing";
  }

  async hit(key: string, windowSeconds: number) {
    return Number(await this.redis.eval(HIT, [`limit:${key}`], [String(windowSeconds)]));
  }
}

function redisCredentials() {
  // The Vercel Marketplace integration sets KV_*; Upstash's own console uses UPSTASH_*.
  const env = process.env;
  if (env.KV_REST_API_URL && env.KV_REST_API_TOKEN) {
    return { url: env.KV_REST_API_URL, token: env.KV_REST_API_TOKEN };
  }
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    return { url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN };
  }
  return null;
}

/** Memory is only acceptable on a developer's machine: it forgets everything. */
export function storageReady(): boolean {
  return redisCredentials() !== null || process.env.NODE_ENV !== "production";
}

const globals = globalThis as typeof globalThis & { __billStore?: BillStore };

export function getStore(): BillStore {
  if (globals.__billStore) return globals.__billStore;
  const credentials = redisCredentials();
  if (credentials) {
    // Bills are stored as strings and must come back byte for byte.
    globals.__billStore = new RedisStore(
      new Redis({ ...credentials, automaticDeserialization: false, enableTelemetry: false }),
    );
  } else if (process.env.NODE_ENV !== "production") {
    globals.__billStore = new MemoryStore();
  } else {
    throw new AppError("storage_missing", 503);
  }
  return globals.__billStore;
}
