export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startLoopScheduler } = await import("./lib/loop-scheduler");
    startLoopScheduler();
    const { startBackgroundServices } = await import("./lib/bg-services");
    startBackgroundServices();
  }
}
