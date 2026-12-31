import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildSkillsPrompt,
  listSkills,
  loadSkills,
  parseSkillFile,
} from "@/lib/skills";

let tmpDir = "";
let prevExtra: string | undefined;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-skills-"));
  const root1 = path.join(tmpDir, "root1");
  const root2 = path.join(tmpDir, "root2");
  for (const root of [root1, root2]) fs.mkdirSync(root, { recursive: true });

  const alphaDir = path.join(root1, "alpha");
  fs.mkdirSync(alphaDir, { recursive: true });
  fs.writeFileSync(
    path.join(alphaDir, "SKILL.md"),
    [
      "---",
      "name: Kibon Test Alpha",
      'description: "첫 번째 테스트 스킬"',
      "---",
      "",
      "# Alpha",
      "",
      "항상 간결하게 답하세요.",
    ].join("\n"),
  );

  const betaDir = path.join(root2, "beta");
  fs.mkdirSync(betaDir, { recursive: true });
  fs.writeFileSync(
    path.join(betaDir, "SKILL.md"),
    [
      "---",
      "name: Kibon Test Beta",
      "description: >-",
      "  여러 줄 설명을",
      "  하나로 합칩니다.",
      "---",
      "베타 지침입니다.",
    ].join("\n"),
  );

  const dupDir = path.join(root2, "alpha-dup");
  fs.mkdirSync(dupDir, { recursive: true });
  fs.writeFileSync(
    path.join(dupDir, "SKILL.md"),
    "---\nname: Kibon Test Alpha\ndescription: 중복\n---\n중복 본문",
  );

  // nested project-like layout
  const nestedDir = path.join(root1, "group", "nested-skill");
  fs.mkdirSync(nestedDir, { recursive: true });
  fs.writeFileSync(
    path.join(nestedDir, "SKILL.md"),
    "---\nname: Kibon Test Nested\ndescription: 중첩 스킬\n---\n중첩 지침",
  );

  prevExtra = process.env.KIBON_SKILLS_DIRS;
  process.env.KIBON_SKILLS_DIRS = [root1, root2].join(path.delimiter);
});

afterAll(() => {
  if (prevExtra === undefined) delete process.env.KIBON_SKILLS_DIRS;
  else process.env.KIBON_SKILLS_DIRS = prevExtra;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("skills", () => {
  it("parses frontmatter and falls back to first paragraph description", () => {
    const parsed = parseSkillFile(
      "---\nname: \"Hello Skill\"\ndescription: >-\n  line one\n  line two\n---\nBody\n\nMore",
      "folder",
    );
    expect(parsed.name).toBe("Hello Skill");
    expect(parsed.description).toBe("line one line two");
    expect(parsed.content).toContain("Body");

    const noFront = parseSkillFile("# Title\n\nFallback description here.", "Folder Name");
    expect(noFront.name).toBe("Folder Name");
    expect(noFront.description).toBe("Fallback description here.");
  });

  it("discovers local SKILL.md files and dedupes by name (first root wins)", () => {
    const list = listSkills();
    const alpha = list.filter((s) => s.name === "Kibon Test Alpha");
    expect(alpha).toHaveLength(1);
    expect(alpha[0].source).toBe("custom");
    expect(alpha[0].sourceLabel).toBe(path.join(tmpDir, "root1"));
    expect(list.some((s) => s.name === "Kibon Test Nested")).toBe(true);
    const beta = list.find((s) => s.name === "Kibon Test Beta");
    expect(beta?.description).toBe("여러 줄 설명을 하나로 합칩니다.");
  });

  it("loads selected skills and builds a bounded system prompt", () => {
    const list = listSkills();
    const alpha = list.find((s) => s.name === "Kibon Test Alpha")!;
    const beta = list.find((s) => s.name === "Kibon Test Beta")!;
    const loaded = loadSkills([alpha.id, beta.id, "missing-id"]);
    expect(loaded.map((s) => s.name)).toEqual(["Kibon Test Alpha", "Kibon Test Beta"]);
    const prompt = buildSkillsPrompt(loaded);
    expect(prompt).toContain("Kibon Test Alpha");
    expect(prompt).toContain("항상 간결하게 답하세요.");
    expect(prompt).toContain("스킬 폴더:");
    expect(prompt).toContain("베타 지침입니다.");
    expect(buildSkillsPrompt([])).toBe("");
  });
});
