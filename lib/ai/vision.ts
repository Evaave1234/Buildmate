import "server-only";
import { aiProvider, chatCompletion, friendlyAIError, geminiWithRetry, AIConfigError, type ContentPart } from "./openai";

/**
 * Send one PDF or image to the configured AI (Gemini or OpenAI) and get JSON back
 * that follows `schema`. Shared by document reading; invoice reading has its own copy.
 */
export async function readDocumentJson<T>(opts: {
  file: { data: Buffer; mimeType: string; fileName: string };
  system: string;
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<T> {
  const p = aiProvider();
  if (!p) throw new AIConfigError("AI is not configured: add GEMINI_API_KEY (free) or OPENAI_API_KEY to .env.local.");
  try {
    return p.name === "gemini" ? await viaGemini<T>(p.key, p.model, opts) : await viaOpenAI<T>(opts);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error("The AI took too long to respond. Please try again.");
    }
    throw e;
  }
}

function parseJson<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (m) return JSON.parse(m[0]);
  throw new Error("The AI's answer wasn't valid data. Please try again.");
}

async function viaGemini<T>(key: string, model: string, o: Parameters<typeof readDocumentJson>[0]): Promise<T> {
  const base = process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta";
  // Faster: ask the model not to "think" at length. Different Gemini versions use different
  // settings, so try the newer one, then the older one, then none.
  const thinking = [{ thinkingConfig: { thinkingLevel: "low" } }, { thinkingConfig: { thinkingBudget: 0 } }, {}];
  let level = 0;
  const call = (withSchema: boolean) => geminiWithRetry(model, (m) => fetch(`${base}/models/${encodeURIComponent(m)}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(55_000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: o.system }] },
      contents: [{ role: "user", parts: [
        { text: withSchema ? o.prompt : `${o.prompt}\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(o.schema)}` },
        { inline_data: { mime_type: o.file.mimeType, data: o.file.data.toString("base64") } },
      ] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", ...(withSchema ? { responseJsonSchema: o.schema } : {}), ...thinking[level] },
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
  if (!text) throw new Error("The AI returned nothing for this document.");
  return parseJson<T>(text);
}

async function viaOpenAI<T>(o: Parameters<typeof readDocumentJson>[0]): Promise<T> {
  const b64 = o.file.data.toString("base64");
  const docPart: ContentPart = o.file.mimeType === "application/pdf"
    ? { type: "file", file: { filename: o.file.fileName || "document.pdf", file_data: `data:application/pdf;base64,${b64}` } }
    : { type: "image_url", image_url: { url: `data:${o.file.mimeType};base64,${b64}`, detail: "high" } };
  const { message } = await chatCompletion({
    messages: [{ role: "system", content: o.system }, { role: "user", content: [{ type: "text", text: o.prompt }, docPart] }],
    response_format: { type: "json_schema", json_schema: { name: o.schemaName, strict: true, schema: o.schema } },
    max_tokens: o.maxTokens ?? 6000,
  });
  if (!message.content) throw new Error("The AI returned nothing for this document.");
  return parseJson<T>(message.content);
}
