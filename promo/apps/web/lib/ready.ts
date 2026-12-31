import { getDb } from "./db";
import { getSetting } from "./store";
import { seedIfNeeded } from "./seed";

declare global {
  // eslint-disable-next-line no-var
  var __novisReadyPromise: Promise<void> | undefined;
}

export async function ensureReady(): Promise<void> {
  getDb();
  if (getSetting("seeded_v1")) return;
  if (!globalThis.__novisReadyPromise) {
    globalThis.__novisReadyPromise = seedIfNeeded().catch((err) => {
      globalThis.__novisReadyPromise = undefined;
      throw err;
    });
  }
  await globalThis.__novisReadyPromise;
}
