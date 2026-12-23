/* ReleaseTrack — Optional Zero-Dependency Supabase Cloud Sync (Offline-First) */
(() => {
  "use strict";

  const SYNC_CONFIG_KEY = "releasetrack_sync_config_v1";
  const TABLE = "releasetrack_workspaces";

  function loadConfig() {
    try {
      const raw = localStorage.getItem(SYNC_CONFIG_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      if (!cfg || !cfg.url || !cfg.anonKey || !cfg.workspaceId) return null;
      return {
        url: String(cfg.url).trim().replace(/\/+$/, ""),
        anonKey: String(cfg.anonKey).trim(),
        workspaceId: String(cfg.workspaceId).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
        enabled: cfg.enabled !== false,
        lastSyncedAt: cfg.lastSyncedAt || null,
        pendingPush: Boolean(cfg.pendingPush),
      };
    } catch {
      return null;
    }
  }

  function saveConfig(cfg) {
    if (!cfg) {
      localStorage.removeItem(SYNC_CONFIG_KEY);
      return;
    }
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(cfg));
  }

  function isValidUrl(url) {
    try {
      const u = new URL(url);
      return u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1";
    } catch {
      return false;
    }
  }

  function headers(cfg, extra = {}) {
    const h = {
      apikey: cfg.anonKey,
      "Content-Type": "application/json",
      ...extra,
    };
    // Only send legacy JWT keys in Authorization header; modern sb_publishable_ keys use apikey only
    if (!cfg.anonKey.startsWith("sb_")) {
      h.Authorization = `Bearer ${cfg.anonKey}`;
    }
    return h;
  }

  async function pullWorkspace(cfg) {
    const endpoint =
      `${cfg.url}/rest/v1/${TABLE}` +
      `?workspace_id=eq.${encodeURIComponent(cfg.workspaceId)}` +
      `&select=workspace_id,data,updated_at`;

    const res = await fetch(endpoint, {
      method: "GET",
      headers: headers(cfg),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      if (res.status === 404 || /relation .* does not exist/i.test(detail)) {
        throw new Error(
          `Table "${TABLE}" not found. Run supabase-schema.sql in your Supabase SQL Editor first.`
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error("Invalid Supabase anon key or blocked by Row Level Security policy.");
      }
      throw new Error(`Sync pull failed (${res.status}).`);
    }

    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows[0];
  }

  async function pushWorkspace(cfg, data) {
    const nowIso = new Date().toISOString();
    const endpoint = `${cfg.url}/rest/v1/${TABLE}?on_conflict=workspace_id`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: headers(cfg, {
        Prefer: "resolution=merge-duplicates,return=representation",
      }),
      body: JSON.stringify([
        {
          workspace_id: cfg.workspaceId,
          data,
          updated_at: nowIso,
        },
      ]),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      if (res.status === 404 || /relation .* does not exist/i.test(detail)) {
        throw new Error(
          `Table "${TABLE}" not found. Run supabase-schema.sql in your Supabase SQL Editor first.`
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error("Invalid Supabase anon key or blocked by Row Level Security policy.");
      }
      throw new Error(`Sync push failed (${res.status}).`);
    }

    const rows = await res.json().catch(() => []);
    return (Array.isArray(rows) && rows[0]) || { updated_at: nowIso };
  }

  const SCHEMA_SQL = `-- Run this once in your Supabase Dashboard -> SQL Editor
-- Creates the workspace sync table used by ReleaseTrack

create table if not exists public.releasetrack_workspaces (
  workspace_id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.releasetrack_workspaces enable row level security;

-- Starter policy allowing sync by workspace_id (use a hard-to-guess Workspace ID,
-- or restrict to authenticated users if storing confidential company data).
drop policy if exists "releasetrack_anon_rw" on public.releasetrack_workspaces;
create policy "releasetrack_anon_rw"
  on public.releasetrack_workspaces
  for all
  to anon, authenticated
  using (true)
  with check (true);`;

  window.ReleaseCloudSync = {
    loadConfig,
    saveConfig,
    isValidUrl,
    pullWorkspace,
    pushWorkspace,
    SCHEMA_SQL,
    TABLE,
  };
})();
