import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getAppOrigin } from "./app-origin";
import { LoopBusyError, LoopNotFoundError, claimDueLoops, executeLoop } from "./loops";
import { ensureDailyBackup } from "./backup";

type SchedulerState = {
  started: boolean;
  interval: ReturnType<typeof setInterval> | null;
  initial: ReturnType<typeof setTimeout> | null;
  ticking: boolean;
};

type GlobalScheduler = {
  __kibonLoopScheduler?: SchedulerState;
};
const globalScheduler = globalThis as unknown as GlobalScheduler;
const state: SchedulerState = (globalScheduler.__kibonLoopScheduler ??= {
  started: false,
  interval: null,
  initial: null,
  ticking: false,
});

const TICK_MS = 15_000;

/** One scheduler pass: advance due loops and start their runs. Safe to call manually (also used in tests). */
export async function tickLoopScheduler(): Promise<void> {
  if (state.ticking) return;
  state.ticking = true;
  try {
    const now = new Date();
    const claimed = claimDueLoops(now);
    const origin = getAppOrigin();
    for (const loop of claimed) {
      void executeLoop(loop.id, { origin, manual: false }).catch((error) => {
        if (error instanceof LoopBusyError || error instanceof LoopNotFoundError) return;
        console.error(`[loops] ${loop.name}:`, error instanceof Error ? error.message : String(error));
      });
    }
    void ensureDailyBackup().catch(() => undefined);
  } catch (error) {
    console.error("[loops] scheduler tick failed:", error instanceof Error ? error.message : String(error));
  } finally {
    state.ticking = false;
  }
}

/** Start the in-process loop scheduler once per Next.js server process. */
export function startLoopScheduler(): void {
  if (state.started) return;
  if (process.env.KIBON_DISABLE_LOOP_SCHEDULER === "1") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  state.started = true;

  try {
    const now = new Date();
    const message = "서버가 재시작되어 루프 실행이 중단되었습니다.";
    db.update(schema.loopRuns)
      .set({ status: "error", error: message, finishedAt: now })
      .where(eq(schema.loopRuns.status, "running"))
      .run();
    db.update(schema.loops)
      .set({ lastStatus: "error", lastError: message })
      .where(eq(schema.loops.lastStatus, "running"))
      .run();
  } catch (error) {
    console.error("[loops] stale run cleanup failed:", error instanceof Error ? error.message : String(error));
  }

  state.interval = setInterval(() => {
    void tickLoopScheduler();
  }, TICK_MS);
  state.interval.unref?.();
  state.initial = setTimeout(() => {
    void tickLoopScheduler();
  }, 3000);
  state.initial.unref?.();
}

export function stopLoopScheduler(): void {
  if (state.interval) clearInterval(state.interval);
  if (state.initial) clearTimeout(state.initial);
  state.interval = null;
  state.initial = null;
  state.started = false;
}
