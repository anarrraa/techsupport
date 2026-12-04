import type { MessageDelivery } from '@backend/reminder/message-history.ts';

/** Stored rows are per chunk; one message = one run, recipient, kind and level, its chunks in order. */
export function messages(rows: MessageDelivery[]) {
  const groups = new Map<string, MessageDelivery[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.runId, row.transport, row.recipientObjectId?.toLowerCase() ?? row.recipientName ?? '', row.kind, row.level]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].map(([key, parts]) => {
    parts.sort((a, b) => a.chunkIndex - b.chunkIndex);
    const failed = parts.find(p => p.status !== 'delivered');
    const count = Math.max(...parts.map(p => p.chunkCount));
    const indexes = new Set(parts.map(p => p.chunkIndex));
    const incomplete = parts.some(p => p.chunkCount !== count) || indexes.size !== count
      || Array.from({ length: count }, (_, i) => i).some(i => !indexes.has(i));
    return {
      key,
      at: parts.reduce((first, p) => (p.attemptedAt < first ? p.attemptedAt : first), parts[0].attemptedAt),
      channel: parts[0].transport === 'channel',
      recipient: parts[0].recipientName,
      recipientId: parts[0].transport === 'channel' ? 'channel' : parts[0].recipientObjectId?.toLowerCase() ?? `name:${parts[0].recipientName ?? ''}`,
      kind: parts[0].kind,
      level: parts[0].level,
      ticketKeys: [...new Set(parts.flatMap(p => p.ticketKeys))],
      text: parts.map(p => p.messageText).join('\n\n'),
      failure: failed ? failed.failureReason ?? 'failed' : null,
      incomplete,
    };
  }).sort((a, b) => b.at.localeCompare(a.at));
}

export type Message = ReturnType<typeof messages>[number];

const UB = 'Asia/Ulaanbaatar';
/** "2026-12-01" in Ulaanbaatar time (sv-SE prints ISO-style dates). */
export const ubDay = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: UB, dateStyle: 'short' }).format(new Date(iso));
export const ubTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: UB, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
