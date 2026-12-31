import { ensureReady } from "./ready";
import {
  addActivity,
  getAsset,
  getSetting,
  listCampaigns,
  listClients,
  listContents,
  listPlans,
  setSetting,
} from "./store";
import { createNextPlan, nextDuePlan } from "./planner";
import { generateContent } from "./pipeline";
import { publishContent } from "./publisher";
import { channelName } from "./channels";
import { kstDate, kstRange, nowIso } from "./utils";

declare global {
  // eslint-disable-next-line no-var
  var __novisSchedulerStarted: boolean | undefined;
  // eslint-disable-next-line no-var
  var __novisTickRunning: boolean | undefined;
}

export const AUTO_INTERVAL_SEC = 45;

export function startScheduler(): void {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (globalThis.__novisSchedulerStarted) return;
  globalThis.__novisSchedulerStarted = true;
  setTimeout(() => {
    runAutoTick().catch((e) => console.error("[scheduler] tick failed", e));
  }, 9000);
  setInterval(() => {
    runAutoTick().catch((e) => console.error("[scheduler] tick failed", e));
  }, AUTO_INTERVAL_SEC * 1000);
}

export interface TickResult {
  ok: boolean;
  generated: number;
  published: number;
  skipped?: string;
  details: string[];
}

export async function runAutoTick(opts: { force?: boolean } = {}): Promise<TickResult> {
  await ensureReady();
  const enabled = getSetting("auto_enabled", "false") === "true";
  if (!enabled && !opts.force) {
    setSetting("scheduler_last_tick", nowIso());
    setSetting("scheduler_last_result", "자동 운영 꺼짐");
    return { ok: true, generated: 0, published: 0, skipped: "자동 운영이 꺼져 있습니다.", details: [] };
  }
  if (globalThis.__novisTickRunning) {
    return { ok: true, generated: 0, published: 0, skipped: "이전 작업 실행 중", details: [] };
  }
  globalThis.__novisTickRunning = true;
  const details: string[] = [];
  let generated = 0;
  let published = 0;
  try {
    const today = kstDate();
    const { start, end } = kstRange(today);
    const autoMode = getSetting("auto_mode", "preview") === "real" ? "auto" : "preview";
    const useAi = getSetting("auto_use_ai", "true") !== "false";

    for (const client of listClients()) {
      const campaigns = listCampaigns(client.id).filter((c) => c.status === "active");
      for (const campaign of campaigns) {
        const asset = getAsset(campaign.assetId);
        if (!asset) continue;
        const todayContents = listContents({ campaignId: campaign.id }).filter(
          (c) => c.createdAt >= start && c.createdAt < end,
        );

        // 승인 완료된 콘텐츠는 목표 달성 여부와 무관하게 먼저 자동 발행한다.
        const approvedPending = listContents({ campaignId: campaign.id, status: "approved" });
        for (const pending of approvedPending) {
          const outcome = await publishContent(pending.id, { mode: autoMode });
          if (outcome.ok) published++;
          const msg = `${channelName(pending.channel)} ${outcome.ok ? "자동 발행" : "발행 실패"} — ${pending.title.slice(0, 30)}`;
          details.push(msg);
          addActivity(client.id, "auto", msg, { contentId: pending.id });
        }

        const target = opts.force ? todayContents.length + 1 : Math.max(1, campaign.dailyTarget);
        const need = opts.force ? 1 : Math.max(0, target - todayContents.length);
        if (need <= 0) continue;
        const maxPerTick = Math.min(need, opts.force ? 1 : 2);

        for (let i = 0; i < maxPerTick; i++) {
          let plan = nextDuePlan(campaign.id, today);
          if (!plan) {
            const seq = listPlans(campaign.id).length;
            plan = createNextPlan(campaign, asset, today, seq);
          }
          const content = await generateContent({ planId: plan.id, autoApprove: true, useAi });
          generated++;
          if (content.status === "approved") {
            const outcome = await publishContent(content.id, { mode: autoMode });
            if (outcome.ok) published++;
            const msg = `${channelName(content.channel)} ${outcome.ok ? "자동 발행" : "발행 실패"} — ${content.title.slice(0, 30)}`;
            details.push(msg);
            addActivity(client.id, "auto", msg, { contentId: content.id });
          } else {
            const msg = `${channelName(content.channel)} 검수 보완 필요(승인 대기) — ${content.title.slice(0, 30)}`;
            details.push(msg);
            addActivity(client.id, "auto", msg, { contentId: content.id });
          }
        }
      }
    }

    setSetting("scheduler_last_tick", nowIso());
    setSetting("scheduler_last_result", details.length ? details[details.length - 1] : "새 작업 없음");
    return { ok: true, generated, published, details };
  } finally {
    globalThis.__novisTickRunning = false;
  }
}

export function schedulerInfo() {
  return {
    enabled: getSetting("auto_enabled", "false") === "true",
    running: Boolean(globalThis.__novisTickRunning),
    intervalSec: AUTO_INTERVAL_SEC,
    lastTick: getSetting("scheduler_last_tick", ""),
    lastResult: getSetting("scheduler_last_result", ""),
    mode: getSetting("auto_mode", "preview"),
  };
}
