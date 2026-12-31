import { getCurrentClient } from "@/lib/context";
import { aiStatus } from "@/lib/ai";
import { schedulerInfo } from "@/lib/scheduler";
import Sidebar from "./Sidebar";

export default async function AppShell({ children }: { children: React.ReactNode }) {
  const { client, clients } = await getCurrentClient();
  const ai = aiStatus();
  const sched = schedulerInfo();

  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        currentClientId={client.id}
        aiLabel={ai.label}
        aiConfigured={ai.configured}
        autoEnabled={sched.enabled}
      />
      <main className="md:pl-[256px]">
        <div className="mx-auto w-full max-w-[1340px] px-4 py-6 md:px-8 md:py-8">{children}</div>
      </main>
    </div>
  );
}
