import { desc, gte } from "drizzle-orm";
import { db, schema } from "./db";
import { providerOfModel } from "./types";

export type UsageEventInput = {
  sessionId?: string | null;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  ms?: number;
  source?: string;
  error?: string | null;
};

/** Persist one model attempt (success or failure). Never throws. */
export function logUsageEvent(input: UsageEventInput): void {
  try {
    db.insert(schema.usageEvents)
      .values({
        sessionId: input.sessionId ?? null,
        model: input.model || "unknown",
        provider: providerOfModel(input.model),
        promptTokens: Math.max(0, Math.round(input.promptTokens ?? 0)),
        completionTokens: Math.max(0, Math.round(input.completionTokens ?? 0)),
        ms: Math.max(0, Math.round(input.ms ?? 0)),
        source: input.source || "chat",
        error: input.error ? String(input.error).slice(0, 500) : null,
        createdAt: new Date(),
      })
      .run();
  } catch (error) {
    console.warn("[usage] failed to log:", error instanceof Error ? error.message : error);
  }
}

export type UsageSummary = {
  days: number;
  totals: {
    requests: number;
    errors: number;
    promptTokens: number;
    completionTokens: number;
    avgMs: number;
  };
  byModel: {
    model: string;
    provider: string | null;
    requests: number;
    errors: number;
    promptTokens: number;
    completionTokens: number;
    avgMs: number;
  }[];
  daily: { date: string; requests: number; errors: number; promptTokens: number; completionTokens: number }[];
  recent: {
    id: number;
    sessionId: string | null;
    model: string;
    provider: string | null;
    promptTokens: number;
    completionTokens: number;
    ms: number;
    source: string;
    error: string | null;
    createdAt: string;
  }[];
};

export function usageSummary(daysInput = 14): UsageSummary {
  const days = Math.min(90, Math.max(1, Math.round(daysInput)));
  const kstOffset = 9 * 60 * 60 * 1000;
  const dayKeys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const t = new Date(Date.now() + kstOffset - i * 86_400_000);
    dayKeys.push(t.toISOString().slice(0, 10));
  }
  const firstKey = dayKeys[0];
  const cutoff = new Date(new Date(`${firstKey}T00:00:00.000Z`).getTime() - kstOffset);
  const rows = db
    .select()
    .from(schema.usageEvents)
    .where(gte(schema.usageEvents.createdAt, cutoff))
    .orderBy(desc(schema.usageEvents.createdAt))
    .all();

  const totals = { requests: 0, errors: 0, promptTokens: 0, completionTokens: 0, avgMs: 0 };
  let totalMs = 0;
  const modelMap = new Map<string, UsageSummary["byModel"][number] & { totalMs: number }>();
  const dailyMap = new Map<string, UsageSummary["daily"][number]>();
  for (const key of dayKeys) dailyMap.set(key, { date: key, requests: 0, errors: 0, promptTokens: 0, completionTokens: 0 });

  for (const row of rows) {
    const failed = Boolean(row.error);
    totals.requests += 1;
    if (failed) totals.errors += 1;
    totals.promptTokens += row.promptTokens;
    totals.completionTokens += row.completionTokens;
    totalMs += row.ms;

    const modelEntry = modelMap.get(row.model) ?? {
      model: row.model,
      provider: row.provider,
      requests: 0,
      errors: 0,
      promptTokens: 0,
      completionTokens: 0,
      avgMs: 0,
      totalMs: 0,
    };
    modelEntry.requests += 1;
    if (failed) modelEntry.errors += 1;
    modelEntry.promptTokens += row.promptTokens;
    modelEntry.completionTokens += row.completionTokens;
    modelEntry.totalMs += row.ms;
    modelMap.set(row.model, modelEntry);

    const key = new Date(row.createdAt.getTime() + kstOffset).toISOString().slice(0, 10);
    const day = dailyMap.get(key);
    if (day) {
      day.requests += 1;
      if (failed) day.errors += 1;
      day.promptTokens += row.promptTokens;
      day.completionTokens += row.completionTokens;
    }
  }
  totals.avgMs = totals.requests ? Math.round(totalMs / totals.requests) : 0;

  const byModel = [...modelMap.values()]
    .map(({ totalMs: ms, ...rest }) => ({
      ...rest,
      avgMs: rest.requests ? Math.round(ms / rest.requests) : 0,
    }))
    .sort((a, b) => b.requests - a.requests);

  return {
    days,
    totals,
    byModel,
    daily: dayKeys.map((key) => dailyMap.get(key)!),
    recent: rows.slice(0, 30).map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      model: r.model,
      provider: r.provider,
      promptTokens: r.promptTokens,
      completionTokens: r.completionTokens,
      ms: r.ms,
      source: r.source,
      error: r.error,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
