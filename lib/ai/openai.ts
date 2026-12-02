import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** Minimal OpenAI Chat Completions client (fetch-based, no SDK). Server-side only. */
export type ChatMessage =
  | { role: "system" | "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } }
  | { type: "file"; file: { filename: string; file_data: string } };

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ToolDef = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };

export class AIConfigError extends Error {}

export type AIMode = "fast" | "accurate";

export const NO_KEY_MESSAGE = "Add your own Google Gemini API key in Settings to use AI features.";

/**
 * The signed-in company's own Gemini key (Settings → AI). Every account uses its own key,
 * so AI usage is never charged to the app owner. Server env keys are deliberately NOT used.
 * Row-level security limits the lookup to the caller's company.
 */
export const companyGeminiKey = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("company_ai_keys").select("gemini_api_key").limit(1).maybeSingle();
  return data?.gemini_api_key?.trim() || null;
});

/**
 * Google Gemini with the company's own key. Called through Google's OpenAI-compatible
 * endpoint for chat, so the chat / tool-calling code is shared.
 */
export async function aiProvider(mode?: AIMode): Promise<{ name: "openai" | "gemini"; key: string; baseUrl: string; model: string } | null> {
  const key = await companyGeminiKey();
  if (!key) return null;
  const model = mode === "fast" ? process.env.GEMINI_FAST_MODEL || "gemini-flash-lite-latest"
    : mode === "accurate" ? process.env.GEMINI_ACCURATE_MODEL || process.env.GEMINI_MODEL || "gemini-flash-latest"
    : process.env.GEMINI_MODEL || "gemini-flash-latest";
  return { name: "gemini", key, baseUrl: process.env.GEMINI_OPENAI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai", model };
}

export async function aiConfigured() {
  return (await aiProvider()) !== null;
}

export async function aiLabel() {
  const p = await aiProvider();
  return p ? `${p.name === "gemini" ? "Google Gemini" : "OpenAI"} · ${p.model}` : null;
}

/** Check a Gemini key works before saving it. Returns an error message, or null if OK. */
export async function verifyGeminiKey(key: string): Promise<string | null> {
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(10_000), cache: "no-store",
    });
    if (res.ok) return null;
    if (res.status === 400 || res.status === 401 || res.status === 403) return "Google rejected this API key. Copy it again from Google AI Studio.";
    return null; // Google busy / rate limited: the key itself may be fine, so accept it
  } catch {
    return null; // network hiccup: don't block saving
  }
}

export async function chatCompletion(body: {
  messages: ChatMessage[];
  tools?: ToolDef[];
  response_format?: Record<string, unknown>;
  temperature?: number;
  max_tokens?: number;
  mode?: AIMode;
}): Promise<{ message: { content: string | null; tool_calls?: ToolCall[] }; finish_reason: string; model: string }> {
  const { mode, ...req } = body;
  let p = await aiProvider(mode);
  if (!p) throw new AIConfigError(NO_KEY_MESSAGE);
  let res: Response;
  const send = (fast: boolean) => (p!.name === "gemini" ? (fn: (m: string) => Promise<Response>) => geminiWithRetry(p!.model, fn) : (fn: (m: string) => Promise<Response>) => fn(p!.model))((m) => fetch(`${p!.baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(55_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${p!.key}` },
    // Gemini's function schemas don't accept "additionalProperties", so drop it there.
    // reasoning_effort "low" = less internal "thinking" = faster. Accurate mode lets it think.
    body: JSON.stringify({ model: m, temperature: 0, ...req,
      ...(p!.name === "gemini" && req.tools ? { tools: stripKey(req.tools, "additionalProperties") } : {}),
      ...(p!.name === "gemini" && fast ? { reasoning_effort: "low" } : {}) }),
  }));
  try {
    const fast = mode !== "accurate";
    res = await send(fast);
    if (res.status === 400 && p.name === "gemini" && fast) res = await send(false);
    // fast model not available on this account → fall back to the normal model
    if ((res.status === 404 || res.status === 400) && mode === "fast") {
      p = await aiProvider();
      if (p) res = await send(false);
    }
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new Error("The AI took too long to respond. Please try again.");
    throw e;
  }
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try { detail = JSON.parse(text).error?.message ?? text; } catch { /* keep raw */ }
    throw new Error(friendlyAIError(res.status, detail));
  }
  const json = await res.json();
  return { message: json.choices[0].message, finish_reason: json.choices[0].finish_reason, model: p!.model };
}

export function friendlyAIError(status: number, detail: string) {
  if (status === 503) return "Google's AI is very busy right now (high demand). It was retried automatically — please try again in a minute.";
  if (status === 429) return "The AI service's free limit was reached. Wait a minute (or until tomorrow for daily limits) and try again.";
  if (status === 401 || status === 403) return "Your Gemini API key was rejected. Check it in Settings → AI.";
  if (status === 404) return `AI model not found: ${detail.slice(0, 200)}. Check GEMINI_MODEL.`;
  return `AI request failed (${status}): ${detail.slice(0, 300)}`;
}

function stripKey<T>(v: T, key: string): T {
  if (Array.isArray(v)) return v.map((x) => stripKey(x, key)) as T;
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).filter(([k]) => k !== key).map(([k, x]) => [k, stripKey(x, key)])) as T;
  }
  return v;
}

/** Gemini sometimes answers 503 "high demand". Wait and retry, then try the lighter model. */
export async function geminiWithRetry(model: string, run: (model: string) => Promise<Response>): Promise<Response> {
  const fallback = process.env.GEMINI_FAST_MODEL || "gemini-flash-lite-latest";
  const plan = [model, model, ...(fallback !== model ? [fallback] : [])];
  let res: Response | null = null;
  for (let i = 0; i < plan.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, i === 1 ? 2000 : 1000));
    res = await run(plan[i]);
    if (res.status !== 503 && res.status !== 500) return res;
  }
  return res!;
}
