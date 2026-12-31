import { TOOL_DEFINITIONS, runTool, type ToolContext, type ToolDef, type ToolRunResult } from "./tools";
import { getEnabledPluginTools, reserveToolNames, runPluginTool } from "./plugins";

reserveToolNames(TOOL_DEFINITIONS.map((t) => t.function.name));

const builtinNames = new Set(TOOL_DEFINITIONS.map((t) => t.function.name));

/** Built-in tools + tools exposed by enabled local MCP plugin servers. */
export async function getAppToolDefinitions(): Promise<ToolDef[]> {
  let pluginDefs: ToolDef[] = [];
  try {
    const tools = await getEnabledPluginTools();
    pluginDefs = tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.exposedName,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }));
  } catch {
    // Plugin discovery failures must never break normal chat.
  }
  const pluginNames = new Set(pluginDefs.map((d) => d.function.name));
  const builtins = TOOL_DEFINITIONS.filter((d) => !pluginNames.has(d.function.name));
  return [...builtins, ...pluginDefs];
}

/** Execute a built-in tool or an enabled MCP plugin tool. */
export async function runAppTool(
  name: string,
  rawArgs: unknown,
  context?: string | ToolContext,
): Promise<ToolRunResult> {
  if (builtinNames.has(name)) return runTool(name, rawArgs, context);
  return runPluginTool(name, rawArgs);
}
