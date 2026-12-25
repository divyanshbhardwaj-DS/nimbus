import axios from 'axios';

const TOKEN_KEY = 'nimbus_token';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 && localStorage.getItem(TOKEN_KEY)) {
      localStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new Event('nimbus:unauthorized'));
    }
    return Promise.reject(error);
  }
);

export function getErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { error?: { message?: string; details?: Array<{ field?: string; message?: string }> } }
      | undefined;
    const details = data?.error?.details;
    if (Array.isArray(details) && details.length > 0) {
      const detailText = details
        .map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
        .filter(Boolean)
        .join('; ');
      if (detailText) return detailText;
    }
    if (data?.error?.message) return data.error.message;
    if (error.code === 'ERR_NETWORK') {
      return 'Cannot reach the NimbusLab API. Check that the backend is running and VITE_API_URL is correct.';
    }
    return error.message || fallback;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

export async function downloadTenantBillCsv(tenantId: string, filenameHint: string): Promise<void> {
  const response = await api.get(`/api/tenants/${tenantId}/bill`, {
    params: { format: 'csv' },
    responseType: 'blob',
  });
  const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const disposition = String(response.headers['content-disposition'] || '');
  const match = disposition.match(/filename="?([^";]+)"?/i);
  link.href = url;
  link.download = match?.[1] || filenameHint;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export { TOKEN_KEY };
