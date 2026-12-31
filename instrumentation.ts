export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startLoopScheduler } = await import("./lib/loop-scheduler");
    startLoopScheduler();
  }
}
