import type { MonthlyReport } from "@/types/report";

import { askChat, fetchChatClients, fetchReport, fetchExport, fetchSupportJira } from './report-requests';

export const CURRENT_MONTH = new Date().toISOString().slice(0, 7);

async function download(month: string, format: 'pdf' | 'excel') {
  save(await fetchExport(month, format), `SLA-Report-${month}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
}

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  try {
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
  } finally {
    a.remove();
    URL.revokeObjectURL(url);
  }
}

export const api = {
  getMonthlyReport: (month: string): Promise<MonthlyReport> => fetchReport(month),
  downloadPDF: (month: string) => download(month, 'pdf'),
  downloadExcel: (month: string) => download(month, 'excel'),
  downloadSupportJira: async (...args: Parameters<typeof fetchSupportJira>) => {
    const sheet = await fetchSupportJira(...args);
    save(sheet.blob, sheet.filename);
  },
  askChat,
  getChatClients: () => fetchChatClients(),
};
