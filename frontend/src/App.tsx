import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/shared/components/layout/AppLayout";
import { I18nProvider } from "@/shared/i18n";
import { AdminChatPage } from "@/features/chat/AdminChatPage";
import { DashboardPage } from "@/features/monthly-report/DashboardPage";
import { SupportReportsPage } from "@/features/support-report/SupportReportsPage";
import { ReminderHistoryPage } from "@/features/reminder-history/ReminderHistoryPage";
import { TeamsPage } from "@/features/teams/TeamsPage";
import { SpacesPage } from "@/features/spaces/SpacesPage";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60_000, retry: 1 } },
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
