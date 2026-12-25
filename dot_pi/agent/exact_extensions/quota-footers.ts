// GLM Coding Plan quota in the footer status line, one status for all providers.
// "·" separates the fields of one provider, "│" separates the providers (the footer joins statuses with a bare space):
//   "GLM Pro · 5h: 16% ↻ 2h14m · 7d: 4% ↻ Mon 09:00 │ DeepSeek · ¥110.00 · $3.50 │ Σ 763,00 ₽"
// The Σ part is the total of every money balance converted to RUB at the CBR daily rates
// (https://cbr.ru/scripts/XML_daily.asp, no key, cached for 24h on disk).
// Cursor is `inFooter: false`: not fetched on a timer and never shown in the footer, only /cursor-usage reads it.
// Replacement for npm:pi-glm-usage (remove it: `pi remove npm:pi-glm-usage`).
// - never prints to the terminal: console.error from the old one garbled the TUI
// - never lets a timer callback reject: the old one could crash pi on a malformed response
// - GLM key comes from pi (ZAI_API_KEY or auth.json → zai.key) through the model registry
// - Cursor token comes from CURSOR_ACCESS_TOKEN, else the macOS Keychain item written by
//   `cursor-agent login` (the editor keeps its own copy in state.vscdb encrypted at rest)
// - backs off up to 5 min on errors, keeps the last good numbers marked as stale
// /glm-usage, /cursor-usage and /deepseek-usage refresh now and print the details.
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const MAX_BACKOFF_MS = 5 * 60_000;
const TIMEOUT_MS = 8_000;
const WARN_AT = 70; // percent used → warning color
const ERROR_AT = 90; // percent used → error color
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATUS_ID = "quota";
const FIELD = " · ";
const PROVIDER_SEP = " │ ";

type Theme = ExtensionContext["ui"]["theme"];

/** A money balance in some currency; the RUB total is computed from these. */
type Money = { currency: string; total: number };

/** One meter shown in the footer: how it is loaded and how it reads. */
type Provider<Q> = {
  command: string;
  label: string; // starts the footer line and the messages
  refreshMs: number;
  refreshOnSettle: boolean; // refresh when the agent finishes, the work has just spent the quota
  inFooter: boolean; // fetched on a timer and shown in the footer; otherwise only the command reads it
  noKeyMessage: string;
  /** Resolves to null when the machine has no credentials: the footer line stays hidden. Throws on any failure. */
  load(ctx: ExtensionContext): Promise<Q | null>;
  /** Money balances to include in the RUB total; providers without money (percent meters) omit it. */
  money?(q: Q): Money[];
  formatStatus(q: Q, stale: boolean, theme: Theme): string;
  formatDetails(q: Q): string;
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
/** Numbers only; some endpoints send them as strings. */
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") return Number.isFinite(Number(v)) ? Number(v) : null;
  return null;
};
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const pct = (n: number | null) => (n === null ? "?" : `${Math.floor(n)}%`);
const plain = (s: string) => s;
/** Colors one meter by how close it is to its limit; stale or unknown numbers stay unstyled. */
const colorFor =
  (n: number | null, stale: boolean, theme: Theme): ((s: string) => string) =>
    stale || n === null
      ? plain
      : n >= ERROR_AT
        ? (s) => theme.fg("error", s)
        : n >= WARN_AT
          ? (s) => theme.fg("warning", s)
          : plain;
const dimIfStale = (line: string, stale: boolean, theme: Theme): string => (stale ? theme.fg("dim", `${line} (stale)`) : line);
const pad2 = (n: number) => String(n).padStart(2, "0");

class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} from ${new URL(url).host}`);
  }
}

async function fetchJson(url: string, method: "GET" | "POST", headers: Record<string, string>, body?: string): Promise<unknown> {
  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new HttpError(res.status, url);
  return res.json();
}

function describe(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === "TimeoutError" || e.name === "AbortError") return `timeout after ${TIMEOUT_MS / 1000}s`;
  const code = (e.cause as { code?: string } | undefined)?.code;
  return code ? `${e.message} (${code})` : e.message;
}

/** Fetches one provider on a timer, single-flight. Never throws to the event loop; the owner repaints the footer. */
class Tracker<Q> {
  private ctx: ExtensionContext | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private queued = false;
  quota: Q | null = null; // last response that parsed
  error: string | null = null; // latest failure, shown in the footer when there is no `quota`
  private stale = false; // true when the latest fetch failed and `quota` is from an earlier one
  private delay: number;
  /** Called after every tick: the owner rebuilds the shared status line from all trackers. */
  onUpdate: (() => void) | null = null;

  constructor(readonly provider: Provider<Q>) {
    this.delay = provider.refreshMs;
  }

  /** session_start: forget the previous session's numbers, fetch, then keep refreshing on a timer. */
  start(ctx: ExtensionContext): void {
    this.stop();
    this.ctx = ctx;
    this.quota = null;
    this.error = null;
    this.stale = false;
    this.delay = this.provider.refreshMs;
    void this.run().then(() => this.arm(), () => this.arm());
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.ctx = null; // late completions of an in-flight tick render nothing
  }

  /** agent_settled and the command: refresh right after the work that spent the quota. */
  async refresh(ctx?: ExtensionContext): Promise<void> {
    if (ctx) this.ctx ??= ctx;
    if (this.ctx) await this.run();
  }

  /** This provider's part of the footer line, undefined when there is nothing to show. */
  line(theme: Theme): string | undefined {
    if (this.quota) return this.provider.formatStatus(this.quota, this.stale, theme);
    return this.error ? theme.fg("dim", `${this.provider.label} ✗ ${this.error}`) : undefined;
  }

  /** Money balances of the last good response; empty when there are none or the numbers are stale. */
  money(): Money[] {
    const q = this.quota;
    if (!q || this.stale || !this.provider.money) return [];
    try {
      return this.provider.money(q);
    } catch {
      return [];
    }
  }

  /** One fetch-and-render. Never rejects, so it is safe from timers and fire-and-forget handlers. */
  private async tick(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    try {
      const q = await this.provider.load(c);
      if (q === null) {
        this.quota = null;
        this.stale = false;
        this.error = null;
        this.delay = MAX_BACKOFF_MS; // credentials may appear after /login or cursor-agent login: check rarely
      } else {
        this.quota = q;
        this.stale = false;
        this.error = null;
        this.delay = this.provider.refreshMs;
      }
    } catch (e) {
      this.stale = true;
      this.error = describe(e);
      this.delay = Math.min(this.delay * 2, MAX_BACKOFF_MS);
    }
    try {
      this.onUpdate?.();
    } catch {
      // the repaint must not break the timer chain either
    }
  }

  /** Single-flight: concurrent requests coalesce into the running one plus at most one more. */
  private run(): Promise<void> {
    if (this.inFlight) {
      this.queued = true;
      return this.inFlight;
    }
    this.inFlight = (async () => {
      try {
        do {
          this.queued = false;
          await this.tick();
        } while (this.queued);
      } finally {
        this.inFlight = null;
      }
    })();
    return this.inFlight;
  }

  private arm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.ctx) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run().then(() => this.arm(), () => this.arm());
    }, this.delay);
  }
}

// ---------- GLM Coding Plan (z.ai) ----------

const GLM_API_URL = "https://api.z.ai/api/monitor/usage/quota/limit";

/** One quota window. `used`/`limit` are credits, `resetAt` is a unix ms timestamp. */
type Window = { used: number | null; limit: number | null; percent: number | null; resetAt: number | null };
type GlmQuota = { plan: string; fiveHour: Window | null; week: Window | null };

function parseWindow(raw: unknown): Window {
  const r = obj(raw);
  const used = num(r.currentValue);
  const limit = num(r.usage);
  const reported = num(r.percentage);
  const percent = reported ?? (used !== null && limit && limit > 0 ? (used / limit) * 100 : null);
  return { used, limit, percent, resetAt: num(r.nextResetTime) };
}

/** Validates the z.ai response; throws on anything unexpected so the caller keeps the last good quota. */
function parseGlmQuota(json: unknown): GlmQuota {
  const root = obj(json);
  if (root.code !== 200) throw new Error(`API code ${String(root.code ?? "?")}`);
  const data = obj(root.data);
  const limits = Array.isArray(data.limits) ? data.limits : null;
  if (!limits) throw new Error("unexpected response shape");
  // unit 3 = 5-hour window, unit 6 = weekly window; the type differs between plans (TOKENS_LIMIT / CREDIT_LIMIT)
  let fiveHour: Window | null = null;
  let week: Window | null = null;
  for (const raw of limits) {
    const unit = obj(raw).unit;
    if (unit === 3) fiveHour = parseWindow(raw);
    else if (unit === 6) week = parseWindow(raw);
  }
  if (!fiveHour && !week) throw new Error("no 5h/weekly windows in response");
  return { plan: typeof data.level === "string" ? data.level : "", fiveHour, week };
}

const fmtCount = (n: number): string =>
  n < 1000 ? `${n}` : n < 100_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `${Math.round(n / 1000)}k`;

const localClock = (at: number, withDay: boolean): string => {
  const d = new Date(at);
  return `${withDay ? `${WEEKDAYS[d.getDay()]} ` : ""}${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** 5h window: relative, it is always close. 7d window: local weekday and time, so the reset can be planned around. */
function fmtReset(at: number, weekly: boolean): string {
  const diff = at - Date.now();
  if (diff < 60_000) return "now";
  if (weekly) return localClock(at, true);
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  return h > 0 ? `${h}h${m}m` : `${m}m`;
}

/** Local month and day of a monthly cycle; `now` when it is less than a minute away. */
function fmtDate(at: number, withTime = false): string {
  if (at - Date.now() < 60_000) return "now";
  const d = new Date(at);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${withTime ? ` ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : ""}`;
}

const glm: Provider<GlmQuota> = {
  command: "glm-usage",
  label: "GLM",
  refreshMs: 60_000,
  refreshOnSettle: true,
  inFooter: true,
  noKeyMessage: "GLM quota: no Z.AI API key (ZAI_API_KEY or auth.json → zai.key)",
  async load(ctx) {
    const key = await ctx.modelRegistry.getApiKeyForProvider("zai");
    if (!key) return null;
    const json = await fetchJson(GLM_API_URL, "GET", { Authorization: `Bearer ${key}` });
    return parseGlmQuota(json);
  },
  formatStatus(q, stale, theme) {
    const parts = [`GLM${q.plan ? ` ${cap(q.plan)}` : ""}`];
    const windows: Array<[string, Window | null, boolean]> = [
      ["5h", q.fiveHour, false],
      ["7d", q.week, true],
    ];
    for (const [label, w, weekly] of windows) {
      if (!w) continue;
      parts.push(`${label}: ${colorFor(w.percent, stale, theme)(pct(w.percent))}${w.resetAt === null ? "" : ` ↻ ${fmtReset(w.resetAt, weekly)}`}`);
    }
    return dimIfStale(parts.join(FIELD), stale, theme);
  },
  formatDetails(q) {
    const parts = [`GLM${q.plan ? ` ${cap(q.plan)}` : ""}`];
    const windows: Array<[string, Window | null, boolean]> = [
      ["5h", q.fiveHour, false],
      ["7d", q.week, true],
    ];
    for (const [label, w, weekly] of windows) {
      if (!w) continue;
      const credits = w.used === null ? "" : `${fmtCount(w.used)}/${w.limit === null ? "?" : fmtCount(w.limit)} cr `;
      parts.push(`${label} ${credits}(${pct(w.percent)})${w.resetAt === null ? "" : ` ↻ ${localClock(w.resetAt, weekly)}`}`);
    }
    return parts.join(" · ");
  },
};

// ---------- DeepSeek ----------
// Documented endpoint: GET https://api.deepseek.com/user/balance → is_available + balance_infos[{currency: CNY|USD, total_balance, granted_balance, topped_up_balance}] (amounts as strings).
const DEEPSEEK_BALANCE_URL = "https://api.deepseek.com/user/balance";

type Currency = "USD" | "CNY" | string;
type Balance = { currency: Currency; total: number; granted: number | null; toppedUp: number | null };
type DeepSeekQuota = { available: boolean; balances: Balance[] };

/** Total below these marks the balance as low: [error, warning]; unknown currencies are never colored. */
const LOW_BALANCE: Record<string, [number, number]> = { USD: [1, 5], CNY: [7, 35] };
const currencySymbol = (c: Currency): string => (c === "USD" ? "$" : c === "CNY" ? "¥" : `${c} `);
const fmtMoney = (c: Currency, amount: number): string => `${currencySymbol(c)}${amount.toFixed(2)}`;

function parseDeepSeekBalance(json: unknown): DeepSeekQuota {
  const root = obj(json);
  const infos = Array.isArray(root.balance_infos) ? root.balance_infos : null;
  if (!infos) throw new Error("unexpected response shape");
  const balances: Balance[] = [];
  for (const raw of infos) {
    const r = obj(raw);
    const total = num(r.total_balance);
    const currency = typeof r.currency === "string" ? r.currency.toUpperCase() : null;
    if (total === null || !currency) throw new Error("unexpected balance entry");
    balances.push({ currency, total, granted: num(r.granted_balance), toppedUp: num(r.topped_up_balance) });
  }
  if (!balances.length) throw new Error("no balances in response");
  return { available: root.is_available !== false, balances };
}

/** Low money is bad news, so the colors are inverted compared to the percent meters; stale stays unstyled. */
const colorForBalance = (b: Balance, stale: boolean, theme: Theme): ((s: string) => string) => {
  const marks = LOW_BALANCE[b.currency];
  if (stale || !marks) return plain;
  return b.total <= marks[0] ? (s) => theme.fg("error", s) : b.total <= marks[1] ? (s) => theme.fg("warning", s) : plain;
};

const deepseek: Provider<DeepSeekQuota> = {
  money: (q) => q.balances.map((b) => ({ currency: b.currency, total: b.total })),
  command: "deepseek-usage",
  label: "DeepSeek",
  refreshMs: 5 * 60_000,
  refreshOnSettle: true, // pi turns spend the balance directly
  inFooter: true,
  noKeyMessage: "DeepSeek balance: no API key (DEEPSEEK_API_KEY or auth.json → deepseek.key)",
  async load(ctx) {
    const key = await ctx.modelRegistry.getApiKeyForProvider("deepseek");
    if (!key) return null;
    return parseDeepSeekBalance(await fetchJson(DEEPSEEK_BALANCE_URL, "GET", { Authorization: `Bearer ${key}` }));
  },
  formatStatus(q, stale, theme) {
    const parts = [`DeepSeek${q.available ? "" : " (insufficient)"}`];
    for (const b of q.balances) {
      parts.push(colorForBalance(b, stale, theme)(fmtMoney(b.currency, b.total)));
    }
    return dimIfStale(parts.join(FIELD), stale, theme);
  },
  formatDetails(q) {
    const parts = [`DeepSeek${q.available ? "" : " (balance insufficient for API calls)"}`];
    for (const b of q.balances) {
      const extra: string[] = [];
      if (b.granted !== null) extra.push(`granted ${fmtMoney(b.currency, b.granted)}`);
      if (b.toppedUp !== null) extra.push(`topped-up ${fmtMoney(b.currency, b.toppedUp)}`);
      parts.push(`${fmtMoney(b.currency, b.total)}${extra.length ? ` (${extra.join(", ")})` : ""}`);
    }
    return parts.join(" · ");
  },
};

// ---------- CBR daily rates → RUB total ----------
// Official CBR feed, no key: XML in windows-1251, one rate per day (Value / Nominal = RUB per 1 unit).
// The CBR publishes XML_daily.asp once per business day (~11:30 MSK), so the rates are fetched at most
// once per day and cached on disk: restarting pi does not touch cbr.ru at all.
const CBR_URL = "https://cbr.ru/scripts/XML_daily.asp";
const RATES_CACHE_PATH = join(homedir(), ".pi", "agent", "cache", "quota-footers-rates.json");
const RATES_TTL_MS = 24 * 60 * 60_000;
const RATES_RETRY_MS = 30 * 60_000;

type Rates = Map<string, number>; // currency code → RUB per 1 unit

/** Disk cache: `{ at, rates }`; anything unreadable or older than the TTL is ignored. */
function readRatesCache(): Rates | null {
  try {
    const raw = obj(JSON.parse(readFileSync(RATES_CACHE_PATH, "utf8")));
    const at = num(raw.at);
    const stored = obj(raw.rates);
    if (at === null || Date.now() - at >= RATES_TTL_MS) return null;
    const rates: Rates = new Map();
    for (const [code, value] of Object.entries(stored)) {
      const n = num(value);
      if (n !== null && n > 0) rates.set(code, n);
    }
    return rates.has("USD") && rates.has("CNY") ? rates : null;
  } catch {
    return null;
  }
}

function writeRatesCache(rates: Rates): void {
  try {
    mkdirSync(join(homedir(), ".pi", "agent", "cache"), { recursive: true });
    writeFileSync(RATES_CACHE_PATH, JSON.stringify({ at: Date.now(), rates: Object.fromEntries(rates) }));
  } catch {
    // a missing cache costs one extra request next session, not a failure
  }
}

/** Parses the CBR daily XML; throws when USD or CNY is missing so the caller keeps the previous rates. */
function parseCbrXml(xml: string): Rates {
  const rates: Rates = new Map([["RUB", 1]]);
  for (const m of xml.matchAll(/<Valute[^>]*>([\s\S]*?)<\/Valute>/g)) {
    const body = m[1]!;
    const code = /<CharCode>([^<]+)<\/CharCode>/.exec(body)?.[1]?.trim().toUpperCase();
    const nominal = num(/<Nominal>([^<]+)<\/Nominal>/.exec(body)?.[1]?.replace(",", "."));
    const value = num(/<Value>([^<]+)<\/Value>/.exec(body)?.[1]?.replace(",", "."));
    if (code && nominal && value) rates.set(code, value / nominal);
  }
  if (!rates.has("USD") || !rates.has("CNY")) throw new Error("CBR rates missing USD/CNY");
  return rates;
}

async function fetchRates(): Promise<Rates> {
  const res = await fetch(CBR_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new HttpError(res.status, CBR_URL);
  return parseCbrXml(new TextDecoder("windows-1251").decode(await res.arrayBuffer()));
}

/** Keeps the CBR rates fresh on its own timer; failures keep the last good rates and retry sooner. */
class RatesStore {
  private rates: Rates | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private active = false;
  private nextDelay = RATES_TTL_MS;
  onUpdate: (() => void) | null = null;

  start(): void {
    this.stop();
    this.active = true;
    const cached = readRatesCache();
    if (cached) {
      // fresh enough: no request at all, just re-check when the cache expires
      this.rates = cached;
      this.nextDelay = RATES_TTL_MS;
      this.arm();
      return;
    }
    void this.tick().finally(() => this.arm());
  }

  stop(): void {
    this.active = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Sum of all money balances in RUB, formatted, or undefined when there is nothing (or no rates) to show. */
  totalRub(balances: Money[]): string | undefined {
    const rates = this.rates;
    if (!rates) return undefined;
    let sum = 0;
    let count = 0;
    for (const b of balances) {
      const rate = rates.get(b.currency.toUpperCase());
      if (rate === undefined) continue; // a currency the CBR does not list is skipped, not fatal
      sum += b.total * rate;
      count++;
    }
    return count ? `Σ ${sum.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽` : undefined;
  }

  private tick(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = (async () => {
      try {
        this.rates = await fetchRates();
        writeRatesCache(this.rates);
        this.nextDelay = RATES_TTL_MS;
      } catch {
        this.nextDelay = RATES_RETRY_MS; // keep the previous rates; the total just stays on yesterday's numbers
      } finally {
        this.inFlight = null;
      }
      try {
        this.onUpdate?.();
      } catch {
        // the repaint must not break the timer chain either
      }
    })();
    return this.inFlight;
  }

  private arm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.active) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick().finally(() => this.arm());
    }, this.nextDelay);
  }
}

// ---------- Cursor ----------
// Undocumented dashboard API, read out of Cursor's own clients; may change without notice.
//   GET  https://cursor.com/api/usage-summary                          Cookie: WorkosCursorSessionToken=<jwt sub>::<jwt>
//   POST https://api2.cursor.sh/aiserver.v1.DashboardService/<Method>  Bearer <jwt>, Connect RPC, body {}
// The dashboard route comes first: one request, and it carries the membership type. The editor's RPC is the fallback.
const CURSOR_SUMMARY_URL = "https://cursor.com/api/usage-summary";
const CURSOR_RPC_URL = "https://api2.cursor.sh/aiserver.v1.DashboardService";
const CURSOR_KEYCHAIN_ITEM = "cursor-access-token"; // written by `cursor-agent login`

type CursorQuota = {
  plan: string; // membership (enterprise, pro, …) or plan name
  models: number | null; // percent of the included pool spent on Cursor's own models
  other: number | null; // percent of the included pool spent on other models
  total: number | null;
  resetAt: number | null; // end of the billing cycle, unix ms
  onDemand: { scope: "team" | "user"; used: number; limit: number } | null; // spend beyond the included pool, cents
};

const runFile = promisify(execFile);
let cursorTokenCache: { value: string; exp: number } | null = null;

function jwtClaims(token: string): Record<string, unknown> | null {
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  try {
    return obj(JSON.parse(Buffer.from(segments[1]!, "base64url").toString()));
  } catch {
    return null;
  }
}

/** CURSOR_ACCESS_TOKEN wins; otherwise the macOS Keychain item. Read once per session and again after a 401. */
async function cursorToken(): Promise<string | null> {
  if (!cursorTokenCache || cursorTokenCache.exp <= Date.now() + 60_000) {
    let value = process.env.CURSOR_ACCESS_TOKEN?.trim() || null;
    if (!value && process.platform === "darwin") {
      try {
        const args = ["find-generic-password", "-s", CURSOR_KEYCHAIN_ITEM, "-w"];
        const { stdout } = await runFile("security", args, { timeout: 5000, encoding: "utf8" });
        value = (stdout as string).trim() || null;
      } catch {
        value = null; // no item, locked keychain or a dismissed prompt
      }
    }
    if (!value) return null;
    const exp = num(jwtClaims(value)?.exp);
    cursorTokenCache = { value, exp: exp === null ? Infinity : exp * 1000 };
  }
  if (cursorTokenCache.exp <= Date.now()) throw new Error("login expired, run `cursor-agent login`");
  return cursorTokenCache.value;
}

function toMs(v: unknown): number | null {
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v); // Connect RPC: unix ms as a string
  const iso = typeof v === "string" ? Date.parse(v) : NaN; // dashboard: ISO timestamp
  return Number.isFinite(iso) ? iso : num(v);
}

const cents = (used: unknown, limit: unknown) => {
  const u = num(used);
  const l = num(limit);
  return u !== null && l !== null && l > 0 ? { used: u, limit: l } : null;
};

/** `autoPercentUsed` = Cursor's own models, `apiPercentUsed` = other models. */
function cursorFromSummary(json: unknown): CursorQuota | null {
  const j = obj(json);
  const plan = obj(obj(j.individualUsage).plan);
  const models = num(plan.autoPercentUsed);
  const other = num(plan.apiPercentUsed);
  if (models === null && other === null) return null;
  const scope = j.limitType === "team" ? "team" : "user";
  const onDemand = obj(obj(scope === "team" ? j.teamUsage : j.individualUsage).onDemand);
  const pool = cents(onDemand.used, onDemand.limit);
  return {
    plan: typeof j.membershipType === "string" ? j.membershipType : "",
    models,
    other,
    total: num(plan.totalPercentUsed),
    resetAt: toMs(j.billingCycleEnd),
    onDemand: pool ? { scope, ...pool } : null,
  };
}

function cursorFromRpc(usage: unknown, planInfo: unknown): CursorQuota | null {
  const u = obj(usage);
  const planUsage = obj(u.planUsage);
  const models = num(planUsage.autoPercentUsed);
  const other = num(planUsage.apiPercentUsed);
  if (models === null && other === null) return null;
  const spend = obj(u.spendLimitUsage);
  const scope = spend.limitType === "team" ? "team" : "user";
  const prefix = scope === "team" ? "pooled" : "individual";
  const pool = cents(spend[`${prefix}Used`], spend[`${prefix}Limit`]);
  const planName = obj(obj(planInfo).planInfo).planName;
  return {
    plan: typeof planName === "string" ? planName : "",
    models,
    other,
    total: num(planUsage.totalPercentUsed),
    resetAt: toMs(u.billingCycleEnd),
    onDemand: pool ? { scope, ...pool } : null,
  };
}

async function fetchCursorQuota(): Promise<CursorQuota | null> {
  const token = await cursorToken();
  if (!token) return null;
  const sub = jwtClaims(token)?.sub;
  let quota: CursorQuota | null = null;
  let firstError: unknown = null;
  if (typeof sub === "string") {
    const cookie = `WorkosCursorSessionToken=${encodeURIComponent(`${sub}::${token}`)}`;
    try {
      quota = cursorFromSummary(await fetchJson(CURSOR_SUMMARY_URL, "GET", { Cookie: cookie }));
    } catch (e) {
      firstError = e;
    }
  }
  if (!quota) {
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Connect-Protocol-Version": "1" };
    try {
      const [usage, planInfo] = await Promise.all([
        fetchJson(`${CURSOR_RPC_URL}/GetCurrentPeriodUsage`, "POST", headers, "{}"),
        fetchJson(`${CURSOR_RPC_URL}/GetPlanInfo`, "POST", headers, "{}"),
      ]);
      quota = cursorFromRpc(usage, planInfo);
    } catch (e) {
      firstError = firstError ?? e;
    }
  }
  if (!quota) throw firstError ?? new Error("no usage data in response");
  return quota;
}

const money = (amount: number) => `$${amount % 100 ? (amount / 100).toFixed(2) : amount / 100}`;

const cursor: Provider<CursorQuota> = {
  command: "cursor-usage",
  label: "Cursor",
  refreshMs: 5 * 60_000,
  refreshOnSettle: false, // pi turns do not spend the Cursor quota
  inFooter: false,
  noKeyMessage: "Cursor usage: no token (CURSOR_ACCESS_TOKEN or `cursor-agent login`)",
  async load() {
    try {
      return await fetchCursorQuota();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) cursorTokenCache = null; // the CLI may have logged in again since the token was read
      throw e;
    }
  },
  formatStatus(q, stale, theme) {
    const line = [
      `Cursor${q.plan ? ` ${cap(q.plan)}` : ""}`,
      `models: ${colorFor(q.models, stale, theme)(pct(q.models))}`,
      `other: ${colorFor(q.other, stale, theme)(pct(q.other))}${q.resetAt === null ? "" : ` ↻ ${fmtDate(q.resetAt)}`}`,
    ].join(FIELD);
    return dimIfStale(line, stale, theme);
  },
  formatDetails(q) {
    const parts = [
      `Cursor${q.plan ? ` ${cap(q.plan)}` : ""}`,
      `models ${pct(q.models)}`,
      `other ${pct(q.other)}`,
      `total ${pct(q.total)}`,
      ...(q.resetAt === null ? [] : [`↻ ${fmtDate(q.resetAt, true)}`]),
    ];
    if (q.onDemand) {
      const { scope, used, limit } = q.onDemand;
      parts.push(`${scope === "team" ? "team " : ""}on-demand ${money(used)}/${money(limit)} (${Math.floor((used / limit) * 100)}%)`);
    }
    return parts.join(" · ");
  },
};

export default function (pi: ExtensionAPI) {
  const glmTracker = new Tracker(glm);
  const deepseekTracker = new Tracker(deepseek);
  const cursorTracker = new Tracker(cursor);
  const trackers = [glmTracker, deepseekTracker, cursorTracker];
  const rates = new RatesStore();
  let ctx: ExtensionContext | null = null;

  /** One status line for every footer provider that has something to show; a provider with a broken formatter is skipped, not fatal. */
  const paint = (): void => {
    const c = ctx;
    if (!c) return;
    const parts: string[] = [];
    for (const t of trackers) {
      if (!t.provider.inFooter) continue;
      try {
        const line = t.line(c.ui.theme);
        if (line) parts.push(line);
      } catch {
        // a missing part beats a broken footer
      }
    }
    try {
      const money = trackers.filter((t) => t.provider.inFooter).flatMap((t) => t.money());
      const total = rates.totalRub(money);
      if (total) parts.push(total);
    } catch {
      // the total is a bonus: never let it break the footer
    }
    try {
      c.ui.setStatus(STATUS_ID, parts.length ? parts.join(PROVIDER_SEP) : undefined);
    } catch {
      // the footer is gone already
    }
  };
  for (const t of trackers) t.onUpdate = paint;
  rates.onUpdate = paint;

  pi.on("session_start", (_event, c) => {
    if (!c.hasUI) return; // print/json modes: no footer to fill
    ctx = c;
    for (const t of trackers) if (t.provider.inFooter) t.start(c);
    rates.start();
  });

  // final idle signal: refresh right after the work that spent the quota
  pi.on("agent_settled", () => {
    for (const t of trackers) if (t.provider.refreshOnSettle) void t.refresh();
  });

  pi.on("session_shutdown", () => {
    for (const t of trackers) t.stop();
    rates.stop();
    ctx = null;
  });

  pi.registerCommand(glm.command, command(glmTracker));
  pi.registerCommand(deepseek.command, command(deepseekTracker));
  pi.registerCommand(cursor.command, command(cursorTracker));
}

/** /glm-usage, /cursor-usage: refresh now, then show the numbers or the reason there are none. */
function command<Q>(t: Tracker<Q>) {
  return {
    description: `Refresh ${t.provider.label} quota and show the details`,
    handler: async (_args: string, ctx: ExtensionContext) => {
      if (!ctx.hasUI) return;
      await t.refresh(ctx);
      if (t.error) return ctx.ui.notify(`${t.provider.label} quota: ${t.error}`, "warning");
      ctx.ui.notify(t.quota ? t.provider.formatDetails(t.quota) : t.provider.noKeyMessage, "info");
    },
  };
}
