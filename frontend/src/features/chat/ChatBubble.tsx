import type { ChatAnswer } from "@backend/docs-chat/chat.ts";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useI18n } from "@/shared/i18n";
import { ubTime } from "@/shared/utils/format";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: string;
  /** Documents the answer was grounded on; citation [n] is sources[n - 1]. */
  sources?: ChatAnswer["sources"];
  /** Set on a failed answer: what to ask again, with the client it was asked for. */
  retry?: Question;
};
export type Question = { question: string; client?: string };

/** "[2]" in an answer becomes a link to its source line, when that source exists. */
function withCitations(message: ChatMessage) {
  const count = message.sources?.length ?? 0;
  return message.content.split(/(\[\d+\])/).map((part, i) => {
    const n = Number(/^\[(\d+)\]$/.exec(part)?.[1]);
    return n >= 1 && n <= count
      ? <a key={i} href={`#${message.id}-${n}`} className="font-medium text-primary underline-offset-2 hover:underline">{part}</a>
      : part;
  });
}

export function ChatBubble({ message, onRetry }: { message: ChatMessage; onRetry: (q: Question) => void }) {
  const { t } = useI18n();
  const mine = message.role === "user";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm",
        mine ? "bg-primary text-primary-foreground" : message.retry ? "bg-breached/10" : "bg-secondary text-secondary-foreground")}>
        <p className="whitespace-pre-wrap">{mine ? message.content : withCitations(message)}</p>
        {message.sources && message.sources.length > 0 && (
          <ol className="mt-2 list-decimal space-y-0.5 border-t pt-2 pl-5 text-xs text-muted-foreground">
            {message.sources.map((s, i) => (
              <li key={i} id={`${message.id}-${i + 1}`} className="break-all target:font-medium target:text-foreground">
                {s.path}
                {s.heading && ` › ${s.heading}`}
              </li>
            ))}
          </ol>
        )}
        <div className="mt-1 flex items-center gap-2">
          <time dateTime={message.at} className="text-xs opacity-70">{ubTime(message.at)}</time>
          {message.retry && (
            <Button variant="ghost" size="sm" className="h-8" onClick={() => message.retry && onRetry(message.retry)}>
              <RotateCcw aria-hidden />{t("state.retry")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
