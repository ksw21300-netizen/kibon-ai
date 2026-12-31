import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getAppOrigin } from "./app-origin";
import { db, schema } from "./db";
import { sendTelegramMessage, sendSlackMessage } from "./notify";
import {
  getServerSettings,
  getTelegramOffset,
  setServerSettings,
  setTelegramOffset,
} from "./server-settings";
import { DEFAULT_SYSTEM } from "./types";

type BotReply = { sessionId: string | null; content: string; error: string | null };

type GlobalBg = {
  __kibonBgStarted?: boolean;
  __kibonBgTimers?: ReturnType<typeof setTimeout>[];
};
const globalBg = globalThis as unknown as GlobalBg;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function makeBotTitle(text: string): string {
  const title = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return title || "새 대화";
}

function clearBotThread(botKey: string): void {
  try {
    db.delete(schema.botThreads).where(eq(schema.botThreads.botKey, botKey)).run();
  } catch {
    // ignore
  }
}

function ensureBotSession(botKey: string, text: string, model: string): string {
  const mapping = db.select().from(schema.botThreads).where(eq(schema.botThreads.botKey, botKey)).get();
  if (mapping) {
    const existing = db.select().from(schema.sessions).where(eq(schema.sessions.id, mapping.sessionId)).get();
    if (existing) return existing.id;
    clearBotThread(botKey);
  }
  const now = new Date();
  const sessionId = randomUUID();
  db.insert(schema.sessions)
    .values({
      id: sessionId,
      title: makeBotTitle(text),
      model,
      system: DEFAULT_SYSTEM,
      temperature: 0.7,
      workingDir: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  db.insert(schema.botThreads)
    .values({ botKey, sessionId, updatedAt: now })
    .run();
  return sessionId;
}

/** Call the local chat SSE endpoint and collect the finished answer. */
async function askKibon(input: { sessionId: string; text: string; source: string }): Promise<BotReply> {
  const settings = getServerSettings();
  const origin = getAppOrigin();
  const model = settings.bots.defaultModel || "hermes-agent";
  try {
    const res = await fetch(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: input.sessionId,
        model,
        messages: [{ role: "user", content: input.text }],
        source: input.source,
      }),
      signal: AbortSignal.timeout(4 * 60_000),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const data = (await res.json()) as { error?: unknown };
        detail = typeof data.error === "string" ? data.error : "";
      } catch {
        // ignore
      }
      return { sessionId: input.sessionId, content: "", error: detail || `채팅 요청 실패 (${res.status})` };
    }
    if (!res.body) return { sessionId: input.sessionId, content: "", error: "응답 스트림이 비어 있습니다." };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let doneContent = "";
    let sessionId = input.sessionId;
    let error: string | null = null;
    const handleRaw = (raw: string) => {
      const line = raw.split("\n").find((l) => l.startsWith("data: "));
      if (!line) return;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line.slice(6)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (event.type === "delta" && typeof event.delta === "string") content += event.delta;
      else if (event.type === "done") {
        if (typeof event.sessionId === "string") sessionId = event.sessionId;
        if (typeof event.content === "string") doneContent = event.content;
      } else if (event.type === "error" && typeof event.error === "string") error = event.error;
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        handleRaw(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
      }
    }
    if (buffer.trim()) handleRaw(buffer);
    const finalContent = doneContent || content;
    if (error && !finalContent.trim()) return { sessionId, content: "", error };
    return { sessionId, content: finalContent, error: error && !finalContent.trim() ? error : null };
  } catch (error) {
    return {
      sessionId: input.sessionId,
      content: "",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function splitMessage(text: string, max: number): string[] {
  const chunks: string[] = [];
  let rest = text.trim() || "(빈 답변)";
  while (rest.length > max) {
    chunks.push(rest.slice(0, max));
    rest = rest.slice(max);
  }
  chunks.push(rest);
  return chunks;
}

async function handleBotMessage(input: {
  botKey: string;
  channelKey: string;
  text: string;
  send: (text: string) => Promise<unknown>;
  helpText: string;
}): Promise<void> {
  const settings = getServerSettings();
  const text = input.text.trim();
  if (!text) return;
  if (text === "/start" || text === "/help") {
    await input.send(input.helpText);
    return;
  }
  if (text === "/new" || text === "/reset") {
    clearBotThread(input.botKey);
    await input.send("🆕 새 대화를 시작합니다. 다음 메시지부터 새 대화로 이어집니다.");
    return;
  }
  const sessionId = ensureBotSession(input.botKey, text, settings.bots.defaultModel || "hermes-agent");
  const result = await askKibon({ sessionId, text, source: input.channelKey });
  if (!result.content.trim()) {
    await input.send(`⚠️ ${result.error || "답변을 만들지 못했습니다."}`);
    return;
  }
  for (const chunk of splitMessage(result.content, 3900)) await input.send(chunk);
}

// ---------------- Telegram (long polling, no public URL needed) ----------------

type TelegramUpdate = {
  update_id: number;
  message?: { chat?: { id?: number | string }; text?: string; from?: { is_bot?: boolean } };
};

async function telegramTick(): Promise<void> {
  const settings = getServerSettings();
  const { token, botEnabled } = settings.telegram;
  if (!token || !botEnabled) return;
  const offset = getTelegramOffset();
  let res: Response;
  try {
    res = await fetch(
      `https://api.telegram.org/bot${token}/getUpdates?timeout=20&offset=${offset}&allowed_updates=${encodeURIComponent(JSON.stringify(["message"]))}`,
      { signal: AbortSignal.timeout(35_000) },
    );
  } catch {
    return;
  }
  if (!res.ok) return;
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: TelegramUpdate[] };
  if (!data.ok || !Array.isArray(data.result)) return;
  for (const update of data.result) {
    if (typeof update.update_id === "number") setTelegramOffset(update.update_id + 1);
    const message = update.message;
    if (!message?.text || message.from?.is_bot) continue;
    const chatId = message.chat?.id;
    if (chatId === undefined || chatId === null) continue;
    const chatIdText = String(chatId);
    const current = getServerSettings();
    if (current.telegram.chatId) {
      if (current.telegram.chatId !== chatIdText) continue;
    } else {
      // First user to message the bot becomes the bound chat.
      setServerSettings({ telegram: { chatId: chatIdText } });
    }
    const tokenNow = getServerSettings().telegram.token;
    if (!tokenNow) continue;
    await handleBotMessage({
      botKey: `telegram:${chatIdText}`,
      channelKey: "telegram",
      text: message.text,
      helpText:
        "안녕하세요! NOVIS CHAT 봇입니다.\n메시지를 보내면 대화가 이어집니다.\n/new — 새 대화 시작\n/help — 도움말",
      send: async (text) => {
        const sent = await sendTelegramMessage(tokenNow, chatIdText, text);
        if (!sent.ok) console.warn("[telegram] send failed:", sent.error);
      },
    });
  }
}

async function telegramLoop(): Promise<void> {
  for (;;) {
    const settings = getServerSettings();
    const active = settings.telegram.botEnabled && Boolean(settings.telegram.token);
    try {
      if (active) await telegramTick();
    } catch (error) {
      console.warn("[telegram] poll error:", error instanceof Error ? error.message : error);
    }
    await sleep(active ? 300 : 3000);
  }
}

// ---------------- Slack (Socket Mode, no public URL needed) ----------------

type MinimalSocket = {
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
};

type SlackSettings = ReturnType<typeof getServerSettings>["slack"];

async function openSlackSocket(settings: SlackSettings): Promise<string | null> {
  try {
    const res = await fetch("https://slack.com/api/apps.connections.open", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.appToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
    if (!res.ok || !data.ok || !data.url) {
      console.warn("[slack] connections.open failed:", data.error || `HTTP ${res.status}`);
      return null;
    }
    return data.url;
  } catch (error) {
    console.warn("[slack] connections.open error:", error instanceof Error ? error.message : error);
    return null;
  }
}

async function runSlackConnection(settings: SlackSettings): Promise<void> {
  const WS = (globalThis as unknown as { WebSocket?: new (url: string) => MinimalSocket }).WebSocket;
  if (typeof WS !== "function") {
    await sleep(10_000);
    return;
  }
  const url = await openSlackSocket(settings);
  if (!url) {
    await sleep(5000);
    return;
  }
  await new Promise<void>((resolve) => {
    let finished = false;
    const seen = new Set<string>();
    let socket: MinimalSocket;
    try {
      socket = new WS(url);
    } catch {
      resolve();
      return;
    }
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(checker);
      clearTimeout(timeout);
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve();
    };
    const checker = setInterval(() => {
      const current = getServerSettings().slack;
      if (
        !current.botEnabled ||
        current.botToken !== settings.botToken ||
        current.appToken !== settings.appToken
      ) {
        finish();
      }
    }, 5000);
    checker.unref?.();
    // Refresh the connection occasionally (Slack rotates Socket Mode URLs).
    const timeout = setTimeout(finish, 30 * 60_000);
    timeout.unref?.();

    socket.addEventListener("message", (event) => {
      const raw = typeof event.data === "string" ? event.data : String(event.data ?? "");
      let envelope: {
        type?: string;
        envelope_id?: string;
        payload?: {
          event?: {
            type?: string;
            text?: string;
            channel?: string;
            ts?: string;
            bot_id?: string;
            subtype?: string;
            user?: string;
          };
        };
      };
      try {
        envelope = JSON.parse(raw) as typeof envelope;
      } catch {
        return;
      }
      if (envelope.envelope_id) {
        try {
          socket.send(JSON.stringify({ envelope_id: envelope.envelope_id }));
        } catch {
          // ignore
        }
      }
      if (envelope.type !== "events_api") return;
      const ev = envelope.payload?.event;
      if (!ev || !ev.text || !ev.channel || ev.bot_id || ev.subtype === "bot_message") return;
      if (ev.type !== "message" && ev.type !== "app_mention") return;
      const dedupeKey = `${ev.channel}:${ev.ts ?? ""}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      if (seen.size > 500) seen.clear();

      const text = ev.text.replace(/<@[A-Z0-9]+>/gi, " ").replace(/\s+/g, " ").trim();
      if (!text) return;
      const botToken = getServerSettings().slack.botToken;
      void handleBotMessage({
        botKey: `slack:${ev.channel}`,
        channelKey: "slack",
        text,
        helpText:
          "안녕하세요! NOVIS CHAT 봇입니다.\n메시지를 보내면 대화가 이어집니다.\n/new — 새 대화 시작",
        send: async (reply) => {
          const result = await sendSlackMessage(botToken, ev.channel ?? "", reply);
          if (!result.ok) console.warn("[slack] send failed:", result.error);
        },
      }).catch((error) => console.warn("[slack] handle failed:", error instanceof Error ? error.message : error));
    });
    socket.addEventListener("close", finish);
    socket.addEventListener("error", finish);
  });
}

async function slackLoop(): Promise<void> {
  for (;;) {
    const settings = getServerSettings().slack;
    if (settings.botEnabled && settings.botToken && settings.appToken) {
      await runSlackConnection(settings);
      await sleep(2000);
    } else {
      await sleep(4000);
    }
  }
}

/** Start Telegram / Slack bot loops once per server process. */
export function startBackgroundServices(): void {
  if (globalBg.__kibonBgStarted) return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.KIBON_DISABLE_BOTS === "1") return;
  globalBg.__kibonBgStarted = true;
  void telegramLoop();
  void slackLoop();
}
