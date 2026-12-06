import { useQuery } from "@tanstack/react-query";
import { BarChart3, BellRing, FolderCog, FolderOpen, LayoutDashboard, LogOut, MessageSquare, Users, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { NavLink } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useI18n, type Key } from "@/shared/i18n";
import { cn } from "@/lib/utils";
import { fetchMe } from "@/shared/utils/report-requests";

const main = [
  { to: "/dashboard", key: "nav.dashboard", icon: LayoutDashboard },
  { to: "/support-reports", key: "nav.supportReports", icon: FolderOpen },
  { to: "/admin-chat", key: "nav.adminChat", icon: MessageSquare },
] as const;
// Admin-only pages; `me === null` is loopback dev, where the server treats the developer as the admin.
const admin = [{ to: "/reminders", key: "nav.history", icon: BellRing }] as const;
const settings = [
  { to: "/teams", key: "nav.teams", icon: Users },
  { to: "/spaces", key: "nav.spaces", icon: FolderCog },
] as const;

/** Fixed 240px rail on lg+, slide-over drawer below it. */
export function Sidebar({ open, onClose, opener }: { open: boolean; onClose: () => void; opener: RefObject<HTMLElement | null> }) {
  const { t } = useI18n();
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => fetchMe(), staleTime: Infinity });
  const asideRef = useRef<HTMLElement>(null);
  // Drawer mode: focus moves in; every close path (X, backdrop, link, Escape, widening to lg) returns it to the opener.
  useEffect(() => {
    if (!open) return;
    asideRef.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const wide = matchMedia("(min-width: 1024px)");
    const onWide = (e: MediaQueryListEvent) => e.matches && onClose();
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, [open, onClose, opener]);
  const isAdmin = me === null || me?.superadmin === true;
  const links = (list: readonly { to: string; key: Key; icon: LucideIcon }[]) =>
    list.map(({ to, key, icon: Icon }) => (
      <NavLink
        key={to}
        to={to}
        onClick={onClose}
        className={({ isActive }) =>
          cn(
            "flex min-h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors duration-200",
            isActive ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )
        }
      >
        <Icon className="size-4" aria-hidden />
        {t(key)}
      </NavLink>
    ));
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        ref={asideRef}
        role={open ? "dialog" : undefined}
        aria-modal={open || undefined}
        aria-label={open ? t("menu.title") : undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r bg-card transition-transform duration-300 lg:visible lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0",
          // invisible keeps the closed drawer's links out of the Tab order.
          open ? "translate-x-0" : "invisible -translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between px-4">
          <span className="flex items-center gap-2 font-semibold tracking-tight">
            <BarChart3 className="size-5 text-primary" aria-hidden />
            {t("appName")}
          </span>
          {/* transition-colors, not -all: a transitioning visibility would block the focus() above. */}
          <Button variant="ghost" size="icon" className="size-11 transition-colors lg:hidden" onClick={onClose} aria-label={t("menu.close")}>
            <X />
          </Button>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 p-2">
          {links(main)}
          {isAdmin && links(admin)}
          <p className="mt-5 mb-1 px-3 text-xs font-medium text-muted-foreground">{t("nav.settings")}</p>
          {links(settings)}
        </nav>
        {me && (
          <div className="flex items-center gap-2 border-t p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{me.name}</p>
              <p className="truncate text-xs text-muted-foreground">{me.email}</p>
            </div>
            {/* POST: a cross-site link cannot sign staff out (the server also checks Origin). */}
            <form method="post" action="/api/auth/logout">
              <Button type="submit" variant="ghost" size="icon" className="size-10" aria-label={t("auth.signOut")} title={t("auth.signOut")}>
                <LogOut />
              </Button>
            </form>
          </div>
        )}
      </aside>
    </>
  );
}
