import "server-only";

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

/**
 * Which AI service to use. OpenAI if OPENAI_API_KEY is set; otherwise Google Gemini
 * (free tier available) if GEMINI_API_KEY is set. Gemini is called through Google's
 * OpenAI-compatible endpoint, so the chat / tool-calling code is shared.
 */
export type AIMode = "fast" | "accurate";

export function aiProvider(mode?: AIMode): { name: "openai" | "gemini"; key: string; baseUrl: string; model: string } | null {
  if (process.env.OPENAI_API_KEY) {
    const model = mode === "fast" ? process.env.OPENAI_FAST_MODEL || "gpt-4o-mini"
      : mode === "accurate" ? process.env.OPENAI_ACCURATE_MODEL || process.env.OPENAI_MODEL || "gpt-4o"
      : process.env.OPENAI_MODEL || "gpt-4o";
    return { name: "openai", key: process.env.OPENAI_API_KEY, baseUrl: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1", model };
  }
  if (process.env.GEMINI_API_KEY) {
    const model = mode === "fast" ? process.env.GEMINI_FAST_MODEL || "gemini-flash-lite-latest"
      : mode === "accurate" ? process.env.GEMINI_ACCURATE_MODEL || process.env.GEMINI_MODEL || "gemini-flash-latest"
      : process.env.GEMINI_MODEL || "gemini-flash-latest";
    return { name: "gemini", key: process.env.GEMINI_API_KEY, baseUrl: process.env.GEMINI_OPENAI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai", model };
  }
  return null;
}

export function aiConfigured() {
  return aiProvider() !== null;
}

export function aiLabel() {
  const p = aiProvider();
  return p ? `${p.name === "gemini" ? "Google Gemini" : "OpenAI"} · ${p.model}` : null;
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
  let p = aiProvider(mode);
  if (!p) throw new AIConfigError("AI is not configured: add GEMINI_API_KEY (free) or OPENAI_API_KEY to .env.local.");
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
      p = aiProvider();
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
  if (status === 401 || status === 403) return "The AI key was rejected. Check the key in .env.local.";
  if (status === 404) return `AI model not found: ${detail.slice(0, 200)}. Check GEMINI_MODEL / OPENAI_MODEL in .env.local.`;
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
