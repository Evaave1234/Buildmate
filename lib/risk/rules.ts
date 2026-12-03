/**
 * Rule-based risk detection. Pure functions over data BuildMate already stores
 * (invoices, payments, extracted documents, progress, ROI inputs). No AI, so it is free
 * and runs every time the Risk page opens. Each finding cites the records behind it.
 */
import type { RoiResult } from "../roi.ts";

export type Level = "low" | "medium" | "high";
export type RiskCategory = "financial" | "contractual" | "procurement" | "operational" | "market";
export type RiskKind = "existing" | "emerging" | "predicted";
export type Evidence = { label: string; type: "invoice" | "document" | "project" | "comp"; id: string };

export type RiskDraft = {
  fingerprint: string; category: RiskCategory; kind: RiskKind; title: string; description: string;
  evidence: Evidence[]; root_cause: string | null; probability: Level; impact: Level;
  financial_impact: number | null; financial_note: string | null; recommended_action: string;
  horizon_days: 30 | 60 | 90 | null;
};

export type RuleInput = {
  today: string; // YYYY-MM-DD
  project: { id: string; name: string; budget: number; contract_value: number; completion_percent: number; status: string;
    is_delayed: boolean; expected_completion_date: string | null };
  roi: RoiResult;
  monthlyHoldingCost: number;
  invoices: { id: string; supplier: string; number: string | null; date: string | null; due_date: string | null;
    subtotal: number; total: number; outstanding: number; payment_status: string; status: "draft" | "confirmed" }[];
  items: { invoice_id: string; supplier: string; description: string; unit_price: number | null; quantity: number | null; date: string | null }[];
  documents: { id: string; title: string; doc_type: string | null; deadline: string | null;
    actions: { text: string; done?: boolean }[]; cost_impact: number | null; cost_note: string | null; time_impact: string | null }[];
  recordedVariationIds: string[];
  revenueItems: { label: string; property_type: string | null; quantity: number; price_base: number }[];
  comps: { id: string; address: string; property_type: string | null; price_kind: string; price: number }[];
};

const LEVEL = { low: 1, medium: 2, high: 3 } as const;
export const severityOf = (p: Level, i: Level) => LEVEL[p] * LEVEL[i];

const nzd = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 });
const $ = (n: number) => nzd.format(Math.round(n));
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const horizonFor = (daysAway: number | null): 30 | 60 | 90 => (daysAway !== null && daysAway <= 30 ? 30 : daysAway !== null && daysAway <= 60 ? 60 : 90);
const invLabel = (i: { supplier: string; number: string | null }) => `${i.supplier}${i.number ? ` #${i.number}` : ""}`;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const hash = (s: string) => { let h = 0; for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) | 0; return (h >>> 0).toString(36); };

export function detectRisks(x: RuleInput): RiskDraft[] {
  const out: RiskDraft[] = [];
  const p = x.project;
  const projectEv: Evidence = { label: p.name, type: "project", id: p.id };
  const confirmed = x.invoices.filter((i) => i.status === "confirmed");
  const invoicedExcl = confirmed.reduce((t, i) => t + i.subtotal, 0);
  const daysToCompletion = p.expected_completion_date ? days(x.today, p.expected_completion_date) : null;

  // ---------- Financial
  if (p.budget > 0 && invoicedExcl > p.budget) {
    const over = invoicedExcl - p.budget;
    out.push({
      fingerprint: "rule:budget_overrun", category: "financial", kind: "existing",
      title: "Spending is already over the approved budget",
      description: `Confirmed invoices total ${$(invoicedExcl)} excl. GST against a budget of ${$(p.budget)} — ${$(over)} over (${Math.round((over / p.budget) * 100)}%).`,
      evidence: [projectEv, ...topBy(confirmed, (i) => i.subtotal, 3).map((i) => ({ label: `${invLabel(i)} · ${$(i.subtotal)}`, type: "invoice" as const, id: i.id }))],
      root_cause: "Costs recorded so far exceed the project budget.", probability: "high", impact: over / p.budget > 0.1 ? "high" : "medium",
      financial_impact: over, financial_note: "Amount already spent above budget (excl. GST).",
      recommended_action: "Review the largest invoices, confirm which costs can be claimed from the client as variations, and re-approve a revised budget.",
      horizon_days: null,
    });
  } else if (x.roi.eacMethod === "spend_trend" && (x.roi.budgetVariance ?? 0) > 0 && p.budget > 0) {
    const v = x.roi.budgetVariance!;
    out.push({
      fingerprint: "rule:forecast_overrun", category: "financial", kind: "predicted",
      title: "Spending rate points to a budget overrun",
      description: `${$(invoicedExcl)} has been spent at ${p.completion_percent}% complete. At this rate the budgeted work would cost about ${$(x.roi.forecastFinalBudgetedCost)} — ${$(v)} over the ${$(p.budget)} budget. This is a projection, not a confirmed overrun.`,
      evidence: [projectEv], root_cause: "Spending is running ahead of construction progress.",
      probability: v / p.budget > 0.15 ? "high" : "medium", impact: v / p.budget > 0.1 ? "high" : "medium",
      financial_impact: v, financial_note: "Projected: spend to date ÷ % complete, minus budget.",
      recommended_action: "Check that the completion % is up to date. If it is, compare remaining quotes against the remaining budget and agree savings or variations now.",
      horizon_days: horizonFor(daysToCompletion),
    });
  }

  if (x.roi.revenueBasis !== "none" && x.roi.profit < 0) {
    const already = x.roi.costs.actual > x.roi.revenue;
    out.push({
      fingerprint: "rule:forecast_loss", category: "financial", kind: already ? "existing" : "predicted",
      title: already ? "Costs already exceed the expected revenue" : "Project is forecast to make a loss",
      description: `Base forecast: revenue ${$(x.roi.revenue)} vs total cost ${$(x.roi.totalCost)} (excl. GST) — a loss of ${$(-x.roi.profit)}.${already ? "" : " This depends on the cost and price assumptions on the Project ROI page."}`,
      evidence: [projectEv], root_cause: x.roi.revenueBasis === "contract" ? "Costs are higher than the contract value." : "Forecast costs are higher than expected sale prices.",
      probability: already ? "high" : "medium", impact: "high", financial_impact: -x.roi.profit, financial_note: "Forecast loss on the base scenario.",
      recommended_action: "Review the cost forecast and revenue assumptions on the Project ROI page; look for claimable variations and cost savings before more money is committed.",
      horizon_days: already ? null : horizonFor(daysToCompletion),
    });
  }

  const overdue = confirmed.filter((i) => i.payment_status === "overdue" && i.outstanding > 0);
  if (overdue.length) {
    const amt = overdue.reduce((t, i) => t + i.outstanding, 0);
    out.push({
      fingerprint: "rule:overdue_invoices", category: "financial", kind: "existing",
      title: `${overdue.length} supplier invoice(s) overdue`,
      description: `${$(amt)} (incl. GST) is past its due date. Late payment can stop supply, add late fees and damage supplier terms.`,
      evidence: topBy(overdue, (i) => i.outstanding, 5).map((i) => ({ label: `${invLabel(i)} · due ${i.due_date} · ${$(i.outstanding)}`, type: "invoice" as const, id: i.id })),
      root_cause: "Invoices not paid by their due date.", probability: "high", impact: amt > 10_000 ? "medium" : "low",
      financial_impact: null, financial_note: `${$(amt)} overdue (amount owed, not a loss).`,
      recommended_action: "Pay or agree a payment date with each supplier this week.", horizon_days: null,
    });
  }

  const soon = confirmed.filter((i) => i.payment_status !== "overdue" && i.outstanding > 0 && i.due_date && i.due_date >= x.today && i.due_date <= addDays(x.today, 30));
  const soonAmt = soon.reduce((t, i) => t + i.outstanding, 0);
  if (soon.length && soonAmt >= Math.max(5_000, p.budget * 0.05)) {
    out.push({
      fingerprint: "rule:cash_due_30", category: "financial", kind: "predicted",
      title: "Large supplier payments due in the next 30 days",
      description: `${soon.length} invoice(s) totalling ${$(soonAmt)} (incl. GST) fall due within 30 days. Make sure funds or a progress claim cover them.`,
      evidence: topBy(soon, (i) => i.outstanding, 5).map((i) => ({ label: `${invLabel(i)} · due ${i.due_date} · ${$(i.outstanding)}`, type: "invoice" as const, id: i.id })),
      root_cause: "Upcoming payment obligations.", probability: "medium", impact: "medium",
      financial_impact: null, financial_note: `${$(soonAmt)} due (cash flow, not a loss).`,
      recommended_action: "Check the bank balance against these due dates and send any progress claim to the client in time.", horizon_days: 30,
    });
  }

  // Possible duplicates: same supplier, same total, within 60 days, different invoice record.
  const seen = new Set<string>();
  for (let a = 0; a < confirmed.length; a++) for (let b = a + 1; b < confirmed.length; b++) {
    const A = confirmed[a], B = confirmed[b];
    if (norm(A.supplier) !== norm(B.supplier) || Math.abs(A.total - B.total) > 0.01 || A.total <= 0) continue;
    if (A.date && B.date && Math.abs(days(A.date, B.date)) > 60) continue;
    const key = [A.id, B.id].sort().join(":");
    if (seen.has(key)) continue; seen.add(key);
    out.push({
      fingerprint: `rule:duplicate:${key}`, category: "financial", kind: "existing",
      title: `Possible duplicate invoice from ${A.supplier}`,
      description: `Two confirmed invoices from ${A.supplier} have the same total of ${$(A.total)} within 60 days (${A.number ?? "no number"} and ${B.number ?? "no number"}).`,
      evidence: [A, B].map((i) => ({ label: `${invLabel(i)} · ${i.date ?? "no date"} · ${$(i.total)}`, type: "invoice" as const, id: i.id })),
      root_cause: "Same amount billed twice, or a repeat charge that needs checking.", probability: "medium", impact: A.total > 5_000 ? "medium" : "low",
      financial_impact: A.total, financial_note: "Overpayment if it is a duplicate (incl. GST).",
      recommended_action: "Compare the two invoices; if it is a duplicate, ask the supplier for a credit note before paying.", horizon_days: null,
    });
    if (out.length > 40) break;
  }

  const drafts = x.invoices.filter((i) => i.status === "draft");
  if (drafts.length) {
    const amt = drafts.reduce((t, i) => t + i.subtotal, 0);
    out.push({
      fingerprint: "rule:unconfirmed_invoices", category: "financial", kind: "emerging",
      title: `${drafts.length} invoice(s) waiting for review`,
      description: `${$(amt)} excl. GST is not yet in this project's confirmed costs, so reports understate spending until they're confirmed.`,
      evidence: drafts.slice(0, 5).map((i) => ({ label: `${invLabel(i)} · ${$(i.subtotal)}`, type: "invoice" as const, id: i.id })),
      root_cause: "Uploaded invoices not yet reviewed.", probability: "high", impact: "low",
      financial_impact: null, financial_note: "Counted as pending costs in the ROI forecast.",
      recommended_action: "Review and confirm these invoices.", horizon_days: null,
    });
  }

  // Spending spike: last full month vs the average of up to 3 months before it.
  const byMonth = new Map<string, number>();
  for (const i of confirmed) if (i.date) byMonth.set(i.date.slice(0, 7), (byMonth.get(i.date.slice(0, 7)) ?? 0) + i.subtotal);
  const thisMonth = x.today.slice(0, 7);
  const months = [...byMonth.keys()].filter((m) => m < thisMonth).sort();
  if (months.length >= 2) {
    const last = months[months.length - 1];
    const prev = months.slice(-4, -1);
    const avg = prev.reduce((t, m) => t + (byMonth.get(m) ?? 0), 0) / prev.length;
    const cur = byMonth.get(last) ?? 0;
    if (avg > 0 && cur > avg * 1.75 && cur - avg > 5_000) {
      out.push({
        fingerprint: `rule:spend_spike:${last}`, category: "financial", kind: "emerging",
        title: `Spending jumped in ${last}`,
        description: `${$(cur)} excl. GST was invoiced in ${last}, ${(cur / avg).toFixed(1)}× the average of the previous ${prev.length} month(s) (${$(avg)}).`,
        evidence: topBy(confirmed.filter((i) => i.date?.startsWith(last)), (i) => i.subtotal, 5).map((i) => ({ label: `${invLabel(i)} · ${$(i.subtotal)}`, type: "invoice" as const, id: i.id })),
        root_cause: "Unusually high costs in one month — could be planned (a big stage) or unexpected extra work.", probability: "medium", impact: "medium",
        financial_impact: cur - avg, financial_note: "Spend above the recent monthly average.",
        recommended_action: "Check whether this matches the planned stage of work; if not, find out what drove the extra cost.", horizon_days: null,
      });
    }
  }

  // ---------- Procurement
  const bySupplier = new Map<string, { amount: number; n: number; ids: string[] }>();
  for (const i of confirmed) { const s = bySupplier.get(i.supplier) ?? { amount: 0, n: 0, ids: [] }; s.amount += i.subtotal; s.n++; s.ids.push(i.id); bySupplier.set(i.supplier, s); }
  if (confirmed.length >= 3 && invoicedExcl >= 10_000) {
    const [name, top] = [...bySupplier.entries()].sort((a, b) => b[1].amount - a[1].amount)[0];
    const share = top.amount / invoicedExcl;
    if (share > 0.5) out.push({
      fingerprint: `rule:supplier_concentration:${norm(name)}`, category: "procurement", kind: "emerging",
      title: `Heavy reliance on ${name}`,
      description: `${name} accounts for ${Math.round(share * 100)}% of this project's costs (${$(top.amount)} of ${$(invoicedExcl)} excl. GST). If they raise prices or can't supply, the project is exposed.`,
      evidence: top.ids.slice(0, 5).map((id) => { const i = confirmed.find((c) => c.id === id)!; return { label: `${invLabel(i)} · ${$(i.subtotal)}`, type: "invoice" as const, id }; }),
      root_cause: "Most spending goes through one supplier.", probability: "low", impact: "medium",
      financial_impact: null, financial_note: null,
      recommended_action: "Get a comparison quote for upcoming work and confirm their prices are fixed for the rest of the job.", horizon_days: null,
    });
  }

  const groups = new Map<string, typeof x.items>();
  for (const it of x.items) if (it.unit_price && it.unit_price > 0 && it.date) {
    const k = `${norm(it.supplier)}|${norm(it.description)}`; groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  let priceFlags = 0;
  for (const [k, list] of groups) {
    if (list.length < 2 || priceFlags >= 5) continue;
    const sorted = [...list].sort((a, b) => a.date!.localeCompare(b.date!));
    const first = sorted[0], last = sorted[sorted.length - 1];
    const rise = (last.unit_price! - first.unit_price!) / first.unit_price!;
    if (rise <= 0.15 || first.date === last.date) continue;
    priceFlags++;
    out.push({
      fingerprint: `rule:price_increase:${hash(k)}`, category: "procurement", kind: "emerging",
      title: `Price increase: ${last.description.slice(0, 60)}`,
      description: `${last.supplier} charged ${$(first.unit_price!)} per unit on ${first.date} and ${$(last.unit_price!)} on ${last.date} (+${Math.round(rise * 100)}%).`,
      evidence: [first, last].map((it) => ({ label: `${it.supplier} · ${it.date} · ${$(it.unit_price!)}/unit`, type: "invoice" as const, id: it.invoice_id })),
      root_cause: "Supplier unit price went up between purchases.", probability: "medium", impact: rise > 0.3 ? "medium" : "low",
      financial_impact: last.quantity ? (last.unit_price! - first.unit_price!) * last.quantity : null,
      financial_note: last.quantity ? "Extra cost on the latest purchase vs the first price." : null,
      recommended_action: "Ask the supplier to explain the increase or quote competitors before the next order.", horizon_days: null,
    });
  }

  // ---------- Contractual / operational (from documents the AI already read on upload)
  const recorded = new Set(x.recordedVariationIds);
  for (const d of x.documents) {
    const open = (d.actions ?? []).filter((a) => !a.done);
    const ev: Evidence = { label: d.title, type: "document", id: d.id };
    if (d.doc_type === "variation" && (d.cost_impact ?? 0) > 0 && !recorded.has(d.id)) {
      out.push({
        fingerprint: `rule:variation:${d.id}`, category: "contractual", kind: "emerging",
        title: `Variation not yet in the cost forecast: ${d.title}`,
        description: `This variation states a cost of ${$(d.cost_impact!)}${d.cost_note ? ` (${d.cost_note})` : ""}. It is counted as a pending claim until you record it as a committed cost.`,
        evidence: [ev], root_cause: "Variation cost identified but not confirmed in the project costs.", probability: "medium",
        impact: d.cost_impact! > 20_000 ? "high" : d.cost_impact! > 5_000 ? "medium" : "low",
        financial_impact: d.cost_impact, financial_note: "Stated in the variation document.",
        recommended_action: "Get the variation approved in writing (and priced to the client if claimable), then add it on the Project ROI page as a committed cost.",
        horizon_days: 60,
      });
    }
    if (d.deadline && open.length) {
      const away = days(x.today, d.deadline);
      const consent = ["council_rfi", "council_letter", "building_consent"].includes(d.doc_type ?? "");
      if (away < 0) out.push({
        fingerprint: `rule:doc_overdue:${d.id}`, category: consent ? "operational" : "contractual", kind: "existing",
        title: `Response overdue: ${d.title}`,
        description: `The deadline was ${d.deadline} (${-away} day(s) ago) and ${open.length} action(s) are still open.${consent ? " An unanswered council request can hold up the consent and the programme." : ""}`,
        evidence: [ev], root_cause: "Required actions not completed by the deadline.", probability: "high", impact: consent ? "high" : "medium",
        financial_impact: null, financial_note: null,
        recommended_action: `Complete the open actions: ${open.slice(0, 3).map((a) => a.text).join("; ")}`, horizon_days: null,
      });
      else if (away <= 14) out.push({
        fingerprint: `rule:doc_due:${d.id}`, category: consent ? "operational" : "contractual", kind: "emerging",
        title: `Deadline in ${away} day(s): ${d.title}`,
        description: `Respond by ${d.deadline}; ${open.length} action(s) still open.`,
        evidence: [ev], root_cause: "Upcoming deadline with open actions.", probability: "medium", impact: consent ? "medium" : "low",
        financial_impact: null, financial_note: null,
        recommended_action: `Assign and finish: ${open.slice(0, 3).map((a) => a.text).join("; ")}`, horizon_days: 30,
      });
    }
    if (d.time_impact && d.time_impact.trim()) out.push({
      fingerprint: `rule:time_impact:${d.id}`, category: "operational", kind: "emerging",
      title: `Programme impact noted: ${d.title}`,
      description: `The document states a time impact: "${d.time_impact.trim()}".`,
      evidence: [ev], root_cause: "Extra work or a requirement that extends the programme.", probability: "medium", impact: "medium",
      financial_impact: null, financial_note: x.monthlyHoldingCost > 0 ? `Each month of delay costs about ${$(x.monthlyHoldingCost)} in holding costs.` : null,
      recommended_action: "Check whether this moves the completion date; if it does, claim an extension of time and update the programme.", horizon_days: 60,
    });
  }

  if (p.is_delayed && p.status !== "completed") {
    const late = p.expected_completion_date ? Math.max(0, -days(x.today, p.expected_completion_date)) : 0;
    out.push({
      fingerprint: "rule:project_delayed", category: "operational", kind: "existing",
      title: "Project is behind its completion date",
      description: p.expected_completion_date ? `Expected completion was ${p.expected_completion_date} (${late} day(s) ago) and the project is ${p.completion_percent}% complete.` : "The project is marked as delayed.",
      evidence: [projectEv], root_cause: "Progress behind the programme.", probability: "high", impact: "medium",
      financial_impact: x.monthlyHoldingCost > 0 ? x.monthlyHoldingCost : null,
      financial_note: x.monthlyHoldingCost > 0 ? "Holding cost per further month of delay." : "Add a monthly holding cost on the ROI page to estimate the cost of delay.",
      recommended_action: "Agree a recovery programme and a realistic new completion date; check for liquidated damages in the contract.", horizon_days: null,
    });
  }

  const missing: string[] = [];
  if (p.budget <= 0) missing.push("budget");
  if (!p.expected_completion_date) missing.push("expected completion date");
  if (x.roi.revenueBasis === "none") missing.push("expected revenue");
  if (p.completion_percent === 0 && p.status === "in_progress" && confirmed.length > 0) missing.push("progress updates");
  if (missing.length) out.push({
    fingerprint: "rule:missing_info", category: "operational", kind: "existing",
    title: "Missing project information limits the analysis",
    description: `No ${missing.join(", ")} recorded, so overruns, delays and profit can't be checked reliably.`,
    evidence: [projectEv], root_cause: "Project details not entered.", probability: "high", impact: "low",
    financial_impact: null, financial_note: null, recommended_action: `Add the ${missing.join(", ")} on the project or ROI page.`, horizon_days: null,
  });

  // ---------- Market (from comparable sales the user entered)
  if (x.revenueItems.length) {
    const sold = x.comps.filter((c) => c.price_kind === "sold");
    if (sold.length === 0) out.push({
      fingerprint: "rule:no_comps", category: "market", kind: "emerging",
      title: "Sale prices haven't been checked against the market",
      description: "No comparable sales are recorded, so the expected sale prices are unverified assumptions.",
      evidence: [projectEv], root_cause: "No market evidence entered.", probability: "medium", impact: "medium",
      financial_impact: null, financial_note: null,
      recommended_action: "Add 3–5 recent comparable sales (same suburb and property type) on the Project ROI page.", horizon_days: 90,
    });
    for (const u of x.revenueItems) {
      const t = norm(u.property_type ?? "");
      const comps = sold.filter((c) => t && norm(c.property_type ?? "") === t);
      if (!comps.length) continue;
      const med = median(comps.map((c) => c.price));
      if (u.price_base > med * 1.1) out.push({
        fingerprint: `rule:price_above_comps:${hash(norm(u.label))}`, category: "market", kind: "emerging",
        title: `${u.label}: expected price above comparable sales`,
        description: `Expected ${$(u.price_base)} each vs a median of ${$(med)} from ${comps.length} comparable ${u.property_type} sale(s) (+${Math.round((u.price_base / med - 1) * 100)}%).`,
        evidence: comps.slice(0, 5).map((c) => ({ label: `${c.address} · ${$(c.price)}`, type: "comp" as const, id: c.id })),
        root_cause: "Revenue assumption higher than the market evidence entered.", probability: "medium",
        impact: (u.price_base - med) * u.quantity > 100_000 ? "high" : "medium",
        financial_impact: (u.price_base - med) * u.quantity, financial_note: "Revenue at risk if units sell at the comparable median.",
        recommended_action: "Justify the premium (size, finish, location) or lower the base price / use the pessimistic scenario.", horizon_days: 90,
      });
    }
  }
  return out;
}

function topBy<T>(xs: T[], f: (x: T) => number, n: number) { return [...xs].sort((a, b) => f(b) - f(a)).slice(0, n); }
