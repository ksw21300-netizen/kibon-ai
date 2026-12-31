import { getCodexStatus } from "@/lib/codex";

/** Report whether the local Codex CLI is installed and signed in with a ChatGPT account. */
export async function GET() {
  const status = await getCodexStatus();
  return Response.json({
    installed: status.installed,
    loggedIn: status.loggedIn,
    authMethod: status.authMethod ?? null,
  });
}
