import { getHermesStatus } from "@/lib/hermes";

/** Report whether the local Hermes Agent CLI and active profile are ready. */
export async function GET(request: Request) {
  // Reading the request keeps this route dynamic under cacheComponents.
  void new URL(request.url);
  const status = await getHermesStatus();
  return Response.json({
    installed: status.installed,
    loggedIn: status.loggedIn,
    model: status.model,
    provider: status.provider,
    profile: status.profile,
    gatewayRunning: status.gatewayRunning,
  });
}
