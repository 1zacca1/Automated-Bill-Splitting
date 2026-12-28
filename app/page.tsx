import { ClientOnly } from "@/components/ui";
import { CreateFlow } from "@/components/CreateFlow";
import { storageReady } from "@/lib/store";
import { t } from "@/lib/strings";

// Read the settings on every visit, not once at build time.
export const dynamic = "force-dynamic";

export default function Home() {
  if (!storageReady()) {
    return (
      <div className="notice" role="alert">
        <h1>{t.setup.title}</h1>
        <p>{t.setup.body}</p>
      </div>
    );
  }
  return (
    <ClientOnly>
      <CreateFlow scanEnabled={Boolean(process.env.ANTHROPIC_API_KEY)} />
    </ClientOnly>
  );
}
