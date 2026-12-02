// Unit tests for invoice normalisation, using the two PRD reference invoices.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeExtraction, parseDate, parseMoney, dueDateFromTerms, normalizeCategory, validateDraft, type RawExtraction } from "../lib/invoice/normalize.ts";

const projects = [
  { id: "p-bonito", name: "7 Bonito & 9 Cantina, Bayview", reference: "AKL2022-0164", address: "7 Bonito Place & 9 Cantina Avenue, Bayview, Auckland 0629", client_name: "Chen Family Trust" },
  { id: "p-kauri", name: "12 Kauri Road, Glenfield", reference: "AKL2025-0211", address: "12 Kauri Road, Glenfield, Auckland 0629", client_name: "Sarah & Tom Williams" },
  { id: "p-puriri", name: "45 Puriri Street, Takapuna", reference: "AKL2025-0187", address: "45 Puriri Street, Takapuna", client_name: "R. Patel" },
];

const empty: RawExtraction = {
  supplier_name: null, supplier_gst_number: null, invoice_number: null, invoice_date: null, due_date: null,
  customer_name: null, project_name: null, project_reference: null, site_address: null, description: null,
  payment_terms: null, subtotal: null, gst_amount: null, gst_rate: null, total: null, amount_paid: null,
  amount_due: null, line_items: [],
};

// What a vision model typically returns for Example 1 (formatted strings, no due date printed).
const cmw: RawExtraction = {
  ...empty,
  document_type: "invoice",
  supplier_name: "CMW Geotechnical NZ Limited",
  invoice_number: "00067784",
  invoice_date: "16/11/2026",
  project_name: "7 Bonito & 9 Cantina, Bayview",
  project_reference: "AKL2022-0164",
  description: "Professional services",
  payment_terms: "20 Days",
  subtotal: "$1,500.00", gst_amount: "$225.00", gst_rate: "15%", total: "$1,725.00",
  amount_paid: "$0.00", amount_due: "1,725.00",
  line_items: [{ description: "Professional services", quantity: null, unit_price: null, line_total: "1,500.00", category: "Professional Services" }],
  allocation_suggestion: "project",
  confidence: "high",
};

// Example 2: accounting firm, two lines, no project.
const rcmc: RawExtraction = {
  ...empty,
  document_type: "invoice",
  supplier_name: "R CM C Limited",
  invoice_number: "INV-008425",
  invoice_date: "28 October 2026",
  due_date: "11 November 2026",
  project_reference: null,
  description: "GST Aug-Sept & Disbursement",
  subtotal: 422, gst_amount: 63.3, gst_rate: 15, total: 485.3, amount_due: 485.3, amount_paid: null,
  line_items: [
    { description: "Preparation of GST return for the period 1/8/2026 to 30/9/2026", quantity: null, unit_price: null, line_total: 352, category: "Accounting" },
    { description: "Xero Subscriptions ($35.00 x 2)", quantity: 2, unit_price: 35, line_total: 70, category: "Software / Disbursement" },
  ],
  allocation_suggestion: "company",
  allocation_reason: "Accounting fees and software subscriptions are general business costs.",
};

test("Example 1 — CMW Geotechnical: fields, money, due date, category, project", () => {
  const d = normalizeExtraction(cmw, projects);
  assert.equal(d.supplier_name, "CMW Geotechnical NZ Limited");
  assert.equal(d.invoice_number, "00067784");
  assert.equal(d.invoice_date, "2026-11-16");
  assert.equal(d.due_date, "2026-12-06"); // 20 days from 16 Nov
  assert.equal(d.subtotal, 1500);
  assert.equal(d.gst_amount, 225);
  assert.equal(d.gst_rate, 0.15);
  assert.equal(d.total, 1725);
  assert.equal(d.amount_applied, 0);
  assert.equal(d.outstanding, 1725);
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].category, "Professional Services");
  assert.equal(d.match.project_id, "p-bonito");
  assert.equal(d.match.allocation, "project");
  assert.equal(d.match.confidence, "high");
  assert.ok(d.warnings.every((w) => w.startsWith("Due date calculated")), d.warnings.join(" | "));
});

test("Example 2 — R CM C: two categories, company expense, totals reconcile", () => {
  const d = normalizeExtraction(rcmc, projects);
  assert.equal(d.invoice_date, "2026-10-28");
  assert.equal(d.due_date, "2026-11-11");
  assert.equal(d.subtotal, 422);
  assert.equal(d.gst_amount, 63.3);
  assert.equal(d.gst_rate, 0.15);
  assert.equal(d.total, 485.3);
  assert.equal(d.outstanding, 485.3);
  assert.deepEqual(d.items.map((i) => [i.line_total, i.category]), [[352, "Accounting Services"], [70, "Software Subscriptions"]]);
  assert.equal(d.items[1].quantity, 2);
  assert.equal(d.match.allocation, "company");
  assert.equal(d.match.project_id, null);
  assert.deepEqual(d.warnings, []);
});

test("unknown project → asks the user instead of guessing", () => {
  const d = normalizeExtraction({ ...cmw, project_name: "22 Somewhere Else, Hamilton", project_reference: "HAM-0001" }, projects);
  assert.equal(d.match.allocation, null);
  assert.equal(d.match.project_id, null);
  assert.match(d.match.reason, /doesn't match any of your projects/);
});

test("partial address → suggested but not auto-assigned", () => {
  const d = normalizeExtraction({ ...empty, supplier_name: "PlaceMakers", total: 115, subtotal: 100, gst_amount: 15, site_address: "Kauri Rd Glenfield" }, projects);
  assert.equal(d.match.project_id, "p-kauri");
  assert.equal(d.match.allocation, null);
});

test("street number + street name matches strongly", () => {
  const d = normalizeExtraction({ ...empty, supplier_name: "ITM", total: 115, subtotal: 100, gst_amount: 15, site_address: "45 Puriri St" }, projects);
  assert.equal(d.match.project_id, "p-puriri");
  assert.equal(d.match.allocation, "project");
});

test("project page hint is used when the invoice has no project info", () => {
  const d = normalizeExtraction({ ...empty, supplier_name: "Bunnings", total: 57.5 }, projects, { hintProjectId: "p-kauri" });
  assert.equal(d.match.project_id, "p-kauri");
  assert.equal(d.match.allocation, "project");
});

test("receipt with only a GST-inclusive total", () => {
  const d = normalizeExtraction({ ...empty, supplier_name: "Bunnings Warehouse", invoice_number: "R-1", invoice_date: "2026-11-20", total: "$57.50" }, projects);
  assert.equal(d.total, 57.5);
  assert.equal(d.gst_amount, 7.5);
  assert.equal(d.subtotal, 50);
  assert.ok(d.uncertain_fields.includes("gst_amount"));
});

test("amount applied is derived from amount due when not printed", () => {
  const d = normalizeExtraction({ ...cmw, amount_paid: null, amount_due: "1,225.00" }, projects);
  assert.equal(d.amount_applied, 500);
  assert.equal(d.outstanding, 1225);
});

test("arithmetic problems are flagged", () => {
  const d = normalizeExtraction({ ...cmw, total: 1752 }, projects);
  assert.ok(d.warnings.some((w) => w.includes("doesn't equal the total")));
});

test("parsers", () => {
  assert.equal(parseMoney("$1,725.00"), 1725);
  assert.equal(parseMoney("(50.00)"), -50);
  assert.equal(parseMoney("abc"), null);
  assert.equal(parseDate("05/03/2026"), "2026-03-05"); // NZ day-first
  assert.equal(parseDate("Nov 16, 2026"), "2026-11-16");
  assert.equal(parseDate("31/02/2026"), null);
  assert.equal(dueDateFromTerms("2026-11-16", "20th of the month following"), "2026-12-20");
  assert.equal(dueDateFromTerms("2026-12-05", "20th of month following"), "2027-01-20");
  assert.equal(dueDateFromTerms("2026-11-16", "Net 7"), "2026-11-23");
  assert.equal(normalizeCategory(null, "25MPa ready-mix concrete"), "Concrete");
  assert.equal(normalizeCategory("timber"), "Timber");
  assert.equal(normalizeCategory("Misc", "Scaffold hire 4 weeks"), "Equipment Rental");
});

test("live validation", () => {
  assert.deepEqual(validateDraft({ subtotal: 422, gst_amount: 63.3, total: 485.3, amount_applied: 0, items: [{ line_total: 352 }, { line_total: 70 }], invoice_date: "2026-10-28", due_date: "2026-11-11", supplier_name: "R CM C" }), []);
  assert.equal(validateDraft({ subtotal: 100, gst_amount: 15, total: 120, amount_applied: 0, items: [], invoice_date: "", due_date: "", supplier_name: "" }).length, 2);
});
