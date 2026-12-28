export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {}

/** Call the backend and return its data, or throw an ApiError with a message fit to show. */
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  // Only reads are retried. Repeating a trade or a report would do it twice.
  const attempts = !options.method || options.method === "GET" ? 2 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(API_BASE + path, options);
      const body = await response.json().catch(() => null);
      if (response.ok && body) return body.data as T;
      if (response.status < 500 || attempt === attempts) {
        throw new ApiError(body?.message || body?.detail || `The server returned an error (${response.status}).`);
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (attempt === attempts) throw new ApiError("Cannot reach the Finora server. Check that the backend is running.");
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
}

const send = <T>(method: string, path: string, body?: unknown) =>
  request<T>(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const enc = encodeURIComponent;

export interface Price {
  current_price: number; previous_close: number; open: number; day_high: number; day_low: number; day_change_pct: number; volume: number;
  market_state: "OPEN" | "CLOSED" | null; native_price: number; native_currency: string; exchange_rate: number;
}
export interface Bar { date: string; open: number; high: number; low: number; close: number; volume: number }
export interface NewsItem { title: string; description: string; source: string | null; published_date: string | null; url: string | null }
export interface Company {
  ticker: string; missing: string[]; price: Price | null;
  profile: { company_name: string; sector: string | null; industry: string | null; description: string | null; website: string | null; market_cap: number | null; currency: string | null; country: string | null } | null;
  statistics: Record<string, number | null> | null;
  financials: { currency: string | null; income_statement: Statement; balance_sheet: Statement; cash_flow: Statement } | null;
  news: NewsItem[] | null; upcoming_events: Record<string, string> | null;
}
type Statement = Record<string, Record<string, number>>;
export interface Mover { ticker: string; name: string; price: number; currency: string | null; change_percent: number }
export interface Movers { gainers: Mover[]; losers: Mover[]; indices: { ticker: string; name: string; price: number; change_percent: number }[] }
export interface SearchResult { ticker: string; name: string; exchange: string | null }
export interface WatchItem { ticker: string; alert_above: number | null; alert_below: number | null }
export interface Portfolio { id: number; name: string; description: string | null; initial_balance: number; current_balance: number }
export interface Holding {
  ticker: string; company: string; quantity: number; average_buy_price: number; current_price: number; invested_amount: number; market_value: number;
  day_change_pct: number | null; exchange_rate: number | null; profit_loss: number; return_pct: number; weight_pct: number;
}
export interface Performance {
  portfolio_id: number; name: string; cash_balance: number; total_invested: number; total_market_value: number; current_portfolio_value: number;
  total_profit_loss: number; total_return_pct: number; day_change: number; day_change_pct: number; diversification: Holding[];
}
export interface Trade { id: number; ticker: string; company_name: string; transaction_type: "BUY" | "SELL"; quantity: number; price: number; total_amount: number; transaction_date: string }
export interface Risk {
  total_return_pct: number; annual_return_pct: number; volatility_pct: number; sharpe: number | null; max_drawdown_pct: number; var_95_pct: number; beta: number | null; excluded?: string[];
}
export interface Backtest { strategy: string; excluded: string[]; metrics: Risk; benchmark_metrics: Risk; curve: { date: string; strategy: number; benchmark: number }[] }
interface PortfolioMix { weights: Record<string, number>; metrics: { expected_annual_return: number; annual_volatility: number; sharpe_ratio: number } }
export interface Optimization {
  strategy: string; current_portfolio: PortfolioMix; optimized_portfolio: PortfolioMix;
  recommendations: { ticker: string; current_weight: number; optimized_weight: number; difference: number }[];
}
export interface Citation { number: number; text: string; id?: string; document_id?: number; filename?: string; page?: number; company?: string }
export interface ReportSummary { id: number; company: string; company_name: string | null; recommendation: string; confidence: number | null; date: string }
export interface Report extends ReportSummary { ticker: string; report: string; warnings: string[]; citations: Citation[]; checks: { kept: number; dropped: number } | null }
export type RunEvent =
  | { type: "step"; step: string }
  | { type: "facts"; company: string; price: number | null; currency: string | null; missing: string[] }
  | { type: "waiting" }
  | { type: "done"; report: { id: number } }
  | { type: "error"; message: string };
export interface Doc { id: number; filename: string; company: string; ticker: string | null; report_type: string; upload_date: string; processed: boolean }
export interface Answer { found: boolean; answer: string; citations: Citation[]; unverified: string[] }
export interface Health { database: boolean; database_kind: string; ai_key: boolean; ai_model: string; embedding_model: string; sec_import: boolean }

export const api = {
  health: () => request<Health>("/health"),
  market: {
    company: (ticker: string) => request<Company>(`/market/${enc(ticker)}`),
    price: (ticker: string) => request<Price>(`/market/${enc(ticker)}/price`),
    history: (ticker: string, period: string, interval: string) => request<Bar[]>(`/market/${enc(ticker)}/history?period=${period}&interval=${interval}&native=true`),
    movers: (region: "us" | "in") => request<Movers>(`/market/movers?region=${region}`),
    search: (q: string, signal?: AbortSignal) => request<SearchResult[]>(`/market/search?q=${enc(q)}`, { signal }),
    rupee: () => request<{ usd: number }>("/market/fx/INR"),
  },
  watchlist: {
    list: () => request<WatchItem[]>("/watchlist/"),
    add: (ticker: string) => send<WatchItem>("POST", `/watchlist/${enc(ticker)}`),
    alerts: (ticker: string, alerts: Omit<WatchItem, "ticker">) => send<WatchItem>("PUT", `/watchlist/${enc(ticker)}`, alerts),
    remove: (ticker: string) => send<null>("DELETE", `/watchlist/${enc(ticker)}`),
  },
  portfolio: {
    list: () => request<Portfolio[]>("/portfolio/"),
    create: (name: string, initial_balance: number) => send<Portfolio>("POST", "/portfolio/", { name, initial_balance }),
    delete: (id: number) => send<null>("DELETE", `/portfolio/${id}`),
    performance: (id: number) => request<Performance>(`/portfolio/${id}/performance`),
    history: (id: number) => request<{ date: string; value: number }[]>(`/portfolio/${id}/history`),
    risk: (id: number) => request<Risk>(`/portfolio/${id}/risk`),
    optimize: (id: number, strategy: string) => request<Optimization>(`/portfolio/${id}/optimize?strategy=${strategy}`),
    backtest: (id: number, strategy: string, years: number) => request<Backtest>(`/portfolio/${id}/backtest?strategy=${strategy}&years=${years}`),
  },
  trading: {
    trade: (side: "buy" | "sell", portfolio_id: number, ticker: string, quantity: number) => send<unknown>("POST", `/trading/${side}`, { portfolio_id, ticker, quantity }),
    history: (id: number) => request<Trade[]>(`/trading/history/${id}`),
  },
  reports: {
    recent: (ticker?: string) => request<ReportSummary[]>(`/analysis/reports/recent${ticker ? `?ticker=${enc(ticker)}` : ""}`),
    get: (id: string) => request<Report>(`/analysis/reports/${enc(id)}`),
    start: (ticker: string, query: string, portfolio_id: number | null) => send<{ run_id: string }>("POST", "/analysis/runs", { ticker, query, portfolio_id }),
    /** Read a run's progress as it happens. The server replays earlier steps, so this also works after a reload. */
    async follow(runId: string, onEvent: (event: RunEvent) => void, signal: AbortSignal) {
      const response = await fetch(`${API_BASE}/analysis/runs/${enc(runId)}`, { signal });
      if (!response.ok || !response.body) throw new ApiError((await response.json().catch(() => null))?.message || "This run could not be followed.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const line of lines) onEvent(JSON.parse(line));
      }
    },
  },
  documents: {
    list: () => request<Doc[]>("/documents/"),
    upload: (file: File, company: string, ticker: string, report_type: string) => {
      const body = new FormData();
      Object.entries({ file, company, ticker, report_type }).forEach(([name, value]) => body.append(name, value));
      return request<{ id: number; filename: string }>("/documents/upload", { method: "POST", body });
    },
    importFiling: (ticker: string) => send<{ id: number; filename: string }>("POST", "/documents/import", { ticker }),
    ask: (question: string, document_id: number | null) => send<Answer>("POST", "/documents/ask", { question, document_id }),
    delete: (id: number) => send<null>("DELETE", `/documents/${id}`),
    fileUrl: (id: number, page?: number) => `${API_BASE}/documents/${id}/file${page ? `#page=${page}` : ""}`,
  },
};
