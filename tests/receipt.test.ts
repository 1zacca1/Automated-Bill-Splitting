import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectImageType, readReceipt } from "@/lib/receipt";

const image = { data: "/9j/", mediaType: "image/jpeg" as const };
const good = {
  is_receipt: true,
  currency: "NOK",
  items: [
    { name: "Pils 0,5", quantity: 3, line_total: "357.00", category: "alcohol" },
    { name: "Pizza", quantity: 1, line_total: "smudged", category: "main" },
    { name: "Kampanje", quantity: 1, line_total: "-20.00", category: "other" },
  ],
  adjustments: [{ kind: "discount", label: "Rabatt", amount: "-50.00" }],
  printed_total: "1 234,50",
};

/** The real SDK with a pretend network, so parsing and typed errors are the SDK's own. */
function clientReturning(status: number, body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
  return { fetch, client: new Anthropic({ apiKey: "test", maxRetries: 0, fetch }) };
}
const message = (text: string | null, stop_reason = "end_turn") => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-opus-5-6",
  content: text === null ? [] : [{ type: "text", text }],
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("turns the answer into öre and never invents a missing amount", async () => {
  const { client } = clientReturning(200, message(JSON.stringify(good)));
  expect(await readReceipt(image, client)).toEqual({
    currency: "NOK",
    items: [
      { name: "Pils 0,5", quantity: 3, total: 35700, category: "alcohol" },
      { name: "Pizza", quantity: 1, total: null, category: "main" },
    ],
    adjustments: [
      { kind: "discount", label: "Rabatt", amount: 5000 },
      { kind: "discount", label: "Kampanje", amount: 2000 },
    ],
    printedTotal: 123450,
  });
});

it("sends only settings this model accepts", async () => {
  const { client, fetch } = clientReturning(200, message(JSON.stringify(good)));
  await readReceipt(image, client);
  const body = JSON.parse(String(fetch.mock.calls[0]![1]!.body));
  expect(body.model).toBe("claude-opus-5-6");
  for (const key of ["temperature", "top_p", "top_k", "thinking"]) expect(body).not.toHaveProperty(key);
  expect(body.output_config.format.type).toBe("json_schema");
  expect(body.messages[0].content[0].type).toBe("image");
});

describe("when reading fails", () => {
  it.each([
    ["refusal", null, "scan_unreadable"],
    ["refusal", '{"is_rec', "scan_unreadable"],
    ["schema_enforcement_failed", null, "scan_unreadable"],
    ["max_tokens", null, "scan_too_long"],
    ["max_tokens", JSON.stringify(good), "scan_too_long"],
    ["end_turn", "not json", "scan_unreadable"],
    ["end_turn", '{"is_receipt":true}', "scan_unreadable"],
    ["end_turn", JSON.stringify({ ...good, is_receipt: false }), "scan_not_receipt"],
    ["end_turn", JSON.stringify({ ...good, items: [] }), "scan_not_receipt"],
  ])("stop reason %s with %s gives %s", async (stop, text, code) => {
    const { client } = clientReturning(200, message(text, stop));
    await expect(readReceipt(image, client)).rejects.toMatchObject({ code });
  });

  it.each([
    [400, "invalid_request_error", "scan_setup"],
    [401, "authentication_error", "scan_setup"],
    [402, "billing_error", "scan_setup"],
    [403, "permission_error", "scan_setup"],
    [404, "not_found_error", "scan_setup"],
    [429, "rate_limit_error", "scan_busy"],
    [500, "api_error", "scan_busy"],
    [529, "overloaded_error", "scan_busy"],
  ])("HTTP %i gives a friendly code", async (status, type, code) => {
    const { client } = clientReturning(status, { type: "error", error: { type, message: "x" } });
    await expect(readReceipt(image, client)).rejects.toMatchObject({ code });
  });

  it("treats a dropped connection as temporary", async () => {
    const fetch = async () => {
      throw new TypeError("network");
    };
    const client = new Anthropic({ apiKey: "test", maxRetries: 0, fetch });
    await expect(readReceipt(image, client)).rejects.toMatchObject({ code: "scan_busy" });
  });
});

it("recognises images by their bytes", () => {
  expect(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  expect(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xd, 0xa, 0x1a, 0xa]))).toBe(
    "image/png",
  );
  expect(detectImageType(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
  expect(detectImageType(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  expect(detectImageType(new Uint8Array())).toBeNull();
});
