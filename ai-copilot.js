/* ReleaseTrack — AI Copilot Client (Vercel /api/ai OR Supabase Edge Function) */
(() => {
  "use strict";

  const AI_CONFIG_KEY = "releasetrack_ai_config_v1";
  const DEFAULT_SUPABASE_FN_URL =
    "https://jhpgvlwomaysqqcrimuz.supabase.co/functions/v1/releasetrack-ai";

  function loadConfig() {
    try {
      const raw = localStorage.getItem(AI_CONFIG_KEY);
      if (!raw) {
        return { backend: "vercel", supabaseFnUrl: DEFAULT_SUPABASE_FN_URL };
      }
      const cfg = JSON.parse(raw);
      return {
        backend: cfg.backend === "supabase" ? "supabase" : "vercel",
        supabaseFnUrl: cfg.supabaseFnUrl || DEFAULT_SUPABASE_FN_URL,
      };
    } catch {
      return { backend: "vercel", supabaseFnUrl: DEFAULT_SUPABASE_FN_URL };
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(cfg));
  }

  function getEndpoint(cfg, syncCfg) {
    if (cfg.backend === "supabase") {
      if (cfg.supabaseFnUrl) return cfg.supabaseFnUrl.trim();
      if (syncCfg?.url) return `${syncCfg.url.replace(/\/+$/, "")}/functions/v1/releasetrack-ai`;
      return DEFAULT_SUPABASE_FN_URL;
    }
    return "./api/ai";
  }

  function buildHeaders(cfg, syncCfg) {
    const h = { "Content-Type": "application/json" };
    if (cfg.backend === "supabase" && syncCfg?.anonKey) {
      h.apikey = syncCfg.anonKey;
      if (!syncCfg.anonKey.startsWith("sb_")) {
        h.Authorization = `Bearer ${syncCfg.anonKey}`;
      }
    }
    return h;
  }

  function compactContext(state) {
    return {
      versions: (state.versions || []).map((v) => ({
        name: v.name,
        status: v.status,
        summary: v.summary,
        uatDate: v.uatDate,
        preprodDate: v.preprodDate,
        prodDate: v.prodDate,
      })),
      items: (state.items || []).slice(0, 60).map((i) => ({
        refId: i.refId,
        title: i.title,
        type: i.type,
        env: i.env,
        status: i.status,
        priority: i.priority,
        owner: i.owner,
        targetDate: i.targetDate,
        version: (state.versions || []).find((v) => v.id === i.versionId)?.name || "",
      })),
      sprints: (state.sprints || []).slice(0, 8).map((s) => ({
        name: s.name,
        status: s.status,
        goal: s.goal,
        startDate: s.startDate,
        endDate: s.endDate,
      })),
      sprintTasks: (state.sprintTasks || []).slice(0, 50).map((t) => ({
        sprint: (state.sprints || []).find((s) => s.id === t.sprintId)?.name || "",
        refId: t.refId,
        title: t.title,
        owner: t.owner,
        points: t.points,
        status: t.status,
      })),
      personalTasks: (state.personalTasks || []).slice(0, 30).map((p) => ({
        title: p.title,
        dueDate: p.dueDate,
        reminderTime: p.reminderTime,
        repeatDaily: p.repeatDaily,
        done: p.done,
      })),
    };
  }

  async function requestAI({ mode, input, state, format, syncCfg }) {
    const cfg = loadConfig();
    const url = getEndpoint(cfg, syncCfg);
    const res = await fetch(url, {
      method: "POST",
      headers: buildHeaders(cfg, syncCfg),
      body: JSON.stringify({
        mode,
        input,
        format: format || "whatsapp",
        context: compactContext(state),
      }),
    });

    const data = await res.json().catch(() => null);
    if (!data) {
      throw new Error(
        res.status === 404
          ? "AI endpoint not reachable on local static server — works once deployed on Vercel or using the Supabase Edge Function backend."
          : `AI request failed (${res.status}).`
      );
    }
    if (!res.ok || !data.ok) {
      const err = new Error(data.message || `AI request failed (${res.status}).`);
      err.needsKey = Boolean(data.needsKey);
      throw err;
    }
    return data;
  }

  async function checkStatus(syncCfg) {
    const cfg = loadConfig();
    const url = getEndpoint(cfg, syncCfg);
    const res = await fetch(url, {
      method: "GET",
      headers: buildHeaders(cfg, syncCfg),
    });
    if (!res.ok) return { ok: false, configured: false, backend: cfg.backend };
    return res.json();
  }

  window.ReleaseAI = {
    loadConfig,
    saveConfig,
    requestAI,
    checkStatus,
    DEFAULT_SUPABASE_FN_URL,
  };
})();
