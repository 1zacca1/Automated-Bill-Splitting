import { bearer, respond } from "@/lib/http";
import { getBill } from "@/lib/service";
import { getStore } from "@/lib/store";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => getBill(getStore(), (await params).id, bearer(request)));
}
