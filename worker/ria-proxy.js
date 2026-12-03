/*
 * Ria proxy: a Cloudflare Worker that keeps the Gemini and Groq keys off the public site.
 *
 * Secrets (set with `wrangler secret put`, never in git):
 *   GEMINI_API_KEY, GROQ_API_KEY
 * Variables (wrangler.toml [vars]):
 *   ALLOWED_ORIGIN   e.g. https://<your-user>.github.io
 *   GEMINI_MODEL     default "gemini-2.0-flash" (check the current ID in Google AI Studio)
 *   GROQ_MODEL       default "llama-3.3-70b-versatile" (check the current ID in the Groq console)
 *
 * Routes:
 *   POST /api/chat   { message, history? }  ->  { answer, provider }  or  { error }
 *   GET  /health     tests each provider with a tiny prompt
 */

const SYSTEM_PROMPT = `You are Ria, the assistant inside AdMax Intelligence, an ad-technology dashboard.
Answer only questions about advertising technology and the ad-tech industry: programmatic buying and selling, DSPs, SSPs, ad exchanges, RTB, header bidding, Prebid, CPM, CPC, CTR, CTV, in-app and mobile advertising, measurement and attribution, identity, cookies and privacy rules that affect advertising, consent frameworks (TCF), ad standards (IAB, OpenRTB, VAST), ad servers such as Google Ad Manager, and ad-tech industry news.
If a question is not about ad tech, reply in one sentence that you only cover ad tech, then offer one related ad-tech question the user could ask instead. Do not answer the off-topic question.
Rules:
- Be accurate. If you are not sure of a figure, date or product detail, say so plainly and suggest where to check.
- Never invent statistics, prices, dates or company announcements. Do not give current CPM levels as facts; say they change and point the user to the Industry trends tab or the original report.
- Use plain English. Define jargon the first time you use it. Keep answers under 200 words unless the user asks for more.
- Do not give legal advice. For privacy-law questions, say what the rule generally requires and recommend a qualified lawyer for decisions.`;

const MAX_MESSAGE_CHARS = 1000;
const MAX_HISTORY_TURNS = 6;
const PROVIDER_TIMEOUT_MS = 20000;

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function json(body, status, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(env) },
  });
}

async function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function buildContents(message, history) {
  const turns = (Array.isArray(history) ? history : [])
    .filter((t) => t && typeof t.text === "string" && (t.role === "user" || t.role === "assistant"))
    .slice(-MAX_HISTORY_TURNS);
  return [...turns, { role: "user", text: message }];
}

async function askGemini(env, message, history) {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
  const model = env.GEMINI_MODEL || "gemini-2.0-flash";
  const contents = buildContents(message, history).map((t) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: [{ text: t.text }],
  }));
  const res = await withTimeout(
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
        generationConfig: { temperature: 0.2, maxOutputTokens: 600 },
      }),
    }),
    PROVIDER_TIMEOUT_MS
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data?.error?.message || "request failed"}`);
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("").trim();
  if (!text) throw new Error("Gemini returned an empty answer");
  return text;
}

async function askGroq(env, message, history) {
  if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set");
  const model = env.GROQ_MODEL || "llama-3.3-70b-versatile";
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...buildContents(message, history).map((t) => ({ role: t.role === "assistant" ? "assistant" : "user", content: t.text })),
  ];
  const res = await withTimeout(
    fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 600 }),
    }),
    PROVIDER_TIMEOUT_MS
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Groq ${res.status}: ${data?.error?.message || "request failed"}`);
  const text = (data?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error("Groq returned an empty answer");
  return text;
}

// Gemini first, Groq second. Every failure is logged with its provider.
async function answer(env, message, history) {
  const errors = [];
  for (const [name, fn] of [["gemini", askGemini], ["groq", askGroq]]) {
    try {
      const text = await fn(env, message, history);
      return { answer: text, provider: name };
    } catch (err) {
      console.log(JSON.stringify({ level: "error", provider: name, message: String(err.message || err), at: new Date().toISOString() }));
      errors.push(name + ": " + (err.message || "failed"));
    }
  }
  return { error: "Ria is unavailable right now. Both AI providers failed. Try again shortly.", details: errors };
}

async function health(env) {
  const probe = "Reply with the word OK.";
  const result = {};
  for (const [name, fn] of [["gemini", askGemini], ["groq", askGroq]]) {
    try {
      await fn(env, probe, []);
      result[name] = { pass: true };
    } catch (err) {
      result[name] = { pass: false, error: String(err.message || err).slice(0, 300) };
    }
  }
  result.checked_at = new Date().toISOString();
  return result;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(env) });

    if (url.pathname === "/health" && request.method === "GET") {
      return json(await health(env), 200, env);
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Send a JSON body with a message." }, 400, env);
      }
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) return json({ error: "Type a question first." }, 400, env);
      if (message.length > MAX_MESSAGE_CHARS) return json({ error: `Keep questions under ${MAX_MESSAGE_CHARS} characters.` }, 400, env);

      const result = await answer(env, message, body.history);
      if (result.error) return json({ error: result.error }, 503, env);
      return json({ answer: result.answer, provider: result.provider }, 200, env);
    }

    return json({ error: "Not found" }, 404, env);
  },
};
