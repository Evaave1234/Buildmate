// Unit tests for the ROI calculator and rule-based risk detection.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateRoi, compPriceRange, normalizeScenarios, DEFAULT_SCENARIOS, type RoiInput } from "../lib/roi.ts";
import { detectRisks, severityOf, type RuleInput } from "../lib/risk/rules.ts";

// A 9-townhouse development, 40% built.
const dev: RoiInput = {
  budget: 3_000_000, contractValue: 0, completionPercent: 40,
  invoicedExcl: 1_000_000, draftInvoicesExcl: 50_000,
  costItems: [
    { category: "land", description: "Land purchase", amount: 2_000_000, status: "actual" },
    { category: "finance", description: "Interest to completion", amount: 300_000, status: "forecast" },
    { category: "marketing", description: "Agent commission", amount: 200_000, status: "committed" },
  ],
  pendingVariations: [{ id: "v1", title: "Retaining wall", amount: 40_000 }],
  revenueItems: [
    { label: "Townhouse A", quantity: 4, price_base: 850_000, price_conservative: 800_000, price_optimistic: 900_000, weekly_rent: null },
    { label: "Townhouse B", quantity: 3, price_base: 920_000, price_conservative: null, price_optimistic: null, weekly_rent: null },
    { label: "Townhouse C", quantity: 2, price_base: 980_000, price_conservative: null, price_optimistic: null, weekly_rent: null },
  ],
  contingencyPercent: 5, monthlyHoldingCost: 25_000, equityInvested: 1_500_000,
  scenarios: DEFAULT_SCENARIOS,
};

test("GDV adds each unit type at its own price", () => {
  const r = calculateRoi(dev);
  assert.equal(r.revenueBasis, "units");
  assert.equal(r.revenue, 4 * 850_000 + 3 * 920_000 + 2 * 980_000); // 8,120,000
});

test("cost layers: actual / committed / pending / forecast, no double counting", () => {
  const r = calculateRoi(dev);
  // budget 3.0m > trend (1.0m / 40% = 2.5m) → budget method; ETC = 3.0m − 1.0m − 0.05m drafts = 1.95m
  assert.equal(r.eacMethod, "budget");
  assert.equal(r.estimateToComplete, 1_950_000);
  assert.equal(r.contingency, 97_500);
  assert.deepEqual(r.costs, { actual: 3_000_000, committed: 200_000, pending: 90_000, forecast: 300_000 + 1_950_000 + 97_500 });
  assert.equal(r.totalCost, 5_637_500);
  assert.equal(r.profit, 8_120_000 - 5_637_500);
  assert.equal(r.roi, Math.round((2_482_500 / 5_637_500) * 1000) / 10);
  assert.equal(r.margin, Math.round((2_482_500 / 8_120_000) * 1000) / 10);
  assert.equal(r.budgetVariance, 0);
  assert.equal(r.remainingBudget, 2_000_000);
  assert.equal(r.returnOnEquity, Math.round((2_482_500 / 1_500_000) * 1000) / 10);
});

test("spend trend overrides the budget when spending runs ahead of progress", () => {
  const r = calculateRoi({ ...dev, invoicedExcl: 1_500_000, completionPercent: 40 }); // trend 3.75m > budget 3.0m
  assert.equal(r.eacMethod, "spend_trend");
  assert.equal(r.forecastFinalBudgetedCost, 3_750_000);
  assert.equal(r.budgetVariance, 750_000);
});

test("scenarios: own conservative/optimistic prices win, % applies to the rest, delay adds holding cost", () => {
  const r = calculateRoi(dev);
  const pess = r.scenarios.find((s) => s.key === "pessimistic")!;
  // A uses its conservative 800k; B and C get −10%
  assert.equal(pess.revenue, 4 * 800_000 + 3 * 920_000 * 0.9 + 2 * 980_000 * 0.9);
  const remaining = 200_000 + 90_000 + 2_347_500;
  assert.equal(pess.cost, Math.round((3_000_000 + remaining * 1.1 + 6 * 25_000) * 100) / 100);
  assert.equal(pess.vsBase, Math.round((pess.profit - r.profit) * 100) / 100);
  assert.equal(r.scenarios.find((s) => s.key === "base")!.vsBase, 0);
});

test("contract basis: revenue is the contract value and doesn't move with prices", () => {
  const r = calculateRoi({ ...dev, revenueItems: [], contractValue: 4_000_000, costItems: [] });
  assert.equal(r.revenueBasis, "contract");
  assert.ok(r.scenarios.every((s) => s.revenue === 4_000_000));
});

test("missing information is listed instead of guessed", () => {
  const r = calculateRoi({ ...dev, budget: 0, revenueItems: [], monthlyHoldingCost: 0, equityInvested: null, completionPercent: 0 });
  assert.equal(r.revenueBasis, "none");
  assert.equal(r.roi, -100);
  assert.ok(r.missing.some((m) => m.startsWith("Project budget")));
  assert.ok(r.missing.some((m) => m.startsWith("Expected revenue")));
  assert.equal(r.budgetVariance, null);
});

test("comparable price range uses quartiles", () => {
  assert.deepEqual(compPriceRange([800_000, 900_000, 850_000, 950_000, 1_000_000]), { conservative: 850_000, base: 900_000, optimistic: 950_000, n: 5 });
  assert.equal(compPriceRange([]), null);
});

test("scenario JSON is normalised", () => {
  const s = normalizeScenarios({ base: { price_change_pct: "3", delay_months: -4 } });
  assert.equal(s.base.price_change_pct, 3);
  assert.equal(s.base.delay_months, 0);
  assert.deepEqual(s.pessimistic, DEFAULT_SCENARIOS.pessimistic);
});

// ---------- Risk rules
const baseRule = (): RuleInput => ({
  today: "2026-12-03",
  project: { id: "p1", name: "9 Cantina Ave", budget: 100_000, contract_value: 150_000, completion_percent: 50, status: "in_progress", is_delayed: false, expected_completion_date: "2027-03-01" },
  roi: calculateRoi({ ...dev, budget: 100_000, contractValue: 150_000, invoicedExcl: 60_000, draftInvoicesExcl: 0, costItems: [], pendingVariations: [], revenueItems: [], completionPercent: 50 }),
  monthlyHoldingCost: 0,
  invoices: [
    { id: "i1", supplier: "Bunnings", number: "A1", date: "2026-11-01", due_date: "2026-11-20", subtotal: 30_000, total: 34_500, outstanding: 34_500, payment_status: "overdue", status: "confirmed" },
    { id: "i2", supplier: "PlaceMakers", number: "B7", date: "2026-11-10", due_date: "2026-12-20", subtotal: 30_000, total: 34_500, outstanding: 0, payment_status: "paid", status: "confirmed" },
  ],
  items: [], documents: [], recordedVariationIds: [], revenueItems: [], comps: [],
});

test("overdue invoices are flagged with the invoice as evidence", () => {
  const r = detectRisks(baseRule()).find((x) => x.fingerprint === "rule:overdue_invoices")!;
  assert.equal(r.kind, "existing");
  assert.deepEqual(r.evidence.map((e) => e.id), ["i1"]);
});

test("no budget overrun when within budget; overrun when over", () => {
  assert.ok(!detectRisks(baseRule()).some((x) => x.fingerprint === "rule:budget_overrun"));
  const x = baseRule(); x.project.budget = 50_000;
  const r = detectRisks(x).find((k) => k.fingerprint === "rule:budget_overrun")!;
  assert.equal(r.financial_impact, 10_000);
});

test("duplicates: same supplier and total within 60 days", () => {
  const x = baseRule(); x.invoices[1].supplier = "bunnings ";
  const d = detectRisks(x).filter((k) => k.fingerprint.startsWith("rule:duplicate:"));
  assert.equal(d.length, 1);
  assert.equal(d[0].fingerprint, "rule:duplicate:i1:i2");
});

test("variation not yet recorded becomes a contractual risk until recorded", () => {
  const x = baseRule();
  x.documents = [{ id: "d1", title: "VO 3 retaining wall", doc_type: "variation", deadline: null, actions: [], cost_impact: 12_000, cost_note: null, time_impact: null }];
  assert.ok(detectRisks(x).some((k) => k.fingerprint === "rule:variation:d1" && k.category === "contractual"));
  x.recordedVariationIds = ["d1"];
  assert.ok(!detectRisks(x).some((k) => k.fingerprint === "rule:variation:d1"));
});

test("overdue council response is an operational risk; due soon goes into the 30-day forecast", () => {
  const x = baseRule();
  x.documents = [
    { id: "d2", title: "Council RFI 5", doc_type: "council_rfi", deadline: "2026-11-25", actions: [{ text: "Send engineer calcs", done: false }], cost_impact: null, cost_note: null, time_impact: null },
    { id: "d3", title: "Site instruction 2", doc_type: "site_instruction", deadline: "2026-12-10", actions: [{ text: "Move downpipe" }], cost_impact: null, cost_note: null, time_impact: null },
  ];
  const r = detectRisks(x);
  assert.equal(r.find((k) => k.fingerprint === "rule:doc_overdue:d2")!.category, "operational");
  assert.equal(r.find((k) => k.fingerprint === "rule:doc_due:d3")!.horizon_days, 30);
});

test("expected price above comparable sales is a market risk", () => {
  const x = baseRule();
  x.revenueItems = [{ label: "Townhouse A", property_type: "Townhouse", quantity: 4, price_base: 1_000_000 }];
  x.comps = [800_000, 850_000, 900_000].map((price, k) => ({ id: `c${k}`, address: `${k} Test St`, property_type: "townhouse", price_kind: "sold", price }));
  const r = detectRisks(x).find((k) => k.category === "market")!;
  assert.equal(r.financial_impact, (1_000_000 - 850_000) * 4);
  assert.equal(r.evidence.length, 3);
});

test("severity is probability × impact", () => {
  assert.equal(severityOf("high", "high"), 9);
  assert.equal(severityOf("low", "medium"), 2);
});
