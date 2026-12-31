import { rememberAppOrigin } from "@/lib/app-origin";
import { listSkills } from "@/lib/skills";

/** List locally installed SKILL.md skills (project + user folders). */
export async function GET(request: Request) {
  rememberAppOrigin(request);
  const url = new URL(request.url);
  const skills = listSkills().filter((skill) => {
    const q = url.searchParams.get("q")?.trim().toLowerCase();
    if (!q) return true;
    return `${skill.name} ${skill.description} ${skill.sourceLabel}`.toLowerCase().includes(q);
  });
  return Response.json({ skills });
}
