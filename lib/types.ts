export type ProjectFin = {
  id: string; company_id: string; name: string; address: string | null; client_name: string | null;
  reference: string | null; start_date: string | null; expected_completion_date: string | null;
  actual_completion_date: string | null; status: string; budget: number; contract_value: number;
  current_stage: string; completion_percent: number; notes: string | null;
  invoice_count: number; total_expenses: number; total_expenses_excl_gst: number; total_paid: number;
  outstanding_expenses: number; remaining_budget: number; estimated_profit: number;
  budget_used_percent: number | null; is_delayed: boolean;
  latest_progress_note: string | null; latest_progress_date: string | null;
};

export type InvoiceBal = {
  id: string; company_id: string; document_id: string | null; status: "draft" | "confirmed";
  extraction_status: string; extraction_error: string | null; extracted_data: unknown;
  supplier_id: string | null; supplier_name: string | null; supplier_display_name: string | null;
  supplier_gst_number: string | null; invoice_number: string | null; invoice_date: string | null;
  due_date: string | null; customer_name: string | null; project_reference_text: string | null;
  description: string | null; payment_terms: string | null; allocation: "project" | "company";
  project_id: string | null; project_name: string | null; subtotal: number; gst_amount: number;
  gst_rate: number | null; total: number; amount_applied: number; created_at: string; confirmed_at: string | null;
  paid_total: number; outstanding: number; last_payment_date: string | null;
  payment_status: "unpaid" | "partially_paid" | "paid" | "overdue";
};

export type DashboardSummary = {
  total_budget: number; total_revenue: number; project_expenses: number; company_expenses: number;
  total_expenses: number; total_gst: number; total_paid: number; total_outstanding: number;
  overdue_amount: number; overdue_count: number; unpaid_count: number; draft_count: number;
  active_projects: number; completed_projects: number; in_progress_projects: number;
  delayed_projects: number; remaining_budget: number; estimated_profit: number;
};
