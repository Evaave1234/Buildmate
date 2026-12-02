"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import type { ActionResult } from "@/components/ActionForm";

function str(fd: FormData, k: string) { const v = String(fd.get(k) ?? "").trim(); return v === "" ? null : v; }
function amount(fd: FormData, k: string) { const v = Number(String(fd.get(k) ?? "0").replace(/[$,\s]/g, "")); return Number.isFinite(v) ? v : 0; }

function projectFields(fd: FormData) {
  const pct = Math.round(amount(fd, "completion_percent"));
  return {
    name: str(fd, "name"),
    address: str(fd, "address"),
    client_name: str(fd, "client_name"),
    reference: str(fd, "reference"),
    start_date: str(fd, "start_date"),
    expected_completion_date: str(fd, "expected_completion_date"),
    actual_completion_date: str(fd, "actual_completion_date"),
    status: str(fd, "status") ?? "in_progress",
    budget: amount(fd, "budget"),
    contract_value: amount(fd, "contract_value"),
    current_stage: str(fd, "current_stage") ?? "Planning and Consent",
    completion_percent: Math.max(0, Math.min(100, pct)),
    notes: str(fd, "notes"),
  };
}

export async function createProject(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const fields = projectFields(fd);
  if (!fields.name) return { error: "Project name is required." };
  const { data, error } = await supabase.from("projects").insert({ ...fields, company_id: company.id }).select("id").single();
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  redirect(`/projects/${data.id}`);
}

export async function updateProject(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const fields = projectFields(fd);
  if (!fields.name) return { error: "Project name is required." };
  const { error } = await supabase.from("projects").update(fields).eq("id", id);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  redirect(`/projects/${id}`);
}

export async function deleteProject(id: string, _: ActionResult): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  redirect("/projects");
}

export async function addProgress(projectId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const stage = str(fd, "stage");
  const pct = Math.round(amount(fd, "completion_percent"));
  if (!stage) return { error: "Choose a stage." };
  if (pct < 0 || pct > 100) return { error: "Completion must be between 0 and 100%." };
  const { error } = await supabase.from("project_progress").insert({
    company_id: company.id, project_id: projectId, stage, completion_percent: pct,
    note: str(fd, "note"), update_date: str(fd, "update_date") ?? undefined,
  });
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Progress updated." };
}
