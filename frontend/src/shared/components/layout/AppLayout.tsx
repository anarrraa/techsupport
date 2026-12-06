import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useI18n } from "@/shared/i18n";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";

const titles = {
  "/dashboard": "nav.dashboard",
  "/reminders": "nav.history",
  "/support-reports": "nav.supportReports",
  "/teams": "nav.teams",
  "/spaces": "nav.spaces",
  "/admin-chat": "nav.adminChat",
} as const;

export function AppLayout() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const title = t(titles[pathname.replace(/\/+$/, "") as keyof typeof titles] ?? "nav.dashboard");
  useEffect(() => { document.title = `${title} · ${t("appName")}`; }, [title, t]);

  return (
    <div className="flex min-h-dvh">
      <Sidebar open={menuOpen} onClose={closeMenu} opener={menuButton} />
      {/* Dark --muted equals --card, so the page sits on --background there to keep cards apart. */}
      <div className="flex min-w-0 flex-1 flex-col bg-muted dark:bg-background">
        <Header title={title} onMenu={(button) => {
            menuButton.current = button;
            setMenuOpen(true);
          }} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-3 md:p-6">
          <Suspense fallback={<div role="status" aria-label={t("state.loading")} className="h-72 animate-pulse rounded-lg bg-border" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
