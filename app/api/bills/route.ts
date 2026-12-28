import { limitVisitor, readJson, respond } from "@/lib/http";
import { createSchema } from "@/lib/schema";
import { createBill } from "@/lib/service";
import { getStore } from "@/lib/store";

export async function POST(request: Request) {
  return respond(async () => {
    const store = getStore();
    const input = await readJson(request, createSchema);
    await limitVisitor(store, request, "create", 20);
    return createBill(store, input);
  });
}
