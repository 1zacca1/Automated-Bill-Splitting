import { AppError } from "@/lib/errors";
import { limitVisitor, respond } from "@/lib/http";
import { detectImageType, readReceipt } from "@/lib/receipt";
import { getStore } from "@/lib/store";

// Vercel rejects request bodies over 4.5 MB, so stay safely below.
const MAX_IMAGE_BYTES = 4_000_000;
const SCANS_PER_VISITOR_PER_HOUR = 10;
const DAY = 24 * 60 * 60;

export const maxDuration = 300;

export async function POST(request: Request) {
  return respond(async () => {
    if (!process.env.ANTHROPIC_API_KEY) throw new AppError("scan_disabled", 503);
    const store = getStore();

    if (Number(request.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) {
      throw new AppError("scan_too_large", 413);
    }
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) throw new AppError("scan_too_large", 413);
    const mediaType = detectImageType(bytes);
    if (!mediaType) throw new AppError("scan_bad_image", 415);

    await limitVisitor(store, request, "scan", SCANS_PER_VISITOR_PER_HOUR);
    const dailyLimit = Number(process.env.SCAN_DAILY_LIMIT) || 100;
    if ((await store.hit("scan:everyone", DAY)) > dailyLimit) {
      throw new AppError("rate_limited", 429);
    }

    // The photo lives only in this request; it is never written anywhere.
    return readReceipt({ data: Buffer.from(bytes).toString("base64"), mediaType });
  });
}
