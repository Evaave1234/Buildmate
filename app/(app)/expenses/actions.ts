"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company";
import { CATEGORIES } from "@/lib/constants";

export async function updateItemCategory(itemId: string, category: string) {
  if (!(CATEGORIES as readonly string[]).includes(category)) return { error: "Unknown category" };
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("invoice_items").update({ category }).eq("id", itemId);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}
