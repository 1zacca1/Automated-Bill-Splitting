import { readJson, respond } from "@/lib/http";
import { joinSchema } from "@/lib/schema";
import { joinBill } from "@/lib/service";
import { getStore } from "@/lib/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { name } = await readJson(request, joinSchema);
    return joinBill(getStore(), (await params).id, name);
  });
}
