import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { AUTO_MODEL_ID, HERMES_MODEL_ID } from "./types";

export type RoutingSettings = {
  /** Auto routing for the `auto` model: simple -> local, complex -> preferred. */
  enabled: boolean;
  preferredModel: string;
  localModel: string;
  /** Models tried in order when the selected model fails before producing output. */
  fallbackModels: string[];
};

export type TelegramSettings = {
  token: string;
  chatId: string;
  /** Send completion notifications to Telegram. */
  enabled: boolean;
  /** Receive messages from Telegram and reply (polling, no public URL required). */
  botEnabled: boolean;
};

export type SlackSettings = {
  webhookUrl: string;
  botToken: string;
  appToken: string;
  /** Receive messages through Slack Socket Mode. */
  botEnabled: boolean;
};

export type ServerSettings = {
  /** Require approval before destructive app tools (write_file / run_command / edit_image). */
  safetyMode: boolean;
  routing: RoutingSettings;
  telegram: TelegramSettings;
  slack: SlackSettings;
  notify: {
    loops: boolean;
    longTasks: boolean;
    /** Only notify for chat responses that took at least this many seconds. */
    longTaskSeconds: number;
  };
  bots: {
    /** Model used by Telegram / Slack bots. `auto` follows routing settings. */
    defaultModel: string;
  };
  backups: {
    /** Create a daily backup automatically. */
    enabled: boolean;
    /** Number of recent backups to keep. */
    keep: number;
  };
};

export const DEFAULT_SERVER_SETTINGS: ServerSettings = {
  safetyMode: false,
  routing: {
    enabled: true,
    preferredModel: "claude-sonnet",
    localModel: "qwen3-vl:8b",
    fallbackModels: ["claude-sonnet", "codex-gpt-6-luna", "qwen3-vl:8b"],
  },
  telegram: { token: "", chatId: "", enabled: false, botEnabled: false },
  slack: { webhookUrl: "", botToken: "", appToken: "", botEnabled: false },
  notify: { loops: true, longTasks: true, longTaskSeconds: 15 },
  bots: { defaultModel: HERMES_MODEL_ID },
  backups: { enabled: true, keep: 7 },
};

const SETTINGS_KEY = "server";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function int(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function stringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  return value
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().slice(0, 120))
    .slice(0, 8);
}

/** Merge an untrusted partial input into the defaults. */
export function normalizeServerSettings(input: unknown): ServerSettings {
  const raw = isRecord(input) ? input : {};
  const routing = isRecord(raw.routing) ? raw.routing : {};
  const telegram = isRecord(raw.telegram) ? raw.telegram : {};
  const slack = isRecord(raw.slack) ? raw.slack : {};
  const notify = isRecord(raw.notify) ? raw.notify : {};
  const bots = isRecord(raw.bots) ? raw.bots : {};
  const backups = isRecord(raw.backups) ? raw.backups : {};
  const d = DEFAULT_SERVER_SETTINGS;

  return {
    safetyMode: bool(raw.safetyMode, d.safetyMode),
    routing: {
      enabled: bool(routing.enabled, d.routing.enabled),
      preferredModel: str(routing.preferredModel, d.routing.preferredModel) || d.routing.preferredModel,
      localModel: str(routing.localModel, d.routing.localModel) || d.routing.localModel,
      fallbackModels: stringList(routing.fallbackModels, [...d.routing.fallbackModels]),
    },
    telegram: {
      token: str(telegram.token, d.telegram.token).slice(0, 300),
      chatId: str(telegram.chatId, d.telegram.chatId).slice(0, 80),
      enabled: bool(telegram.enabled, d.telegram.enabled),
      botEnabled: bool(telegram.botEnabled, d.telegram.botEnabled),
    },
    slack: {
      webhookUrl: str(slack.webhookUrl, d.slack.webhookUrl).slice(0, 500),
      botToken: str(slack.botToken, d.slack.botToken).slice(0, 300),
      appToken: str(slack.appToken, d.slack.appToken).slice(0, 300),
      botEnabled: bool(slack.botEnabled, d.slack.botEnabled),
    },
    notify: {
      loops: bool(notify.loops, d.notify.loops),
      longTasks: bool(notify.longTasks, d.notify.longTasks),
      longTaskSeconds: int(notify.longTaskSeconds, d.notify.longTaskSeconds, 3, 600),
    },
    bots: {
      defaultModel: str(bots.defaultModel, d.bots.defaultModel).slice(0, 120) || d.bots.defaultModel,
    },
    backups: {
      enabled: bool(backups.enabled, d.backups.enabled),
      keep: int(backups.keep, d.backups.keep, 1, 60),
    },
  };
}

/** Deep merge a partial patch onto the current settings. */
export function mergeServerSettings(current: ServerSettings, patch: unknown): ServerSettings {
  if (!isRecord(patch)) return current;
  const merged: Record<string, unknown> = { ...current };
  for (const key of ["routing", "telegram", "slack", "notify", "bots", "backups"] as const) {
    const part = patch[key];
    if (isRecord(part)) {
      merged[key] = { ...(current[key] as Record<string, unknown>), ...part };
    }
  }
  if (typeof patch.safetyMode === "boolean") merged.safetyMode = patch.safetyMode;
  return normalizeServerSettings(merged);
}

export function getServerSettings(): ServerSettings {
  try {
    const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, SETTINGS_KEY)).get();
    if (!row) return normalizeServerSettings({});
    return normalizeServerSettings(JSON.parse(row.value));
  } catch {
    return normalizeServerSettings({});
  }
}

export function setServerSettings(patch: unknown): ServerSettings {
  const next = mergeServerSettings(getServerSettings(), patch);
  setStoredJson(SETTINGS_KEY, next);
  return next;
}

export function getStoredJson<T>(key: string, fallback: T): T {
  try {
    const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get();
    if (!row) return fallback;
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setStoredJson(key: string, value: unknown): void {
  const now = new Date();
  const serialized = JSON.stringify(value);
  const existing = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get();
  if (existing) {
    db.update(schema.appSettings)
      .set({ value: serialized, updatedAt: now })
      .where(eq(schema.appSettings.key, key))
      .run();
  } else {
    db.insert(schema.appSettings).values({ key, value: serialized, updatedAt: now }).run();
  }
}

export function deleteStoredKey(key: string): void {
  db.delete(schema.appSettings).where(eq(schema.appSettings.key, key)).run();
}

export function getTelegramOffset(): number {
  const value = getStoredJson<number | string>("telegram_offset", 0);
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function setTelegramOffset(offset: number): void {
  setStoredJson("telegram_offset", offset);
}

/** Effective default model for bots/auto helpers. */
export function botModel(settings: ServerSettings): string {
  return settings.bots.defaultModel || AUTO_MODEL_ID;
}
