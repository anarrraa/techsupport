import type { ReactNode } from "react";
import { CircleAlert, RefreshCw } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A bordered card section with a title row. */
export function Panel({ title, hint, className, children }: { title: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn("min-w-0 overflow-hidden rounded-lg border bg-card", className)}>
      <div className="border-b px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Toggle buttons for one choice out of a few. */
export function Segmented<T extends string | number | null>({ label, options, value, onChange, render }: {
  label: string; options: readonly T[]; value: T; onChange: (v: T) => void; render: (v: T) => ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-md border bg-background">
      {options.map((o) => (
        <button key={String(o)} type="button" aria-pressed={o === value} onClick={() => onChange(o)}
          className={cn("h-10 px-3 text-sm not-first:border-l", o === value ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
          {render(o)}
        </button>
      ))}
    </div>
  );
}

/** URL search params plus a setter that patches them in place (null deletes a key). */
export function useParamState() {
  const [params, setParams] = useSearchParams();
  const set = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) v === null ? next.delete(k) : next.set(k, v);
    setParams(next, { replace: true });
  };
  return [params, set] as const;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="p-6 text-center text-sm text-muted-foreground">{children}</p>;

/** A load failure with a way out, instead of a dead end. */
export function Failed({ message, retry, onRetry }: { message: string; retry: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm">
      <CircleAlert className="size-4 shrink-0 text-breached" aria-hidden />
      <p className="flex-1">{message}</p>
      {onRetry && <Button variant="outline" size="sm" className="h-9" onClick={onRetry}><RefreshCw aria-hidden />{retry}</Button>}
    </div>
  );
}
