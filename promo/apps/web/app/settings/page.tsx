import { getCurrentClient } from "@/lib/context";
import { AI_PRESETS, aiStatus, getAiConfig } from "@/lib/ai";
import { getAllSettings, listAccounts } from "@/lib/store";
import { getClaudeCliStatus } from "@/lib/claude-cli";
import type { ChannelAccount, ChannelId } from "@/lib/types";
import { PageHeader } from "@/components/ui";
import SettingsPanel from "@/components/SettingsPanel";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { client } = await getCurrentClient();
  const s = getAllSettings();
  const cfg = getAiConfig();
  const status = aiStatus();
  const accountRows = listAccounts(client.id);
  const accounts: Record<string, ChannelAccount> = {};
  for (const a of accountRows) accounts[a.channel as ChannelId] = a;

  const cliStatus = await getClaudeCliStatus();
  const rawKey = s.ai_api_key || "";
  const keyHint = cfg ? (cfg.source === "env" ? "환경변수" : rawKey ? `····${rawKey.slice(-4)}` : "") : "";

  return (
    <div>
      <PageHeader
        eyebrow="SETTINGS"
        title="설정"
        desc="AI 모델, 채널 계정, 자동 운영 방식을 설정합니다. 모든 설정은 이 컴퓨터의 로컬 DB(data/)에만 저장됩니다."
      />
      <SettingsPanel
        presets={AI_PRESETS}
        ai={{
          provider: cfg?.provider ?? "",
          baseUrl: cfg?.baseUrl ?? "",
          model: cfg?.model ?? "",
          hasKey: !!cfg,
          keyHint,
          label: status.label,
        }}
        accounts={accounts}
        settings={{
          auto_mode: s.auto_mode || "preview",
          public_base_url: s.public_base_url || "",
          auto_use_ai: s.auto_use_ai ?? "true",
        }}
        claudeCli={{
          installed: cliStatus.installed,
          loggedIn: cliStatus.loggedIn,
          plan: cliStatus.plan,
          version: cliStatus.version,
        }}
      />
    </div>
  );
}
