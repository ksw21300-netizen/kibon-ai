import { getServerSettings } from "./server-settings";
import { sendPushToAll, pushSubscriptionCount } from "./webpush";

export type NotifyResult = {
  telegram?: { ok: boolean; error?: string };
  slack?: { ok: boolean; error?: string };
  push?: { sent: number; failed: number; removed: number };
};

async function safeFetch(url: string, init: RequestInit, timeoutMs = 9000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

export async function sendTelegramMessage(token: string, chatId: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!token || !chatId) return { ok: false, error: "Telegram 토큰과 채팅 ID를 설정하세요." };
  try {
    const res = await safeFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        chat_id: chatId,
        text: text.slice(0, 4000),
        disable_web_page_preview: "true",
      }).toString(),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !data.ok) return { ok: false, error: data.description || `HTTP ${res.status}` };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function sendSlackWebhook(webhookUrl: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!webhookUrl) return { ok: false, error: "Slack Webhook URL을 설정하세요." };
  try {
    const res = await safeFetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 3900) }),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} ${await res.text().catch(() => "")}`.trim() };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function sendSlackMessage(
  botToken: string,
  channel: string,
  text: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!botToken) return { ok: false, error: "Slack Bot 토큰을 설정하세요." };
  try {
    const res = await safeFetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({ channel, text: text.slice(0, 3900) }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Send to every configured channel (Telegram + Slack webhook + browser push). Never throws. */
export async function notifyAll(text: string, pushPayload?: { title?: string; url?: string; body?: string }): Promise<NotifyResult> {
  const settings = getServerSettings();
  const result: NotifyResult = {};

  if (settings.telegram.enabled && settings.telegram.token && settings.telegram.chatId) {
    result.telegram = await sendTelegramMessage(settings.telegram.token, settings.telegram.chatId, text);
  }
  if (settings.slack.webhookUrl) {
    result.slack = await sendSlackWebhook(settings.slack.webhookUrl, text);
  }
  try {
    if ((await pushSubscriptionCount()) > 0) {
      result.push = await sendPushToAll({
        title: pushPayload?.title || "Kibon Chat",
        body: pushPayload?.body || text,
        url: pushPayload?.url || "/",
      });
    }
  } catch (error) {
    console.warn("[notify] push failed:", error instanceof Error ? error.message : error);
  }
  return result;
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export async function notifyLoopComplete(input: {
  loopName: string;
  status: "success" | "error" | string;
  result?: string;
}): Promise<NotifyResult> {
  const settings = getServerSettings();
  if (!settings.notify.loops) return {};
  const icon = input.status === "success" ? "✅" : "⚠️";
  const text = `${icon} 루프 완료: ${input.loopName}\n${input.status === "success" ? clip(input.result || "작업이 완료되었습니다.", 600) : clip(input.result || "실행에 실패했습니다.", 600)}`;
  return notifyAll(text, { title: `${icon} ${input.loopName}`, body: clip(input.result || input.status, 300) });
}

export async function notifyChatComplete(input: {
  sessionTitle: string;
  model: string;
  preview: string;
  durationMs: number;
  sessionId?: string;
}): Promise<NotifyResult> {
  const settings = getServerSettings();
  if (!settings.notify.longTasks) return {};
  if (input.durationMs < settings.notify.longTaskSeconds * 1000) return {};
  const text = `💬 답변이 완료되었습니다: ${input.sessionTitle || "새 대화"}\n모델: ${input.model}\n${clip(input.preview, 600)}`;
  return notifyAll(text, {
    title: `💬 ${input.sessionTitle || "Kibon Chat"}`,
    body: clip(input.preview, 300),
    url: input.sessionId ? `/?session=${input.sessionId}` : "/",
  });
}

export async function sendTestNotification(channel: "all" | "telegram" | "slack" | "push" = "all") {
  const settings = getServerSettings();
  const text = "🔔 Kibon Chat 테스트 알림입니다.";
  const results: {
    telegram?: { ok: boolean; error?: string };
    slack?: { ok: boolean; error?: string };
    push?: { sent: number; failed: number; removed: number };
  } = {};
  if (channel === "all" || channel === "telegram") {
    results.telegram = await sendTelegramMessage(settings.telegram.token, settings.telegram.chatId, text);
  }
  if (channel === "all" || channel === "slack") {
    results.slack = await sendSlackWebhook(settings.slack.webhookUrl, text);
  }
  if (channel === "all" || channel === "push") {
    results.push = await sendPushToAll({ title: "Kibon Chat", body: text, url: "/" });
  }
  return results;
}
