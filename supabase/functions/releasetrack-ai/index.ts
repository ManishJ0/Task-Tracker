import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* ReleaseTrack — Supabase Edge Function AI Endpoint (releasetrack-ai)
 * Set ONE secret in Supabase Dashboard -> Edge Functions -> Secrets:
 *   - AI_GATEWAY_API_KEY (Vercel AI Gateway, recommended)
 *   - GEMINI_API_KEY
 *   - OPENAI_API_KEY
 * Optional secret: AI_MODEL
 */

const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
  "Cache-Control": "no-store",
};

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function buildPrompts(mode: string, input: string, context: Record<string, unknown>, format: string) {
  const today = new Date().toISOString().slice(0, 10);
  const ctxText = JSON.stringify(context || {}).slice(0, 14000);
  const versions = Array.isArray(context?.versions)
    ? (context.versions as Array<{ name?: string }>).map((v) => v.name || "").filter(Boolean).join(", ")
    : "none";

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
      user: `Existing versions: ${versions || "none"}\n\nText to parse:\n${input}`,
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

async function callLLM(prompt: { system: string; user: string; jsonMode: boolean }) {
  const gatewayKey = Deno.env.get("AI_GATEWAY_API_KEY");
  const openAIKey = Deno.env.get("OPENAI_API_KEY");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  const customModel = Deno.env.get("AI_MODEL");

  if (gatewayKey) {
    const model = customModel || "google/gemini-2.5-flash";
    const r = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${gatewayKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: prompt.jsonMode ? 0.1 : 0.35,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      }),
    });
    if (!r.ok) {
      throw new Error(`AI Gateway error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    return {
      text: data.choices?.[0]?.message?.content || "",
      provider: `Vercel AI Gateway (${model})`,
    };
  }

  if (openAIKey) {
    const model = customModel || "gpt-4o-mini";
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAIKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: prompt.jsonMode ? 0.1 : 0.35,
        ...(prompt.jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      }),
    });
    if (!r.ok) {
      throw new Error(`OpenAI error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    return {
      text: data.choices?.[0]?.message?.content || "",
      provider: `OpenAI (${model})`,
    };
  }

  if (geminiKey) {
    const model = customModel || "gemini-3.5-flash-lite";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: "user", parts: [{ text: prompt.user }] }],
        generationConfig: {
          temperature: prompt.jsonMode ? 0.1 : 0.35,
          ...(prompt.jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      }),
    });
    if (!r.ok) {
      throw new Error(`Gemini error (${r.status}): ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p: { text?: string }) => p.text || "")
      .join("");
    return { text, provider: `Gemini (${model})` };
  }

  const err = new Error(
    "No AI secret set on Supabase yet. Add AI_GATEWAY_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY under Supabase Dashboard → Edge Functions → Secrets."
  ) as Error & { needsKey?: boolean };
  err.needsKey = true;
  throw err;
}

function parseExtracted(raw: string) {
  const cleaned = String(raw || "")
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method === "GET") {
    const configured = Boolean(
      Deno.env.get("AI_GATEWAY_API_KEY") ||
        Deno.env.get("OPENAI_API_KEY") ||
        Deno.env.get("GEMINI_API_KEY")
    );
    return jsonResponse(200, { ok: true, backend: "supabase", configured });
  }

  if (req.method !== "POST") {
    return jsonResponse(405, { ok: false, message: "Use POST." });
  }

  try {
    const body = await req.json();
    const mode = ["chat", "extract", "polish"].includes(body?.mode) ? body.mode : "chat";
    const input = String(body?.input || "").trim().slice(0, 10000);
    if (!input) {
      return jsonResponse(400, { ok: false, message: "Please enter a question or text to process." });
    }

    const prompt = buildPrompts(mode, input, body?.context || {}, body?.format || "whatsapp");
    const result = await callLLM(prompt);

    if (mode === "extract") {
      return jsonResponse(200, {
        ok: true,
        mode,
        provider: result.provider,
        extracted: parseExtracted(result.text),
      });
    }

    return jsonResponse(200, {
      ok: true,
      mode,
      provider: result.provider,
      text: result.text.trim(),
    });
  } catch (err) {
    const e = err as Error & { needsKey?: boolean };
    return jsonResponse(e?.needsKey ? 503 : 500, {
      ok: false,
      needsKey: Boolean(e?.needsKey),
      message: e?.message || "AI request failed.",
    });
  }
});
