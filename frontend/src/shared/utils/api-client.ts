import { askChat, fetchChatClients, fetchSupportJira } from './report-requests';

export const CURRENT_MONTH = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);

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
  downloadSupportJira: async (...args: Parameters<typeof fetchSupportJira>) => {
    const sheet = await fetchSupportJira(...args);
    save(sheet.blob, sheet.filename);
  },
  askChat,
  getChatClients: () => fetchChatClients(),
};
