import { getClaudeStatus } from "@/lib/claude";


/** Report whether the local Claude Code CLI is installed and signed in with a subscription. */
export async function GET() {
  const status = await getClaudeStatus();
  return Response.json({
    installed: status.installed,
    loggedIn: status.loggedIn,
    plan: status.plan ?? null,
    authMethod: status.authMethod ?? null,
  });
}
