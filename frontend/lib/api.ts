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
  company_name?: string | null;
  recommendation: string;
  confidence: number | null;
  date: string;
}

export interface Report extends Omit<ReportSummary, "date"> {
  report: string;
  citations: { number: number; text: string; filename?: string; page?: number }[];
}

export interface Health {
  database: boolean;
  database_kind: string;
  ai_key: boolean;
  ai_model: string;
  sec_import: boolean;
  live_prices: boolean;
}

export interface Portfolio {
  id: number;
  name: string;
  description: string | null;
  initial_balance: number;
  current_balance: number;
}

export interface Position {
  ticker: string;
  company: string;
  quantity: number;
  average_buy_price: number;
  current_price: number;
  market_value: number;
  profit_loss: number;
  return_pct: number;
  weight_pct: number;
  /** When the price was fetched, in seconds. */
  price_time: number | null;
  /** When the trading day of that price is over. A later trade belongs to a new day. */
  session_end: number | null;
}

export interface Performance {
  cash_balance: number;
  total_invested: number;
  total_market_value: number;
  current_portfolio_value: number;
  total_profit_loss: number;
  total_return_pct: number;
  day_change: number;
  day_change_pct: number;
  /** Some prices are being updated, so newer figures are moments away. */
  refreshing: boolean;
  diversification: Position[];
}

export interface Trade {
  id: number;
  ticker: string;
  company_name: string;
  transaction_type: "BUY" | "SELL";
  quantity: number;
  price: number;
  total_amount: number;
  transaction_date: string;
}

export interface Price {
  current_price: number;
  day_change_pct: number;
  native_price: number;
  native_currency: string;
  /** Dollars per one unit of the native currency. */
  exchange_rate: number;
  as_of: string;
}

export interface Company {
  ticker: string;
  name: string;
  exchange: string | null;
}

export interface CompanyDocument {
  id: number;
  filename: string;
  company: string;
  ticker: string | null;
  report_type: string;
  upload_date: string;
  processed: boolean;
}

export interface Metrics {
  expected_annual_return: number;
  annual_volatility: number;
  sharpe_ratio: number;
}

export interface Optimization {
  strategy: string;
  /** Stocks too new to judge. They keep their weight and are left out of the metrics. */
  excluded: string[];
  current_portfolio: { weights: Record<string, number>; metrics: Metrics };
  optimized_portfolio: { weights: Record<string, number>; metrics: Metrics };
  recommendations: { ticker: string; current_weight: number; optimized_weight: number; recommendation: string }[];
}

export type Span = "1d" | "1w" | "1m" | "3m" | "1y" | "all";

export interface Point {
  date: string;
  value: number;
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
    search: (query: string) => fetchApi<Company[]>(`/market/search?q=${seg(query)}`),
    price: (ticker: string) => fetchApi<Price>(`/market/${seg(ticker)}/price`),
    /** `native` keeps the currency the stock trades in; otherwise prices are in US dollars. */
    history: (ticker: string, period = "1mo", interval = "1d", native = false) =>
      fetchApi<{ date: string; close: number }[]>(`/market/${seg(ticker)}/history?period=${period}&interval=${interval}&native=${native}`),
  },

  // ── Portfolio ─────────────────────────
  portfolio: {
    create: (name: string, description: string, initial_balance: number) =>
      send<Portfolio>("POST", "/portfolio/", { name, description, initial_balance }),
    list: () => fetchApi<Portfolio[]>("/portfolio/"),
    delete: (id: number) => fetchApi(`/portfolio/${id}`, { method: "DELETE" }),
    performance: (id: number) => fetchApi<Performance>(`/portfolio/${id}/performance`),
    /** Value over time. A date without a time is the close of that day. */
    history: (id: number, span: Span) => fetchApi<Point[]>(`/portfolio/${id}/history?span=${span}`),
    optimize: (id: number, strategy = "max_sharpe") => fetchApi<Optimization>(`/portfolio/${id}/optimize?strategy=${strategy}`),
  },

  // ── Trading ───────────────────────────
  trading: {
    buy: (portfolio_id: number, ticker: string, quantity: number) => send("POST", "/trading/buy", { portfolio_id, ticker, quantity }),
    sell: (portfolio_id: number, ticker: string, quantity: number) => send("POST", "/trading/sell", { portfolio_id, ticker, quantity }),
    history: (portfolio_id: number) => fetchApi<Trade[]>(`/trading/history/${portfolio_id}`),
  },

  // ── Documents ─────────────────────────
  documents: {
    list: () => fetchApi<CompanyDocument[]>("/documents/"),
    upload: (file: File, company: string, ticker: string, reportType: string) => {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("company", company);
      formData.append("ticker", ticker);
      formData.append("report_type", reportType);
      return fetchApi("/documents/upload", { method: "POST", body: formData });
    },
    delete: (id: number) => fetchApi(`/documents/${id}`, { method: "DELETE" }),
  },
};
