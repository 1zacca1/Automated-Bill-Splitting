import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { AppError } from "./errors";
import type { BillStore } from "./store";

const MAX_JSON_BYTES = 200_000;

export async function respond(work: () => Promise<unknown>): Promise<NextResponse> {
  const headers = { "Cache-Control": "no-store" };
  try {
    return NextResponse.json(await work(), { headers });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.code }, { status: error.status, headers });
    }
    // Redis errors can quote the whole command, which would put names in the logs.
    const message = error instanceof Error ? error.message.split("command was")[0] : "unknown";
    console.error("Unexpected error:", message?.slice(0, 300));
    return NextResponse.json({ error: "server_error" }, { status: 500, headers });
  }
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_JSON_BYTES) {
    throw new AppError("invalid_input", 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    throw new AppError("invalid_input", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError("invalid_input", 400);
  return parsed.data;
}

export function bearer(request: Request): string | null {
  return /^Bearer ([\w-]{20,100})$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
}

/** Vercel sets these headers itself, so visitors cannot fake them there. */
function visitorKey(request: Request): string {
  const ip =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

export async function limitVisitor(
  store: BillStore,
  request: Request,
  action: string,
  perHour: number,
) {
  if ((await store.hit(`${action}:${visitorKey(request)}`, 3600)) > perHour) {
    throw new AppError("rate_limited", 429);
  }
}
