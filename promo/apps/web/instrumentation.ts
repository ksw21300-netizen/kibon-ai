export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const { ensureReady } = await import("./lib/ready");
      await ensureReady();
      const { startScheduler } = await import("./lib/scheduler");
      startScheduler();
    } catch (e) {
      console.error("[novis-promo] startup failed", e);
    }
  }
}
