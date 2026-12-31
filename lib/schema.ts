import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  model: text("model").notNull().default(""),
  system: text("system").notNull().default(""),
  temperature: real("temperature"),
  /** Hermes Agent session id used to continue this chat through `hermes chat --resume`. */
  hermesSessionId: text("hermes_session_id"),
  /** Optional working folder chosen for this chat (absolute path). */
  workingDir: text("working_dir"),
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


/** Server-side app settings (notifications, bots, routing, safety mode, etc.). */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  /** JSON string (or plain string) value. */
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** One row per completed or failed model attempt (for the usage dashboard). */
export const usageEvents = sqliteTable(
  "usage_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: text("session_id"),
    model: text("model").notNull(),
    provider: text("provider"),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    ms: integer("ms").notNull().default(0),
    source: text("source").notNull().default("chat"),
    error: text("error"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("idx_usage_created").on(table.createdAt), index("idx_usage_model").on(table.model)],
);

/** Tool execution audit log (Hermes, app tools, approvals). */
export const toolLogs = sqliteTable(
  "tool_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: text("session_id"),
    toolName: text("tool_name").notNull(),
    args: text("args").notNull().default("{}"),
    result: text("result").notNull().default(""),
    approved: integer("approved", { mode: "boolean" }).notNull().default(true),
    source: text("source").notNull().default("chat"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("idx_tool_logs_session").on(table.sessionId), index("idx_tool_logs_created").on(table.createdAt)],
);

/** Pending/resolved tool approvals (safe mode). */
export const approvals = sqliteTable(
  "approvals",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id"),
    toolName: text("tool_name").notNull(),
    args: text("args").notNull().default("{}"),
    /** pending | approved | rejected */
    status: text("status").notNull().default("pending"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("idx_approvals_status").on(table.status, table.createdAt)],
);

/** Semantic embeddings for chat messages (hybrid search across conversations). */
export const messageEmbeddings = sqliteTable(
  "message_embeddings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    messageId: integer("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** JSON array of embedding floats. */
    embedding: text("embedding").notNull(),
    model: text("model").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("idx_message_embedding_message").on(table.messageId),
    index("idx_message_embedding_session").on(table.sessionId),
  ],
);

/** Pinned memories injected into chats (global / session / project folder). */
export const memories = sqliteTable("memories", {
  id: text("id").primaryKey(),
  /** global | session | project */
  scope: text("scope").notNull().default("global"),
  /** session id for scope=session, workingDir path for scope=project, "" for global. */
  scopeKey: text("scope_key").notNull().default(""),
  content: text("content").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** Browser Web Push subscriptions. */
export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [uniqueIndex("idx_push_endpoint").on(table.endpoint)],
);

/** Conversation mapping for Telegram / Slack bots. */
export const botThreads = sqliteTable("bot_threads", {
  botKey: text("bot_key").primaryKey(),
  sessionId: text("session_id").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
