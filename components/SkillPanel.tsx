"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSkills } from "@/lib/skill-store";
import { CheckIcon, RefreshIcon, SearchIcon } from "./icons";

type SkillItem = {
  id: string;
  name: string;
  description: string;
  source: string;
  sourceLabel: string;
  dir: string;
};

export default function SkillPanel() {
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const selected = useSkills((s) => s.selected);
  const toggle = useSkills((s) => s.toggle);
  const clear = useSkills((s) => s.clear);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/skills", { cache: "no-store" });
      const data = (await res.json()) as { skills?: SkillItem[]; error?: string };
      if (!res.ok) throw new Error(data.error || "스킬 목록을 불러오지 못했습니다.");
      setSkills(data.skills ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "스킬 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const activeIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((s) =>
      `${s.name} ${s.description} ${s.sourceLabel}`.toLowerCase().includes(q),
    );
  }, [skills, query]);

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold">스킬</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
            로컬 <code>SKILL.md</code>를 켜면 다음 메시지부터 모든 모델이 지침을 따릅니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          title="스킬 새로고침"
          aria-label="스킬 새로고침"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line/80 bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40"
        >
          <RefreshIcon className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="relative mb-2">
        <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="스킬 검색…"
          aria-label="스킬 검색"
          className="h-8 w-full rounded-xl border border-line/80 bg-canvas/60 pl-8 pr-2.5 text-xs outline-none transition-colors placeholder:text-muted/70 focus:border-accent/40"
        />
      </div>

      {selected.length > 0 ? (
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-muted">선택됨 {selected.length}개</span>
          <button
            type="button"
            onClick={clear}
            className="rounded-md px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            모두 해제
          </button>
        </div>
      ) : null}

      {error ? <p className="mb-2 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">{error}</p> : null}

      {loading && skills.length === 0 ? (
        <p className="px-1 py-4 text-center text-[11px] text-muted">스킬을 찾는 중…</p>
      ) : filtered.length === 0 ? (
        <p className="px-1 py-4 text-[11px] leading-relaxed text-muted">
          {skills.length === 0
            ? "스킬을 찾지 못했습니다. ~/.agents/skills/이름/SKILL.md 또는 프로젝트 skills/ 폴더에 넣어 보세요."
            : "검색 결과가 없습니다."}
        </p>
      ) : (
        <ul className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
          {filtered.map((skill) => {
            const active = activeIds.has(skill.id);
            return (
              <li key={skill.id}>
                <button
                  type="button"
                  onClick={() => toggle({ id: skill.id, name: skill.name })}
                  aria-pressed={active}
                  title={skill.dir}
                  className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? "border-accent/40 bg-accent/[0.06]"
                      : "border-line/70 bg-canvas/50 hover:border-line hover:bg-surface-2"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                      active ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface"
                    }`}
                  >
                    {active ? <CheckIcon className="h-3 w-3" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{skill.name}</span>
                      <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[9.5px] text-muted">
                        {skill.sourceLabel}
                      </span>
                    </span>
                    {skill.description ? (
                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-relaxed text-muted">
                        {skill.description}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2.5 px-1 text-[10.5px] leading-relaxed text-muted">
        프로젝트 <code>skills/</code>, ~/.agents/skills, ~/.claude/skills, ~/.codex/skills, Cloudroom 전역 스킬을
        자동으로 찾습니다.
      </p>
    </div>
  );
}
