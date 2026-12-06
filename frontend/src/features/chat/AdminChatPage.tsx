import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageSquarePlus, Send } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/shared/i18n";
import { askChat, fetchChatClients, ReportRequestError } from "@/shared/utils/report-requests";
import { ChatBubble, type ChatMessage, type Question } from "./ChatBubble";

const message = (role: ChatMessage["role"], content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: crypto.randomUUID(), role, content, at: new Date().toISOString(), ...extra,
});

// The thread lives outside the component, so an answer that lands after the user left the page is still kept,
// and in sessionStorage, so it survives a reload in this tab and is gone when the tab closes.
const STORE = "docs-chat";
let thread: ChatMessage[] = (() => {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORE) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
})();
const listeners = new Set<() => void>();
function update(change: (m: ChatMessage[]) => ChatMessage[]) {
  thread = change(thread);
  try {
    sessionStorage.setItem(STORE, JSON.stringify(thread));
  } catch {
    // Private mode or full storage: the thread just isn't kept across reloads.
  }
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function AdminChatPage() {
  const { t, locale } = useI18n();
  const messages = useSyncExternalStore(subscribe, () => thread);
  const [draft, setDraft] = useState("");
  const [client, setClient] = useState("");
  const clients = useQuery({ queryKey: ["chat-clients"], queryFn: () => fetchChatClients() });
  // Callbacks on useMutation itself (not on mutate) still run after the page unmounts.
  const chat = useMutation({
    mutationFn: ({ question, client }: Question) => askChat(question, locale, client),
    onSuccess: ({ answer, sources }) => update((m) => [...m, message("assistant", answer, { sources })]),
    // 4xx bodies are our own validation messages; anything else stays generic.
    onError: (error, asked) => update((m) => [...m, message("assistant",
      !(error instanceof ReportRequestError) || error.status >= 500 ? t("chat.failed")
        : error.status === 401 ? t("auth.expired") : error.message,
      { retry: asked })]),
  });
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [messages, chat.isPending]);

  const ask = (q: Question) => {
    if (!q.question.trim() || chat.isPending) return;
    update((m) => [...m, message("user", q.question)]);
    setDraft("");
    chat.mutate(q);
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    ask({ question: draft, client: client || undefined });
  };

  return (
    <section className="flex h-[calc(100dvh-8rem)] flex-col overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <p className="min-w-48 flex-1">{clients.isError ? t("chat.clientsError") : t("chat.notice")}</p>
        <select className="h-10 rounded-md border border-input bg-transparent px-2 text-sm text-foreground" aria-label={t("chat.client")}
          value={client} onChange={(e) => setClient(e.target.value)} disabled={clients.isError}>
          <option value="">{t("chat.allClients")}</option>
          {clients.data?.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" className="h-10" disabled={chat.isPending} onClick={() => update(() => [])}>
            <MessageSquarePlus aria-hidden />{t("chat.clear")}
          </Button>
        )}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-muted-foreground">
            <p>{t("chat.empty")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {(["chat.suggest1", "chat.suggest2"] as const).map((k) => (
                <Button key={k} variant="outline" size="sm" className="min-h-11" onClick={() => ask({ question: t(k), client: client || undefined })}>{t(k)}</Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => <ChatBubble key={m.id} message={m} onRetry={ask} />)}
        {chat.isPending && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="flex gap-1" aria-hidden>
              {[0, 150, 300].map((d) => <span key={d} className="size-1.5 animate-bounce rounded-full bg-current" style={{ animationDelay: `${d}ms` }} />)}
            </span>
            {t("chat.thinking")}
          </p>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={onSubmit} className="flex gap-2 border-t p-3">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} placeholder={t("chat.placeholder")}
          aria-label={t("chat.placeholder")} className="h-11" />
        <Button type="submit" className="h-11" aria-label={t("chat.send")} disabled={!draft.trim() || chat.isPending}>
          <Send />
          <span className="hidden sm:inline">{t("chat.send")}</span>
        </Button>
      </form>
    </section>
  );
}
