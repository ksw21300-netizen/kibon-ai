import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  model: text("model").notNull().default(""),
  system: text("system").notNull().default(""),
  temperature: real("temperature"),
  /** Hermes Agent session id used to continue this chat through `hermes chat --resume`. */
  hermesSessionId: text("hermes_session_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["user", "assistant", "system"] }).notNull(),
  content: text("content").notNull(),
  model: text("model"),
  /** JSON: MessageMeta (sources, tool traces, token usage, trimmed count). */
  meta: text("meta"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("idx_messages_session").on(table.sessionId)]);

export const chunks = sqliteTable("chunks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  file: text("file").notNull(),
  chunkIndex: integer("chunk_index").notNull(),
  content: text("content").notNull(),
  /** JSON array of embedding floats. */
  embedding: text("embedding").notNull(),
  model: text("model").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const plugins = sqliteTable("plugins", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  command: text("command").notNull(),
  /** JSON array of command arguments. */
  args: text("args").notNull().default("[]"),
  /** JSON object of extra environment variables. */
  env: text("env").notNull().default("{}"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const loops = sqliteTable(
  "loops",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    prompt: text("prompt").notNull(),
    /** "interval" (minutes in scheduleValue) or "daily" (HH:MM KST in scheduleValue). */
    scheduleKind: text("schedule_kind", { enum: ["interval", "daily"] }).notNull(),
    scheduleValue: text("schedule_value").notNull(),
    model: text("model").notNull(),
    /** JSON snapshot of the chat settings used for each run. */
    config: text("config").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }),
    lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
    lastStatus: text("last_status"),
    lastError: text("last_error"),
    lastSessionId: text("last_session_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("idx_loops_next").on(table.enabled, table.nextRunAt)],
);

export const loopRuns = sqliteTable(
  "loop_runs",
  {
    id: text("id").primaryKey(),
    loopId: text("loop_id")
      .notNull()
      .references(() => loops.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "done", "error"] }).notNull(),
    sessionId: text("session_id"),
    error: text("error"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("idx_loop_runs_loop").on(table.loopId, table.startedAt)],
);
