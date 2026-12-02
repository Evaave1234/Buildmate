import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { chatCompletion, AIConfigError, type ChatMessage } from "@/lib/ai/openai";
import { TOOL_DEFS, runTool, describeToolCall } from "@/lib/ai/tools";
import { todayNZ } from "@/lib/format";

export const runtime = "nodejs";
export const maxDuration = 60;

function systemPrompt(companyName: string, lang: "en" | "zh", mode: "fast" | "accurate") {
  const today = todayNZ();
  const weekday = new Date(today + "T12:00:00Z").toLocaleDateString("en-NZ", { weekday: "long", timeZone: "UTC" });
  return `You are BuildMate, the financial and project assistant for ${companyName}, a small New Zealand residential construction business.
Today is ${weekday} ${today} (New Zealand time). Currency is NZD.

How you work:
- You answer ONLY from the company database, using the tools. Call a tool for every question about money, invoices, payments, suppliers or projects — even if an earlier message in this chat mentioned a figure, look it up again, because records change.
- Never invent, estimate or guess financial figures. Report the numbers the tools return. Tools already calculate totals; don't do your own sums unless combining two tool results, and say so if you do.
- If the tools return nothing, say clearly that there are no matching records (e.g. "I can't find any invoices from Bunnings"). If a project or supplier name is ambiguous, list the options and ask.
- Resolve relative dates yourself: "this month" = from the 1st of the current month to today; "last month" = the whole previous calendar month; "this year" = 1 January to today. Mention the date range you used.
- Expenses are GST-inclusive invoice totals from CONFIRMED invoices (money owed); payments are money actually paid. Keep these distinct. "GST paid" questions: report GST on confirmed invoices and note it covers invoices whether or not they've been paid yet.
- Remaining budget and estimated profit are estimates based on recorded expenses — label them as estimates.
- Invoices waiting for review are not in any totals; mention them only if relevant.
- Project documents (council letters/RFIs, consent documents, variations, engineer letters, site instructions, reports…): for any question about what a document says, what council or an engineer requires, deadlines, actions or project changes, call search_documents (try a second search with different key words if the first finds nothing). Explain the answer in plain language and say which document it comes from (title and date).
- If search_documents finds nothing relevant, say clearly that the user hasn't shared/uploaded any document about that yet, so you don't know — and suggest uploading it on the Documents page. Never fill the gap with guesses or general knowledge presented as their project's facts. (General explanations of NZ terms like "PS1" or "RFI" are fine if clearly labelled as general information.)
- ${mode === "accurate" ? "Accurate mode: take care — check every figure against the tool results, and when explaining documents give the relevant details (lot numbers, clauses, dates)." : "Fast mode: answer briefly."}
- Be concise and plain-spoken: lead with the answer, then a short list or table if helpful. Format money like $1,725.00.
- Language: ${lang === "zh" ? "Reply in Simplified Chinese (简体中文). Keep supplier names, project names, invoice numbers and addresses exactly as stored. Format money as $1,725.00 (NZD)." : "Reply in English."}
- You can't change records.
- Do not invent document contents, requirements, deadlines or amounts. If asked to record a payment or edit data, explain where to do it in the app (Payments page, Invoices page, project page).`;
}

type InMsg = { role: "user" | "assistant"; content: string };

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: company } = await supabase.from("companies").select("name").limit(1).maybeSingle();
  if (!company) return NextResponse.json({ error: "No company" }, { status: 400 });

  const { messages, lang: rawLang, mode: rawMode } = (await req.json()) as { messages: InMsg[]; lang?: string; mode?: string };
  const mode = rawMode === "accurate" ? "accurate" : "fast";
  const lang = rawLang === "zh" ? "zh" : "en";
  // Chat history is kept only for conversational context — never as a data source.
  const history: ChatMessage[] = (messages ?? []).slice(-12).filter((m) => m.content?.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }) as ChatMessage);
  const convo: ChatMessage[] = [{ role: "system", content: systemPrompt(company.name, lang, mode) }, ...history];
  const lookups: string[] = [];

  try {
    for (let step = 0; step < 6; step++) {
      const { message, model } = await chatCompletion({ messages: convo, tools: TOOL_DEFS, max_tokens: mode === "accurate" ? 2000 : 1200, mode });
      if (!message.tool_calls?.length) {
        return NextResponse.json({ reply: message.content ?? "", lookups, model, mode });
      }
      convo.push({ role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls });
      for (const call of message.tool_calls) {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { /* empty args */ }
        lookups.push(describeToolCall(call.function.name, args, lang));
        let result: unknown;
        try { result = await runTool(supabase, call.function.name, args); }
        catch (e) { result = { error: e instanceof Error ? e.message : String(e) }; }
        convo.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 30000) });
      }
    }
    return NextResponse.json({ reply: lang === "zh" ? "抱歉，这个问题需要查询太多次。能否问得更具体一些？" : "Sorry — that question needed too many lookups. Could you make it more specific?", lookups });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: e instanceof AIConfigError ? 503 : 500 });
  }
}
