import { lazy } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/shared/components/layout/AppLayout";
import { I18nProvider } from "@/shared/i18n";
import { ReportRequestError } from "@/shared/utils/report-requests";
import { SpaceRequestError } from "@/shared/utils/spaces-requests";

// One chunk per page: Recharts loads only with the dashboard.
const DashboardPage = lazy(() => import("@/features/monthly-report/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const SupportReportsPage = lazy(() => import("@/features/support-report/SupportReportsPage").then((m) => ({ default: m.SupportReportsPage })));
const ReminderHistoryPage = lazy(() => import("@/features/reminder-history/ReminderHistoryPage").then((m) => ({ default: m.ReminderHistoryPage })));
const TeamsPage = lazy(() => import("@/features/teams/TeamsPage").then((m) => ({ default: m.TeamsPage })));
const SpacesPage = lazy(() => import("@/features/spaces/SpacesPage").then((m) => ({ default: m.SpacesPage })));
const AdminChatPage = lazy(() => import("@/features/chat/AdminChatPage").then((m) => ({ default: m.AdminChatPage })));

// A 4xx (forbidden, expired, invalid) will not change on a retry; only network and server faults get one more try.
const clientError = (e: unknown) => (e instanceof ReportRequestError || e instanceof SpaceRequestError) && e.status < 500;
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60_000, retry: (count, e) => !clientError(e) && count < 1 } },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/support-reports" element={<SupportReportsPage />} />
              <Route path="/reminders" element={<ReminderHistoryPage />} />
              <Route path="/teams" element={<TeamsPage />} />
              <Route path="/spaces" element={<SpacesPage />} />
              <Route path="/admin-chat" element={<AdminChatPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </I18nProvider>
    </QueryClientProvider>
  );
}
