export type HistoryMessage = { role: string; content: string };

/** Very rough token estimate: ~3 characters per token. Good enough for history trimming. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

/**
 * Keep the newest messages that fit into maxTokens (estimated).
 * The last message is always kept, even if it alone exceeds the budget.
 */
export function trimHistory<T extends HistoryMessage>(
  messages: T[],
  maxTokens: number,
): { messages: T[]; trimmed: number } {
  if (maxTokens <= 0 || messages.length === 0) return { messages, trimmed: 0 };

  let total = 0;
  const kept: T[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const cost = estimateTokens(messages[i].content) + 4;
    if (kept.length > 0 && total + cost > maxTokens) break;
    kept.push(messages[i]);
    total += cost;
  }
  kept.reverse();
  return { messages: kept, trimmed: messages.length - kept.length };
}
