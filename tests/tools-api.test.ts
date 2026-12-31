import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/tools/route";

describe("tools bridge API", () => {
  it("lists MCP-compatible tool descriptors", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as { tools: { name: string; inputSchema: unknown }[] };
    const names = data.tools.map((t) => t.name);
    expect(names).toContain("calculate");
    expect(names).toContain("edit_image");
    expect(data.tools.find((t) => t.name === "calculate")?.inputSchema).toBeTruthy();
  });

  it("runs a tool through POST", async () => {
    const res = await POST(
      new Request("http://localhost:3000/api/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "calculate", args: { expression: "6*7" } }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { result: string; args: string };
    expect(data.result).toBe("42");
    expect(data.args).toContain("6*7");
  });
});
