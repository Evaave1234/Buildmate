"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import { loadProject, loadRisks, syncRuleRisks } from "@/lib/analysis/project";
import { assessRisksWithAI } from "@/lib/ai/analysis";
import { severityOf } from "@/lib/risk/rules";
import type { ActionResult } from "@/components/ActionForm";

const str = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? "").trim(); return v === "" ? null : v; };
const AI_COOLDOWN_MS = 2 * 60_000; // protects the Gemini free-tier quota from repeated clicks

export async function updateRisk(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const status = str(fd, "status");
  if (!["open", "reviewed", "resolved"].includes(status ?? "")) return { error: "Choose a status." };
  const { error } = await supabase.from("project_risks").update({
    status, assignee: str(fd, "assignee"), action_due: str(fd, "action_due"), notes: str(fd, "notes"),
    resolved_at: status === "resolved" ? new Date().toISOString() : null,
  }).eq("id", id);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/risks"); revalidatePath("/roi", "layout");
  return { ok: "Risk updated." };
}

const hash = (s: string) => { let h = 0; for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) | 0; return (h >>> 0).toString(36); };

/**
 * AI risk assessment for one project, on request only (never on page load).
 * Sends already-extracted data, not the original files. If the AI fails or the quota is
 * used up, the previous results are left untouched.
 */
export async function runAIAssessment(projectId: string): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const lang = await getLang();
  const b = await loadProject(supabase, projectId);
  if (!b) return { error: "Project not found." };
  if (b.analysis.risk_ai_at && Date.now() - Date.parse(b.analysis.risk_ai_at) < AI_COOLDOWN_MS) {
    return { error: "This project was assessed in the last 2 minutes. Please wait before running it again (this protects your AI quota)." };
  }
  await syncRuleRisks(supabase, company.id, b);
  const existing = await loadRisks(supabase, projectId);
  let result: Awaited<ReturnType<typeof assessRisksWithAI>>;
  try {
    result = await assessRisksWithAI(b, existing, lang);
  } catch (e) {
    return { error: `${e instanceof Error ? e.message : String(e)} Your previous assessment has been kept.` };
  }

  const now = new Date().toISOString();
  const byId = new Map(existing.map((r) => [r.id, r]));
  const rows = result.risks.map((r) => {
    const fingerprint = r.match_existing_id ? byId.get(r.match_existing_id)!.fingerprint : `ai:${r.category}:${hash(r.title.toLowerCase().replace(/\s+/g, " ").trim())}`;
    const extra = [r.clause_reference && `Clause: ${r.clause_reference}.`, r.assumptions && `Assumptions: ${r.assumptions}`].filter(Boolean).join(" ");
    return {
      company_id: company.id, project_id: projectId, fingerprint, origin: "ai", category: r.category, kind: r.kind, title: r.title,
      description: extra ? `${r.description}\n\n${extra}` : r.description, evidence: r.evidence, root_cause: r.root_cause,
      probability: r.probability, impact: r.impact, severity: severityOf(r.probability, r.impact), financial_impact: r.financial_impact,
      financial_note: r.financial_note, recommended_action: r.recommended_action, horizon_days: r.horizon_days, active: true, last_detected_at: now,
    };
  });
  const unique = [...new Map(rows.map((r) => [r.fingerprint, r])).values()];
  if (unique.length) {
    const { error } = await supabase.from("project_risks").upsert(unique, { onConflict: "project_id,fingerprint" });
    if (error) return { error: errorMessage(error, lang) };
  }
  const keep = new Set(unique.map((r) => r.fingerprint));
  const stale = existing.filter((r) => r.origin === "ai" && r.active && !keep.has(r.fingerprint)).map((r) => r.id);
  if (stale.length) await supabase.from("project_risks").update({ active: false }).in("id", stale);
  await supabase.from("project_analysis").upsert({ project_id: projectId, company_id: company.id, risk_ai_at: now, risk_ai_model: result.model, risk_ai_summary: result.summary });

  revalidatePath("/risks"); revalidatePath("/roi", "layout");
  return { ok: unique.length ? `AI assessment done: ${unique.length} risk(s) found or updated.` : "AI assessment done: no additional risks found beyond the automatic checks." };
}
