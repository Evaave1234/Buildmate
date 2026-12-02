import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ToolDef } from "./openai";

/**
 * Database tools for the AI assistant. Every figure the assistant reports comes
 * from one of these functions, which run under the user's session (RLS), so the
 * assistant can only ever see this company's records. Totals are calculated here
 * — not by the language model — so the arithmetic is exact.
 */

const dateParam = { type: "string", description: "YYYY-MM-DD" };

export const TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "get_business_summary",
      description: "Company-wide totals: budgets, contract value, total/project/company expenses, GST on expenses, paid, outstanding, overdue, project counts (active, in progress, completed, delayed), remaining budget and estimated profit.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "list_projects",
      description: "List projects with budget, contract value, expenses, paid, outstanding, remaining budget, estimated profit, stage, completion %, delay flag and latest progress note.",
      parameters: {
        type: "object", additionalProperties: false,
        properties: { filter: { type: "string", enum: ["active", "completed", "delayed", "all"], description: "Default active." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_project",
      description: "Full detail for one project found by name, address or reference (partial match OK): financials, progress history, spend by category, and unpaid invoices.",
      parameters: {
        type: "object", additionalProperties: false, required: ["query"],
        properties: { query: { type: "string", description: "e.g. 'Bonito', '7 Bonito Place', 'AKL2022-0164'" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "spending_summary",
      description: "Total spending from confirmed invoices, optionally grouped and filtered. Use for 'how much have I spent…' questions (by month, supplier, category, project). Returns incl. GST, excl. GST and GST amounts.",
      parameters: {
        type: "object", additionalProperties: false,
        properties: {
          group_by: { type: "string", enum: ["none", "category", "supplier", "project", "month", "allocation"], description: "Default none." },
          date_from: dateParam, date_to: dateParam,
          project: { type: "string", description: "Project name/address/reference (partial)." },
          supplier: { type: "string", description: "Supplier name (partial), e.g. 'Bunnings'." },
          category: { type: "string", description: "Expense category (partial), e.g. 'Engineering'." },
          allocation: { type: "string", enum: ["project", "company"], description: "Only project costs or only company overheads." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_invoices",
      description: "Find confirmed invoices. Filter by supplier, project, invoice number, payment status, date range or allocation. Returns each invoice's total, paid, outstanding, due date and status, plus totals.",
      parameters: {
        type: "object", additionalProperties: false,
        properties: {
          supplier: { type: "string" },
          project: { type: "string", description: "Project name/address/reference, or 'company' for company expenses." },
          invoice_number: { type: "string" },
          payment_status: { type: "string", enum: ["unpaid", "partially_paid", "paid", "overdue", "not_paid"], description: "'not_paid' = anything with an outstanding balance." },
          date_from: dateParam, date_to: dateParam,
          sort: { type: "string", enum: ["newest", "oldest", "largest", "due_soonest"], description: "Default newest." },
          limit: { type: "integer", description: "Max rows to list (default 15, max 50). Totals always cover all matches." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "outstanding_by_supplier",
      description: "Suppliers that have not been fully paid, with outstanding and overdue amounts per supplier.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "list_payments",
      description: "Payments actually made (money out), optionally filtered by date range, supplier or project. Returns rows and the total paid.",
      parameters: {
        type: "object", additionalProperties: false,
        properties: { date_from: dateParam, date_to: dateParam, supplier: { type: "string" }, project: { type: "string" }, limit: { type: "integer" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_documents",
      description: "Search the project documents the user has uploaded (council letters & RFIs, building consent documents, variations, site instructions, engineer letters, inspection reports, quotes, contracts). Returns matching documents with summary, key points, actions, deadlines and the document text. Use for ANY question about council, consent, RFIs, engineers, variations, requirements, instructions or what a document says. If it returns no documents, the user has not shared that information.",
      parameters: {
        type: "object", additionalProperties: false,
        properties: {
          query: { type: "string", description: "Key words from the question, e.g. 'stormwater tank lot 2', 'council RFI', 'PS1', 'variation kitchen'. Leave empty to list recent documents." },
          project: { type: "string", description: "Project name, address or reference to limit the search (partial OK)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pending_review",
      description: "Uploaded invoices that are still waiting for the user to review/confirm. These are NOT included in any financial totals.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
];

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => Number(v ?? 0) || 0;
const clean = (s: unknown) => String(s ?? "").replace(/[%,()*]/g, " ").trim();

async function findProjectIds(sb: SupabaseClient, q: string) {
  const t = clean(q);
  const { data } = await sb.from("projects").select("id, name")
    .or(`name.ilike.%${t}%,reference.ilike.%${t}%,address.ilike.%${t}%,client_name.ilike.%${t}%`);
  return data ?? [];
}

export async function runTool(sb: SupabaseClient, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "get_business_summary": {
      const { data, error } = await sb.rpc("dashboard_summary");
      if (error) throw error;
      return { ...data, note: "Expenses include GST and only count confirmed invoices. Estimated profit = total contract value − all recorded expenses (an estimate)." };
    }

    case "list_projects": {
      const filter = (args.filter as string) ?? "active";
      let q = sb.from("project_financials").select("name, reference, client_name, status, is_delayed, current_stage, completion_percent, start_date, expected_completion_date, actual_completion_date, budget, contract_value, total_expenses, total_paid, outstanding_expenses, remaining_budget, estimated_profit, invoice_count, latest_progress_note, latest_progress_date").order("name");
      if (filter === "active") q = q.neq("status", "completed");
      if (filter === "completed") q = q.eq("status", "completed");
      const { data, error } = await q;
      if (error) throw error;
      const rows = filter === "delayed" ? (data ?? []).filter((p) => p.is_delayed) : data ?? [];
      return { count: rows.length, projects: rows };
    }

    case "get_project": {
      const matches = await findProjectIds(sb, String(args.query ?? ""));
      if (matches.length === 0) return { found: false, message: `No project matches "${args.query}".` };
      if (matches.length > 1) return { found: false, ambiguous: true, candidates: matches.map((m) => m.name) };
      const id = matches[0].id;
      const [{ data: p }, { data: progress }, { data: cats }, { data: unpaid }] = await Promise.all([
        sb.from("project_financials").select("*").eq("id", id).single(),
        sb.from("project_progress").select("stage, completion_percent, note, update_date").eq("project_id", id).order("update_date", { ascending: false }).limit(5),
        sb.rpc("spend_summary", { p_group: "category", p_project: id }),
        sb.from("invoice_balances").select("supplier_name, invoice_number, invoice_date, due_date, total, outstanding, payment_status")
          .eq("project_id", id).eq("status", "confirmed").neq("payment_status", "paid").order("due_date"),
      ]);
      return { found: true, project: p, recent_progress: progress, spend_by_category: cats, unpaid_invoices: unpaid };
    }

    case "spending_summary": {
      const params = {
        p_group: (args.group_by as string) ?? "none",
        p_from: (args.date_from as string) || null, p_to: (args.date_to as string) || null,
        p_project: (args.project as string) || null, p_supplier: (args.supplier as string) || null,
        p_category: (args.category as string) || null, p_allocation: (args.allocation as string) || null,
      };
      const [{ data, error }, { data: tot }] = await Promise.all([
        sb.rpc("spend_summary", params),
        sb.rpc("spend_summary", { ...params, p_group: "none" }),
      ]);
      if (error) throw error;
      const t = (tot ?? [])[0];
      return {
        filters: args,
        total: t ? { incl_gst: num(t.amount_incl_gst), excl_gst: num(t.amount_excl_gst), gst: num(t.gst_amount), invoices: num(t.invoice_count) } : { incl_gst: 0, excl_gst: 0, gst: 0, invoices: 0 },
        groups: params.p_group === "none" ? undefined : data,
        note: "Based on confirmed invoices (amounts invoiced, whether paid or not). Category amounts include each line's share of the invoice GST.",
      };
    }

    case "search_invoices": {
      let q = sb.from("invoice_balances").select("supplier_name, invoice_number, invoice_date, due_date, project_name, allocation, description, subtotal, gst_amount, total, paid_total, outstanding, payment_status").eq("status", "confirmed");
      if (args.supplier) q = q.ilike("supplier_name", `%${clean(args.supplier)}%`);
      if (args.invoice_number) q = q.ilike("invoice_number", `%${clean(args.invoice_number)}%`);
      if (args.date_from) q = q.gte("invoice_date", args.date_from as string);
      if (args.date_to) q = q.lte("invoice_date", args.date_to as string);
      if (args.payment_status === "not_paid") q = q.neq("payment_status", "paid");
      else if (args.payment_status) q = q.eq("payment_status", args.payment_status as string);
      if (args.project) {
        if (String(args.project).toLowerCase().startsWith("company")) q = q.eq("allocation", "company");
        else {
          const ids = (await findProjectIds(sb, String(args.project))).map((p) => p.id);
          if (!ids.length) return { count: 0, message: `No project matches "${args.project}".` };
          q = q.in("project_id", ids);
        }
      }
      const sort = (args.sort as string) ?? "newest";
      q = sort === "oldest" ? q.order("invoice_date", { ascending: true })
        : sort === "largest" ? q.order("total", { ascending: false })
        : sort === "due_soonest" ? q.order("due_date", { ascending: true, nullsFirst: false })
        : q.order("invoice_date", { ascending: false });
      const { data, error } = await q.limit(1000);
      if (error) throw error;
      const rows = data ?? [];
      const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 50);
      return {
        count: rows.length,
        totals: { total: r2(rows.reduce((s, r) => s + num(r.total), 0)), paid: r2(rows.reduce((s, r) => s + num(r.paid_total), 0)),
                  outstanding: r2(rows.reduce((s, r) => s + num(r.outstanding), 0)), gst: r2(rows.reduce((s, r) => s + num(r.gst_amount), 0)) },
        invoices: rows.slice(0, limit),
        truncated: rows.length > limit,
      };
    }

    case "outstanding_by_supplier": {
      const { data, error } = await sb.from("invoice_balances").select("supplier_name, outstanding, payment_status, due_date")
        .eq("status", "confirmed").neq("payment_status", "paid");
      if (error) throw error;
      const map = new Map<string, { supplier: string; invoices: number; outstanding: number; overdue: number; earliest_due: string | null }>();
      for (const r of data ?? []) {
        const k = r.supplier_name ?? "Unknown";
        const e = map.get(k) ?? { supplier: k, invoices: 0, outstanding: 0, overdue: 0, earliest_due: null };
        e.invoices++; e.outstanding = r2(e.outstanding + num(r.outstanding));
        if (r.payment_status === "overdue") e.overdue = r2(e.overdue + num(r.outstanding));
        if (r.due_date && (!e.earliest_due || r.due_date < e.earliest_due)) e.earliest_due = r.due_date;
        map.set(k, e);
      }
      const suppliers = [...map.values()].sort((a, b) => b.outstanding - a.outstanding);
      return { supplier_count: suppliers.length, total_outstanding: r2(suppliers.reduce((s, x) => s + x.outstanding, 0)), suppliers };
    }

    case "list_payments": {
      let q = sb.from("payments").select("payment_date, amount, method, reference, invoices!inner(supplier_name, invoice_number, project_id, projects(name))")
        .order("payment_date", { ascending: false });
      if (args.date_from) q = q.gte("payment_date", args.date_from as string);
      if (args.date_to) q = q.lte("payment_date", args.date_to as string);
      if (args.supplier) q = q.ilike("invoices.supplier_name", `%${clean(args.supplier)}%`);
      if (args.project) {
        const ids = (await findProjectIds(sb, String(args.project))).map((p) => p.id);
        if (!ids.length) return { count: 0, message: `No project matches "${args.project}".` };
        q = q.in("invoices.project_id", ids);
      }
      const { data, error } = await q.limit(1000);
      if (error) throw error;
      const rows = (data ?? []).map((p) => {
        const inv = p.invoices as unknown as { supplier_name: string; invoice_number: string; projects: { name: string } | null };
        return { date: p.payment_date, amount: num(p.amount), method: p.method, supplier: inv.supplier_name, invoice_number: inv.invoice_number, project: inv.projects?.name ?? "Company" };
      });
      const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 50);
      return { count: rows.length, total_paid: r2(rows.reduce((s, r) => s + r.amount, 0)), payments: rows.slice(0, limit), truncated: rows.length > limit };
    }

    case "search_documents": {
      const { data, error } = await sb.rpc("search_project_documents", {
        p_query: (args.query as string) || null, p_project: (args.project as string) || null, p_limit: 4,
      });
      if (error) throw error;
      const { count } = await sb.from("project_documents").select("id", { count: "exact", head: true }).eq("status", "done");
      // keep the AI's reading short: summaries + the start of each document's text
      const docs = (data ?? []).map((d: { excerpt: string | null }) => ({ ...d, excerpt: d.excerpt ? d.excerpt.slice(0, 2500) : null }));
      return {
        matches: docs.length,
        total_documents_uploaded: count ?? 0,
        documents: docs,
        note: docs.length === 0
          ? "NO MATCHING DOCUMENTS. The user has not shared/uploaded any document about this. Say so plainly; do not guess or use general knowledge as if it came from their documents."
          : "Answer only from these documents and cite which document (title/date) each point comes from.",
      };
    }

    case "pending_review": {
      const { data } = await sb.from("invoices").select("supplier_name, invoice_number, total, extraction_status, created_at").eq("status", "draft");
      return { count: (data ?? []).length, drafts: data, note: "Not yet confirmed; excluded from all financial figures." };
    }

    default:
      return { error: `Unknown tool ${name}` };
  }
}

/** Short human-readable label for showing which lookups an answer used. */
export function describeToolCall(name: string, args: Record<string, unknown>, lang: "en" | "zh" = "en") {
  const zh: Record<string, string> = {
    get_business_summary: "业务概况", list_projects: "项目", get_project: "项目详情", spending_summary: "支出",
    search_invoices: "发票", outstanding_by_supplier: "未付款供应商", list_payments: "付款记录", pending_review: "待审核发票", search_documents: "文件",
  };
  const label: Record<string, string> = lang === "zh" ? zh : {
    get_business_summary: "Business summary", list_projects: "Projects", get_project: "Project detail",
    spending_summary: "Spending", search_invoices: "Invoices", outstanding_by_supplier: "Unpaid suppliers",
    list_payments: "Payments", pending_review: "Invoices awaiting review", search_documents: "Documents",
  };
  const bits = Object.entries(args).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`);
  return `${label[name] ?? name}${bits.length ? ` (${bits.join(", ")})` : ""}`;
}
