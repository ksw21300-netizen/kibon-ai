import { connection } from "next/server";
import { pendingApprovalCount } from "@/lib/approvals";
import { listBackups } from "@/lib/backup";
import { memoryStatus } from "@/lib/memory";
import { getServerSettings } from "@/lib/server-settings";
import { listToolLogs } from "@/lib/tool-logs";
import { usageSummary } from "@/lib/usage";
import { pushSubscriptionCount } from "@/lib/webpush";

export async function GET() {
  await connection();
  const settings = getServerSettings();
  return Response.json({
    ok: true,
    time: new Date().toISOString(),
    safetyMode: settings.safetyMode,
    pendingApprovals: pendingApprovalCount(),
    routing: settings.routing,
    notifications: {
      telegramConfigured: Boolean(settings.telegram.token && settings.telegram.chatId),
      telegramEnabled: settings.telegram.enabled,
      slackConfigured: Boolean(settings.slack.webhookUrl),
      pushSubscriptions: pushSubscriptionCount(),
    },
    bots: {
      telegramBot: settings.telegram.botEnabled && Boolean(settings.telegram.token),
      slackBot: settings.slack.botEnabled && Boolean(settings.slack.botToken && settings.slack.appToken),
      defaultModel: settings.bots.defaultModel,
    },
    backups: { enabled: settings.backups.enabled, keep: settings.backups.keep, count: listBackups().length },
    memory: memoryStatus(),
    usageToday: usageSummary(1).totals,
    recentToolLogs: listToolLogs({ limit: 5 }).length,
  });
}
