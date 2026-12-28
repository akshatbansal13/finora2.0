export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

async function fetchApi<T = unknown>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
  // Only reads are retried. Repeating a trade or a report would do it twice.
  const attempts = !options.method || options.method === "GET" ? 3 : 1;
  let message = "";

  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, 1000 * (attempt - 1)));
    try {
      const res = await fetch(`${API_BASE}${endpoint}`, options);
      const body = await res.json().catch(() => null);
      if (res.ok && body) return body;
      message = body?.message || `The server returned an error (${res.status}).`;
      if (res.status < 500) break;
    } catch {
      message = "Cannot reach the Finora server. Check that the backend is running.";
    }
  }

  return { success: false, message, data: null as T };
}

const send = <T = unknown>(method: string, endpoint: string, body: unknown) =>
  fetchApi<T>(endpoint, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const seg = encodeURIComponent;

export interface ReportSummary {
  id: number;
  company: string;
  recommendation: string;
  confidence: number | null;
  date: string;
}

export interface Report extends Omit<ReportSummary, "date"> {
  report: string;
}

export interface Health {
  database: boolean;
  database_kind: string;
  ai_key: boolean;
  ai_model: string;
  sec_import: boolean;
}

export const api = {
  health: () => fetchApi<Health>("/health"),

  // ── Analysis ──────────────────────────
  analysis: {
    report: (ticker: string, query: string) => send<Report>("POST", "/analysis/report", { ticker, query }),
    recentReports: () => fetchApi<ReportSummary[]>("/analysis/reports/recent?limit=6"),
    get: (id: number) => fetchApi<Report>(`/analysis/reports/${id}`),
  },

  // ── Market ────────────────────────────
  market: {
    price: (ticker: string) => fetchApi(`/market/${seg(ticker)}/price`),
    history: (ticker: string, period = "1mo", interval = "1d") =>
      fetchApi<{ date: string; close: number }[]>(`/market/${seg(ticker)}/history?period=${period}&interval=${interval}`),
  },

  // ── Portfolio ─────────────────────────
  portfolio: {
    create: (name: string, description: string, initial_balance: number) =>
      send("POST", "/portfolio/", { name, description, initial_balance }),
    list: () => fetchApi("/portfolio/"),
    delete: (id: number) => fetchApi(`/portfolio/${id}`, { method: "DELETE" }),
    holdings: (id: number) => fetchApi(`/portfolio/${id}/holdings`),
    performance: (id: number) => fetchApi(`/portfolio/${id}/performance`),
    /** Daily value since the first trade. */
    history: (id: number) => fetchApi<{ date: string; value: number }[]>(`/portfolio/${id}/history`),
    optimize: (id: number, strategy = "max_sharpe") => fetchApi(`/portfolio/${id}/optimize?strategy=${strategy}`),
  },

  // ── Trading ───────────────────────────
  trading: {
    buy: (portfolio_id: number, ticker: string, quantity: number) => send("POST", "/trading/buy", { portfolio_id, ticker, quantity }),
    sell: (portfolio_id: number, ticker: string, quantity: number) => send("POST", "/trading/sell", { portfolio_id, ticker, quantity }),
    history: (portfolio_id: number) => fetchApi(`/trading/history/${portfolio_id}`),
  },

  // ── Documents ─────────────────────────
  documents: {
    list: () => fetchApi("/documents/"),
    upload: (file: File, company: string, reportType: string) => {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("company", company);
      formData.append("report_type", reportType);
      return fetchApi("/documents/upload", { method: "POST", body: formData });
    },
    delete: (id: number) => fetchApi(`/documents/${id}`, { method: "DELETE" }),
  },
};
