import { BillRoom } from "@/components/BillRoom";
import { ClientOnly } from "@/components/ui";

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ClientOnly>
      <BillRoom id={id} />
    </ClientOnly>
  );
}
