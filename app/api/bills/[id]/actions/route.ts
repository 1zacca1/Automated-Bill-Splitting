import { bearer, readJson, respond } from "@/lib/http";
import { actionSchema } from "@/lib/schema";
import { actOnBill } from "@/lib/service";
import { getStore } from "@/lib/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const action = await readJson(request, actionSchema);
    return actOnBill(getStore(), (await params).id, bearer(request), action);
  });
}
