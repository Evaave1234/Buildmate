import "server-only";
import { aiProvider, chatCompletion, friendlyAIError, geminiWithRetry, AIConfigError, NO_KEY_MESSAGE, type AIMode } from "./openai";

/**
 * Text-in, JSON-out call to the company's chosen AI (its own key). Used by the risk
 * assessment, price estimate and report — all of which send already-extracted data,
 * never the original files. `mode: "fast"` = Gemini Flash Lite, "accurate" = Gemini Flash.
 */
export async function generateJson<T>(o: {
  system: string; prompt: string; schemaName: string; schema: Record<string, unknown>; mode: AIMode; maxTokens?: number;
}): Promise<{ data: T; model: string }> {
  const p = await aiProvider(o.mode);
  if (!p) throw new AIConfigError(NO_KEY_MESSAGE);
  try {
    if (p.name === "gemini") return { data: await viaGemini<T>(p.key, p.model, o), model: p.model };
    const { message, model } = await chatCompletion({
      mode: o.mode, max_tokens: o.maxTokens ?? 6000,
      messages: [{ role: "system", content: o.system }, { role: "user", content: o.prompt }],
      response_format: { type: "json_schema", json_schema: { name: o.schemaName, strict: true, schema: o.schema } },
    });
    if (!message.content) throw new Error("The AI returned nothing. Please try again.");
    return { data: parseJson<T>(message.content), model };
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new Error("The AI took too long to respond. Please try again.");
    throw e;
  }
}

async function viaGemini<T>(key: string, model: string, o: { system: string; prompt: string; schema: Record<string, unknown> }): Promise<T> {
  const base = process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta";
  const thinking = [{ thinkingConfig: { thinkingLevel: "low" } }, { thinkingConfig: { thinkingBudget: 0 } }, {}];
  let level = 0;
  const call = (withSchema: boolean) => geminiWithRetry(model, (m) => fetch(`${base}/models/${encodeURIComponent(m)}:generateContent`, {
    method: "POST", signal: AbortSignal.timeout(55_000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: o.system }] },
      contents: [{ role: "user", parts: [{ text: withSchema ? o.prompt : `${o.prompt}\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(o.schema)}` }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json", ...(withSchema ? { responseJsonSchema: o.schema } : {}), ...thinking[level] },
    }),
  }));
  let res = await call(true);
  while (res.status === 400 && level < thinking.length - 1) { level++; res = await call(true); }
  if (res.status === 400) res = await call(false);
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try { detail = JSON.parse(text).error?.message ?? text; } catch { /* keep raw */ }
    throw new Error(friendlyAIError(res.status, detail));
  }
  const json = await res.json();
  const text = (json.candidates?.[0]?.content?.parts ?? []).map((x: { text?: string }) => x.text ?? "").join("");
  if (!text) throw new Error("The AI returned nothing. Please try again.");
  return parseJson<T>(text);
}

function parseJson<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (m) return JSON.parse(m[0]);
  throw new Error("The AI's answer wasn't valid data. Please try again.");
}
