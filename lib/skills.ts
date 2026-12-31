import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type SkillInfo = {
  id: string;
  name: string;
  description: string;
  /** Short machine source: project | agents | claude | codex | hermes | cloudroom | custom */
  source: string;
  /** Human readable folder label */
  sourceLabel: string;
  dir: string;
};

export type SkillDetail = SkillInfo & {
  content: string;
};

type SkillRoot = {
  dir: string;
  source: string;
  sourceLabel: string;
  maxDepth: number;
};

const MAX_SKILL_FILE_BYTES = 512 * 1024;
const MAX_SKILL_CONTENT_CHARS = 12_000;
const MAX_TOTAL_PROMPT_CHARS = 36_000;

function hermesSkillRoots(home: string): SkillRoot[] {
  const base = process.env.HERMES_HOME?.trim()
    ? path.resolve(process.env.HERMES_HOME.trim())
    : path.join(home, ".hermes");
  let profile = process.env.HERMES_PROFILE?.trim() || "";
  if (!profile) {
    try {
      const raw = fs.readFileSync(path.join(base, "active_profile"), "utf8").trim();
      profile = raw.split(/\r?\n/)[0]?.trim() || "";
    } catch {
      // No active profile file; still scan the shared Hermes skills folder.
    }
  }
  const roots: SkillRoot[] = [];
  if (profile) {
    roots.push({
      dir: path.join(base, "profiles", profile, "skills"),
      source: "hermes",
      sourceLabel: `Hermes (${profile}) 스킬`,
      maxDepth: 4,
    });
  }
  roots.push({
    dir: path.join(base, "skills"),
    source: "hermes",
    sourceLabel: "~/.hermes/skills",
    maxDepth: 4,
  });
  return roots;
}

function skillRoots(): SkillRoot[] {
  const home = os.homedir();
  const project = process.cwd();
  const roots: SkillRoot[] = [
    { dir: path.join(project, "skills"), source: "project", sourceLabel: "프로젝트 skills/", maxDepth: 4 },
    {
      dir: path.join(project, ".agents", "skills"),
      source: "project",
      sourceLabel: "프로젝트 .agents/skills",
      maxDepth: 3,
    },
  ];

  const extra = process.env.KIBON_SKILLS_DIRS;
  if (extra) {
    for (const raw of extra.split(path.delimiter)) {
      const dir = raw.trim();
      if (!dir) continue;
      roots.push({
        dir: dir.startsWith("~") ? path.join(home, dir.slice(1)) : path.resolve(dir),
        source: "custom",
        sourceLabel: dir,
        maxDepth: 5,
      });
    }
  }

  roots.push(
    { dir: path.join(home, ".agents", "skills"), source: "agents", sourceLabel: "~/.agents/skills", maxDepth: 3 },
    { dir: path.join(home, ".claude", "skills"), source: "claude", sourceLabel: "~/.claude/skills", maxDepth: 3 },
    { dir: path.join(home, ".codex", "skills"), source: "codex", sourceLabel: "~/.codex/skills", maxDepth: 3 },
    ...hermesSkillRoots(home),
    {
      dir: path.join(home, ".gui-cloudroom", "runtime", "global-skills"),
      source: "cloudroom",
      sourceLabel: "Cloudroom 전역 스킬",
      maxDepth: 5,
    },
    { dir: path.join(home, ".cloudroom", "skills"), source: "cloudroom", sourceLabel: "~/.cloudroom/skills", maxDepth: 4 },
  );
  return roots;
}

function stripQuotes(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
    if (v.startsWith('"')) {
      try {
        return JSON.parse(v) as string;
      } catch {
        // fall through
      }
    }
    return v.slice(1, -1);
  }
  return v;
}

/** Parse the small subset of YAML frontmatter used by SKILL.md files. */
export function parseSkillFile(raw: string, fallbackName: string): {
  name: string;
  description: string;
  content: string;
} {
  const text = raw.replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/);
  let metaName = "";
  let metaDescription = "";
  let body = text.trim();

  if (lines.length > 1 && lines[0].trim() === "---") {
    let end = -1;
    for (let i = 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (t === "---" || t === "...") {
        end = i;
        break;
      }
    }
    if (end > 0) {
      let currentKey: "name" | "description" | null = null;
      let blockLines: string[] = [];
      let blockFolded = true;

      const flushBlock = () => {
        if (!currentKey) return;
        const joined = blockFolded ? blockLines.map((l) => l.trim()).filter(Boolean).join(" ") : blockLines.join("\n").trim();
        if (currentKey === "name" && joined) metaName = joined;
        if (currentKey === "description" && joined) metaDescription = joined;
        currentKey = null;
        blockLines = [];
      };

      for (let i = 1; i < end; i++) {
        const line = lines[i];
        const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
        if (m) {
          flushBlock();
          const key = m[1].toLowerCase();
          const value = m[2].trim();
          if (key === "name" || key === "description") {
            if (/^[>|][+-]?$/.test(value)) {
              currentKey = key;
              blockFolded = value.startsWith(">");
              blockLines = [];
            } else if (value === "") {
              currentKey = key;
              blockFolded = true;
              blockLines = [];
            } else if (key === "name") {
              metaName = stripQuotes(value);
            } else {
              metaDescription = stripQuotes(value);
            }
          }
        } else if (currentKey && /^\s+/.test(line)) {
          blockLines.push(line.replace(/^\s{1,4}/, ""));
        } else if (currentKey && line.trim() === "") {
          // blank line inside block
        } else if (currentKey) {
          flushBlock();
        }
      }
      flushBlock();
      body = lines.slice(end + 1).join("\n").trim();
    }
  }

  const name = (metaName || fallbackName).replace(/\s+/g, " ").trim().slice(0, 80);
  let description = metaDescription.replace(/\s+/g, " ").trim();
  if (!description) {
    const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    for (const paragraph of paragraphs) {
      const cleaned = paragraph
        .split(/\r?\n/)
        .filter((line) => !/^#{1,6}(?:\s+|$)/.test(line.trim()))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned) {
        description = cleaned;
        break;
      }
    }
  }
  if (description.length > 280) description = `${description.slice(0, 277)}...`;
  return { name: name || "skill", description, content: body || text.trim() };
}

function walkSkillDir(
  dir: string,
  depth: number,
  maxDepth: number,
  seenRealPaths: Set<string>,
  out: { file: string; dir: string }[],
): void {
  let real: string;
  try {
    real = fs.realpathSync(dir);
  } catch {
    return;
  }
  if (seenRealPaths.has(real)) return;
  seenRealPaths.add(real);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  const skillFile = entries.find((e) => e.isFile() && e.name.toLowerCase() === "skill.md");
  if (skillFile) {
    out.push({ file: path.join(dir, skillFile.name), dir });
    return; // A skill folder may contain references/scripts; don't treat nested files as more skills.
  }
  if (depth >= maxDepth) return;

  const skip = new Set(["node_modules", ".git", ".next", "dist", "build", "__pycache__", ".venv"]);
  const dirs = entries
    .filter((e) => e.isDirectory() && !skip.has(e.name) && !e.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of dirs) {
    walkSkillDir(path.join(dir, entry.name), depth + 1, maxDepth, seenRealPaths, out);
  }
}

function scanAllSkills(): SkillDetail[] {
  const found: SkillDetail[] = [];
  const seenNames = new Set<string>();

  for (const root of skillRoots()) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(root.dir);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;

    const files: { file: string; dir: string }[] = [];
    walkSkillDir(root.dir, 0, root.maxDepth, new Set<string>(), files);
    for (const item of files) {
      try {
        const fileStat = fs.statSync(item.file);
        if (!fileStat.isFile() || fileStat.size > MAX_SKILL_FILE_BYTES) continue;
        const raw = fs.readFileSync(item.file, "utf8");
        const parsed = parseSkillFile(raw, path.basename(item.dir));
        const dedupeKey = parsed.name.toLowerCase();
        if (seenNames.has(dedupeKey)) continue;
        seenNames.add(dedupeKey);
        const abs = path.resolve(item.file);
        const id = crypto.createHash("sha1").update(abs).digest("hex").slice(0, 16);
        found.push({
          id,
          name: parsed.name,
          description: parsed.description,
          source: root.source,
          sourceLabel: root.sourceLabel,
          dir: item.dir,
          content: parsed.content,
        });
      } catch {
        // Ignore unreadable skill files.
      }
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

export function listSkills(): SkillInfo[] {
  return scanAllSkills().map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    source: s.source,
    sourceLabel: s.sourceLabel,
    dir: s.dir,
  }));
}

export function loadSkills(ids: string[]): SkillDetail[] {
  const wanted = new Set(ids.filter((id) => typeof id === "string" && id.trim()));
  if (wanted.size === 0) return [];
  const all = scanAllSkills();
  const byId = new Map(all.map((s) => [s.id, s]));
  const selected: SkillDetail[] = [];
  for (const id of ids) {
    const skill = byId.get(id);
    if (skill) selected.push(skill);
  }
  return selected;
}

/** Compose selected skill instructions for the system prompt (bounded to keep local models fast). */
export function buildSkillsPrompt(skills: SkillDetail[]): string {
  if (!skills.length) return "";
  const blocks: string[] = [];
  let total = 0;
  for (const skill of skills) {
    const body = skill.content.trim().slice(0, MAX_SKILL_CONTENT_CHARS);
    const block =
      `### 스킬: ${skill.name}\n` +
      (skill.description ? `설명: ${skill.description}\n` : "") +
      `스킬 폴더: ${skill.dir}\n` +
      `${body}`;
    if (total + block.length > MAX_TOTAL_PROMPT_CHARS) {
      const remaining = MAX_TOTAL_PROMPT_CHARS - total;
      if (remaining < 400) break;
      blocks.push(block.slice(0, remaining));
      break;
    }
    blocks.push(block);
    total += block.length;
  }
  return (
    "사용자가 활성화한 스킬입니다. 아래 스킬 지침을 이번 대화에서 적극 따라 답하세요. " +
    "스킬이 파일이나 스크립트를 언급하면 스킬 폴더 경로를 기준으로 참고하세요.\n\n" +
    blocks.join("\n\n")
  );
}
