import type { JiraTicket } from '../shared/jira.ts';

/** Private persistence input, never a run-journal or model payload. */
export interface MessageDeliveryRecord {
	runId: string;
	attemptedAt: Date;
	transport: 'bot' | 'channel';
	recipientName: string | null;
	recipientObjectId: string | null;
	kind: 'first-response' | 'escalation';
	level: number | null;
	ticketKeys: string[];
	messageText: string;
	status: 'delivered' | 'failed';
	failureReason: string | null;
	/** Zero-based position in this recipient's rendered message chunks. */
	chunkIndex: number;
	chunkCount: number;
}

export const MAX_MESSAGE_HISTORY_RECORDS = 10_000;
export const MESSAGE_HISTORY_BATCH_SIZE = 100;

/** Associate only ticket links present in this chunk, not every ticket in the run. */
export function ticketKeysForMessage(text: string, tickets: readonly JiraTicket[]): string[] {
	return [...new Set(tickets.filter((ticket) => text.includes(`](${ticket.url})`)).map((ticket) => ticket.key))];
}
