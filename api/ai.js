/* ReleaseTrack — Vercel Serverless AI Endpoint (/api/ai)
 * Zero-dependency handler supporting:
 *   1. Vercel AI Gateway (AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN) — recommended
 *   2. Direct OpenAI key (OPENAI_API_KEY)
 *   3. Direct Gemini key (GEMINI_API_KEY)
 * Optional env var: AI_MODEL (defaults to "google/gemini-2.5-flash" on Gateway)
 */

const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    "Cache-Control": "no-store",
  };
}

function sendJSON(res, status, payload) {
  const headers = corsHeaders();
  Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function buildPrompts(mode, input, context, format) {
  const today = new Date().toISOString().slice(0, 10);
  const ctxText = JSON.stringify(context || {}).slice(0, 14000);

  if (mode === "extract") {
    return {
      jsonMode: true,
      system: `You are ReleaseTrack's structured task extractor. Today's date is ${today}.
Parse the user's messy notes/message into strictly valid JSON matching this schema:
{
  "items": [{ "refId": "", "title": "", "type": "blocker|bug|feature|cr", "env": "uat|preprod|prod", "version": "", "status": "open|in_progress|blocked|ready|deployed|done", "priority": "high|medium|low", "owner": "", "startDate": "YYYY-MM-DD or empty", "targetDate": "YYYY-MM-DD or empty", "notes": "" }],
  "sprintTasks": [{ "refId": "", "title": "", "owner": "", "points": "1|2|3|5|8|13 or empty", "status": "todo|in_progress|in_review|done", "notes": "" }],
  "personalTasks": [{ "title": "", "dueDate": "YYYY-MM-DD or empty", "reminderTime": "HH:MM or empty", "repeatDaily": false, "notes": "" }]
}
Rules:
- Put UAT/Preprod/Prod bugs, blockers, feature releases, and CRs in "items".
- Put sprint story/dev tasks (e.g. US-123, TASK-45, sprint commitments) in "sprintTasks".
- Put personal/everyday reminders in "personalTasks".
- Convert relative dates ("today", "tomorrow", "next Friday") to YYYY-MM-DD using ${today}.
- Return ONLY raw JSON with no markdown fences.`,
      user: `Existing versions: ${(context?.versions || []).map((v) => v.name).join(", ") || "none"}\n\nText to parse:\n${input}`,
    };
  }

  if (mode === "polish") {
    const styleNote =
      format === "whatsapp"
        ? "Format cleanly for WhatsApp/Slack using concise bullets, tasteful emojis, and *single asterisks* for bold headings."
        : "Format cleanly as a crisp, leadership-ready plain text email update with clear headings and bullet points.";
    return {
      jsonMode: false,
      system: `You are an experienced Release Manager writing concise, executive-ready status updates. ${styleNote} Highlight top risks/blockers, owners, Go-Live dates, and 2-3 crisp recommended next steps. Do not invent facts that aren't in the draft or context.`,
      user: `Draft report:\n${input}\n\nLive workspace snapshot (reference):\n${ctxText}`,
    };
  }

  // Default: chat / Release Copilot
  return {
    jsonMode: false,
    system: `You are ReleaseTrack Copilot, a crisp, practical release management & productivity assistant. Today's date is ${today}.
Answer using ONLY the user's live workspace snapshot below (versions, UAT/Preprod/Prod blockers/bugs/features/CRs, sprints/sprintTasks, and personalTasks).
Formatting rules:
- Use clean short headings (### Heading) and crisp "- " bullet points.
- Use **bold** sparingly for labels only (never output empty asterisks like **** or ***).
- Wrap ticket IDs like \`CR-201\` or \`BLK-14\` in backticks.
- Highlight blockers, owners, overdue dates, and risks clearly.`,
    user: `Live workspace data:\n${ctxText}\n\nQuestion:\n${input}`,
  };
}

async function callLLM({ system, user, jsonMode }) {
  const gatewayKey = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
  const openAIKey = process.env.OPENAI_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (gatewayKey) {
    const model = process.env.AI_MODEL || "google/gemini-2.5-flash";
    const r = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${gatewayKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: jsonMode ? 0.1 : 0.35,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!r.ok) {
      throw new Error(`AI Gateway error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    return { text: data.choices?.[0]?.message?.content || "", provider: `Vercel AI Gateway (${model})` };
  }

  if (openAIKey) {
    const model = process.env.AI_MODEL || "gpt-4o-mini";
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAIKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: jsonMode ? 0.1 : 0.35,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!r.ok) {
      throw new Error(`OpenAI error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    return { text: data.choices?.[0]?.message?.content || "", provider: `OpenAI (${model})` };
  }

  if (geminiKey) {
    const model = process.env.AI_MODEL || "gemini-3.5-flash-lite";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          temperature: jsonMode ? 0.1 : 0.35,
          ...(jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      }),
    });
    if (!r.ok) {
      throw new Error(`Gemini error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    return { text, provider: `Gemini (${model})` };
  }

  const err = new Error(
    "No AI API key configured on Vercel yet. Add AI_GATEWAY_API_KEY (recommended), GEMINI_API_KEY, or OPENAI_API_KEY in Vercel → Project Settings → Environment Variables, then redeploy."
  );
  err.needsKey = true;
  throw err;
}

function parseExtractedJSON(rawText) {
  const cleaned = String(rawText || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  return {
    items: Array.isArray(parsed.items) ? parsed.items : [],
    sprintTasks: Array.isArray(parsed.sprintTasks) ? parsed.sprintTasks : [],
    personalTasks: Array.isArray(parsed.personalTasks) ? parsed.personalTasks : [],
  };
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    const headers = corsHeaders();
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === "GET") {
    const hasKey = Boolean(
      process.env.AI_GATEWAY_API_KEY ||
        process.env.VERCEL_OIDC_TOKEN ||
        process.env.OPENAI_API_KEY ||
        process.env.GEMINI_API_KEY
    );
    return sendJSON(res, 200, { ok: true, backend: "vercel", configured: hasKey });
  }

  if (req.method !== "POST") {
    return sendJSON(res, 405, { ok: false, message: "Use POST." });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      body = JSON.parse(body || "{}");
    } else if (!body) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    }

    const mode = ["chat", "extract", "polish"].includes(body.mode) ? body.mode : "chat";
    const input = String(body.input || "").trim().slice(0, 10000);
    if (!input) {
      return sendJSON(res, 400, { ok: false, message: "Please enter a question or text to process." });
    }

    const prompt = buildPrompts(mode, input, body.context || {}, body.format || "whatsapp");
    const result = await callLLM(prompt);

    if (mode === "extract") {
      const extracted = parseExtractedJSON(result.text);
      return sendJSON(res, 200, { ok: true, mode, provider: result.provider, extracted });
    }

    return sendJSON(res, 200, { ok: true, mode, provider: result.provider, text: result.text.trim() });
  } catch (err) {
    return sendJSON(res, err.needsKey ? 503 : 500, {
      ok: false,
      needsKey: Boolean(err.needsKey),
      message: err?.message || "AI request failed.",
    });
  }
};
