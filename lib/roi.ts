/**
 * Project ROI maths. Pure functions, no AI and no database: every figure is calculated
 * here from stored records and the user's visible assumptions. All amounts are NZD excl. GST.
 *
 * Cost layers (never double counted):
 *  - actual:    confirmed project invoices + manual costs marked "actual"
 *  - committed: manual costs marked "committed" (signed, not yet invoiced)
 *  - pending:   invoices still waiting for review + manual "pending" claims
 *               + variations found in documents that aren't recorded as a cost yet
 *  - forecast:  manual "forecast" costs + estimate to complete the budgeted work + contingency
 *
 * The project budget covers the work that is invoiced through BuildMate. Manual cost
 * items are costs outside that budget (land, finance, marketing, legal…).
 */

export type CostStatus = "actual" | "committed" | "pending" | "forecast";
export type ScenarioKey = "optimistic" | "base" | "pessimistic";
export type ScenarioAssumptions = { price_change_pct: number; cost_change_pct: number; delay_months: number };
export type Scenarios = Record<ScenarioKey, ScenarioAssumptions>;

export const SCENARIO_KEYS: ScenarioKey[] = ["optimistic", "base", "pessimistic"];
export const DEFAULT_SCENARIOS: Scenarios = {
  optimistic: { price_change_pct: 5, cost_change_pct: -5, delay_months: 0 },
  base: { price_change_pct: 0, cost_change_pct: 0, delay_months: 0 },
  pessimistic: { price_change_pct: -10, cost_change_pct: 10, delay_months: 6 },
};

export type RoiInput = {
  budget: number;
  contractValue: number;
  completionPercent: number;
  invoicedExcl: number;          // confirmed invoices on this project, excl. GST
  draftInvoicesExcl: number;     // invoices assigned to the project but not yet confirmed
  costItems: { category: string; description: string; amount: number; status: CostStatus }[];
  pendingVariations: { id: string; title: string; amount: number }[];
  revenueItems: { label: string; quantity: number; price_base: number; price_conservative: number | null; price_optimistic: number | null; weekly_rent: number | null }[];
  contingencyPercent: number;
  monthlyHoldingCost: number;
  equityInvested: number | null;
  scenarios: Scenarios;
};

export type ScenarioResult = {
  key: ScenarioKey; assumptions: ScenarioAssumptions;
  revenue: number; cost: number; profit: number; roi: number | null; margin: number | null;
  vsBase: number;  // profit difference compared with the base scenario
};

export type RoiResult = {
  costs: Record<CostStatus, number>;
  costTotal: number;               // before scenario adjustments
  estimateToComplete: number;
  contingency: number;
  eacMethod: "budget" | "spend_trend" | "actual_only" | "complete";
  forecastFinalBudgetedCost: number; // expected final cost of the invoiced (budgeted) work
  revenueBasis: "units" | "contract" | "none";
  revenue: number;                 // base scenario
  totalCost: number;               // base scenario
  profit: number;
  roi: number | null;
  margin: number | null;
  budgetVariance: number | null;   // forecast final budgeted cost − budget (positive = overrun)
  remainingBudget: number | null;
  returnOnEquity: number | null;
  annualRent: number;
  grossYield: number | null;
  scenarios: ScenarioResult[];
  missing: string[];               // information needed for a reliable forecast
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function calculateRoi(i: RoiInput): RoiResult {
  const sumBy = (s: CostStatus) => i.costItems.filter((c) => c.status === s).reduce((t, c) => t + c.amount, 0);
  const variations = i.pendingVariations.reduce((t, v) => t + v.amount, 0);
  const completion = Math.max(0, Math.min(100, i.completionPercent));

  // Expected final cost of the budgeted (invoiced) work.
  const spent = i.invoicedExcl + i.draftInvoicesExcl;
  const trend = completion >= 10 && completion < 100 ? i.invoicedExcl / (completion / 100) : null;
  let eac: number; let eacMethod: RoiResult["eacMethod"];
  if (completion >= 100) { eac = spent; eacMethod = "complete"; }
  else if (i.budget > 0) {
    const byBudget = Math.max(i.budget, spent);
    if (trend !== null && trend > byBudget) { eac = trend; eacMethod = "spend_trend"; }
    else { eac = byBudget; eacMethod = "budget"; }
  } else if (trend !== null) { eac = Math.max(trend, spent); eacMethod = "spend_trend"; }
  else { eac = spent; eacMethod = "actual_only"; }
  const etc = Math.max(0, eac - spent);
  const contingency = etc * (Math.max(0, i.contingencyPercent) / 100);

  const costs: Record<CostStatus, number> = {
    actual: r2(i.invoicedExcl + sumBy("actual")),
    committed: r2(sumBy("committed")),
    pending: r2(i.draftInvoicesExcl + sumBy("pending") + variations),
    forecast: r2(sumBy("forecast") + etc + contingency),
  };
  const costTotal = r2(costs.actual + costs.committed + costs.pending + costs.forecast);

  const revenueBasis: RoiResult["revenueBasis"] = i.revenueItems.length ? "units" : i.contractValue > 0 ? "contract" : "none";
  const annualRent = r2(i.revenueItems.reduce((t, u) => t + u.quantity * (u.weekly_rent ?? 0) * 52, 0));

  const scenarioRevenue = (key: ScenarioKey, a: ScenarioAssumptions) => {
    if (revenueBasis === "contract") return i.contractValue; // agreed contract price doesn't move with the market
    if (revenueBasis === "none") return 0;
    return i.revenueItems.reduce((t, u) => {
      const own = key === "optimistic" ? u.price_optimistic : key === "pessimistic" ? u.price_conservative : null;
      const price = own ?? u.price_base * (1 + a.price_change_pct / 100);
      return t + u.quantity * price;
    }, 0);
  };
  const remaining = costs.committed + costs.pending + costs.forecast;
  const raw = SCENARIO_KEYS.map((key) => {
    const a = i.scenarios[key] ?? DEFAULT_SCENARIOS[key];
    const revenue = r2(scenarioRevenue(key, a));
    const cost = r2(costs.actual + remaining * (1 + a.cost_change_pct / 100) + Math.max(0, a.delay_months) * i.monthlyHoldingCost);
    const profit = r2(revenue - cost);
    return { key, assumptions: a, revenue, cost, profit, roi: pct(profit, cost), margin: pct(profit, revenue), vsBase: 0 };
  });
  const base = raw.find((s) => s.key === "base")!;
  const scenarios = raw.map((s) => ({ ...s, vsBase: r2(s.profit - base.profit) }));

  const missing: string[] = [];
  if (i.budget <= 0) missing.push("Project budget — needed to forecast the final cost and budget overrun.");
  if (revenueBasis === "none") missing.push("Expected revenue — add the units for sale (or a contract value).");
  if (completion < 10 && completion < 100) missing.push("Construction progress — post progress updates so spending can be compared with work done.");
  if (!i.costItems.some((c) => c.category === "land") && revenueBasis === "units") missing.push("Land cost — add it as a cost item if the company bought the land.");
  if (i.monthlyHoldingCost <= 0) missing.push("Monthly holding / finance cost — needed to price delays in the scenarios.");
  if (i.equityInvested == null) missing.push("Equity invested — needed for return on equity.");

  return {
    costs, costTotal, estimateToComplete: r2(etc), contingency: r2(contingency), eacMethod,
    forecastFinalBudgetedCost: r2(eac), revenueBasis,
    revenue: base.revenue, totalCost: base.cost, profit: base.profit, roi: base.roi, margin: base.margin,
    budgetVariance: i.budget > 0 ? r2(eac - i.budget) : null,
    remainingBudget: i.budget > 0 ? r2(i.budget - i.invoicedExcl) : null,
    returnOnEquity: i.equityInvested && i.equityInvested > 0 ? pct(base.profit, i.equityInvested) : null,
    annualRent, grossYield: annualRent > 0 ? pct(annualRent, base.cost) : null,
    scenarios, missing,
  };
}

/** Conservative / base / optimistic price from comparable sales: 25th percentile, median, 75th percentile. */
export function compPriceRange(prices: number[]): { conservative: number; base: number; optimistic: number; n: number } | null {
  const p = prices.filter((x) => x > 0).sort((a, b) => a - b);
  if (p.length === 0) return null;
  const q = (f: number) => {
    const idx = (p.length - 1) * f; const lo = Math.floor(idx); const hi = Math.ceil(idx);
    return Math.round(p[lo] + (p[hi] - p[lo]) * (idx - lo));
  };
  return { conservative: q(0.25), base: q(0.5), optimistic: q(0.75), n: p.length };
}

/** Make stored scenario JSON safe to use (missing keys → defaults, numbers clamped). */
export function normalizeScenarios(v: unknown): Scenarios {
  const src = (v && typeof v === "object" ? v : {}) as Record<string, Partial<ScenarioAssumptions>>;
  const n = (x: unknown, d: number, lo: number, hi: number) => { const k = Number(x); return Number.isFinite(k) ? Math.max(lo, Math.min(hi, k)) : d; };
  const out = {} as Scenarios;
  for (const key of SCENARIO_KEYS) {
    const d = DEFAULT_SCENARIOS[key]; const s = src[key] ?? {};
    out[key] = {
      price_change_pct: n(s.price_change_pct, d.price_change_pct, -90, 200),
      cost_change_pct: n(s.cost_change_pct, d.cost_change_pct, -90, 200),
      delay_months: n(s.delay_months, d.delay_months, 0, 120),
    };
  }
  return out;
}
