type GlobalOrigin = {
  __kibonAppOrigin?: string;
};
const globalOrigin = globalThis as unknown as GlobalOrigin;

/** Remember the local origin used by incoming API requests so background loops can call /api/chat. */
export function rememberAppOrigin(request: Request): string {
  try {
    const origin = new URL(request.url).origin;
    if (/^https?:\/\//.test(origin)) globalOrigin.__kibonAppOrigin = origin;
    return origin;
  } catch {
    return getAppOrigin();
  }
}

export function getAppOrigin(): string {
  const env = process.env.KIBON_APP_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const remembered = globalOrigin.__kibonAppOrigin;
  if (remembered) return remembered;
  const port = process.env.PORT || "3000";
  return `http://127.0.0.1:${port}`;
}
