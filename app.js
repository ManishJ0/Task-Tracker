/* ReleaseTrack — Mobile-First Release & Environment Tracker (PWA) */
(() => {
  "use strict";

  const APP_VERSION = "3.5.1";
  const STORAGE_KEY = "releasetrack_state_v1";
  const THEME_KEY = "releasetrack_theme_v1";
  const SWIPE_HINT_KEY = "releasetrack_swipe_hint_v1";
  const NOTIF_PREFS_KEY = "releasetrack_notif_prefs_v1";
  const NOTIF_LOG_KEY = "releasetrack_notif_log_v1";

  const ENV_META = {
    uat: { label: "UAT", rank: 0 },
    preprod: { label: "Preprod", rank: 1 },
    prod: { label: "Prod", rank: 2 },
  };

  const TYPE_META = {
    blocker: { label: "Blocker", plural: "Blockers", rank: 0 },
    bug: { label: "Bug", plural: "Bugs", rank: 1 },
    feature: { label: "Feature", plural: "Features", rank: 2 },
    cr: { label: "CR", plural: "CRs", rank: 3 },
  };

  const STATUS_META = {
    open: { label: "Open", closed: false },
    in_progress: { label: "In Progress", closed: false },
    blocked: { label: "Blocked", closed: false },
    ready: { label: "Ready", closed: false },
    deployed: { label: "Deployed", closed: true },
    done: { label: "Done", closed: true },
    deferred: { label: "Deferred", closed: true },
  };

  const VER_STATUS_META = {
    planning: { label: "Planning", step: 0 },
    uat: { label: "In UAT", step: 1 },
    preprod: { label: "In Preprod", step: 2 },
    released: { label: "Released", step: 3 },
    delayed: { label: "Delayed", step: 1 },
  };

  const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

  const IMPORT_FIELDS = [
    { key: "refId", label: "ID / Ticket" },
    { key: "title", label: "Title *" },
    { key: "type", label: "Type" },
    { key: "env", label: "Environment" },
    { key: "version", label: "Version" },
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "owner", label: "Owner" },
    { key: "startDate", label: "Start Date" },
    { key: "targetDate", label: "Target / Timeline" },
    { key: "uatDate", label: "UAT Date" },
    { key: "preprodDate", label: "Preprod Date" },
    { key: "prodDate", label: "Prod Go-Live" },
    { key: "notes", label: "Notes" },
  ];

  // --- Date helpers ---
  function toISODate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  }

  function parseISO(iso) {
    if (!iso) return null;
    const [y, m, d] = String(iso).split("-").map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function todayISO() {
    return toISODate(new Date());
  }

  function addDays(iso, days) {
    const d = parseISO(iso) || new Date();
    d.setDate(d.getDate() + days);
    return toISODate(d);
  }

  function diffDays(targetISO, fromISO = todayISO()) {
    const a = parseISO(targetISO);
    const b = parseISO(fromISO);
    if (!a || !b) return null;
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  function formatDate(iso) {
    const d = parseISO(iso);
    if (!d) return "—";
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "2-digit" }),
    });
  }

  function formatRelative(iso) {
    const diff = diffDays(iso);
    if (diff === null) return "";
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    if (diff === -1) return "1d overdue";
    if (diff < -1) return `${Math.abs(diff)}d overdue`;
    return `In ${diff}d`;
  }

  function formatShortTs(ts) {
    if (!ts) return "";
    return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function uid(prefix = "i") {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function escapeHTML(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function haptic(ms = 12) {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(ms);
      } catch {
        // Unsupported
      }
    }
  }

  // --- Motion & Micro-Interaction Engine ---
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function positionBottomNavPill() {
    if (!el.bottomNav || !el.bottomNavPill) return;
    const active = el.bottomNav.querySelector(".bottom-nav-item.active");
    if (!active) return;
    const navRect = el.bottomNav.getBoundingClientRect();
    if (navRect.width === 0) return;
    const btnRect = active.getBoundingClientRect();
    el.bottomNavPill.style.width = `${btnRect.width}px`;
    el.bottomNavPill.style.transform = `translate3d(${btnRect.left - navRect.left - 5}px, 0, 0)`;
  }

  function animateCounters(root) {
    if (!root || prefersReducedMotion) return;
    root.querySelectorAll("[data-count-to]").forEach((node) => {
      const target = Number(node.dataset.countTo);
      if (!Number.isFinite(target)) return;
      const suffix = node.dataset.countSuffix || "";
      if (target === 0) {
        node.textContent = `0${suffix}`;
        return;
      }
      const start = performance.now();
      const duration = 560;
      const step = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        node.textContent = `${Math.round(target * eased)}${suffix}`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function runViewChoreography(container) {
    if (!container) return;
    // Trigger progress bars from 0 -> target width
    container.querySelectorAll(".progress-fill[data-progress]").forEach((bar) => {
      const pct = bar.dataset.progress;
      bar.style.width = "0%";
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          bar.style.width = `${pct}%`;
        });
      });
    });

    // Orchestrated stagger entrance
    if (!prefersReducedMotion) {
      const targets = container.querySelectorAll(
        ".env-card, .card, .upload-banner, .item-swipe-wrap, .item-card, .milestone-row, .tl-item, .version-card, .empty-state"
      );
      targets.forEach((node, idx) => {
        if (node.closest(".item-swipe-wrap") && node.classList.contains("item-card")) return;
        node.style.setProperty("--i", String(Math.min(idx, 12)));
        node.classList.add("anim-in");
      });
    }

    animateCounters(container);
  }

  function spawnRipple(btn, clientX, clientY) {
    if (!btn || prefersReducedMotion) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 0.6;
    const ripple = document.createElement("span");
    ripple.className = "btn-ripple";
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${(clientX || rect.left + rect.width / 2) - rect.left - size / 2}px`;
    ripple.style.top = `${(clientY || rect.top + rect.height / 2) - rect.top - size / 2}px`;
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 600);
  }

  function spawnConfetti(originX, originY) {
    if (!el.fxLayer || prefersReducedMotion) return;
    const colors = ["#3b82f6", "#8b5cf6", "#10b981", "#f59e0b", "#ec4899", "#06b6d4"];
    const x = originX ?? window.innerWidth / 2;
    const y = originY ?? window.innerHeight * 0.45;
    for (let i = 0; i < 18; i++) {
      const p = document.createElement("span");
      p.className = "fx-particle";
      const angle = (Math.PI * 2 * i) / 18 + (Math.random() - 0.5) * 0.35;
      const dist = 56 + Math.random() * 88;
      p.style.left = `${x}px`;
      p.style.top = `${y}px`;
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
      p.style.setProperty("--ty", `${Math.sin(angle) * dist + 28}px`);
      p.style.setProperty("--rot", `${(Math.random() - 0.5) * 420}deg`);
      el.fxLayer.appendChild(p);
      setTimeout(() => p.remove(), 750);
    }
  }

  function isClosedStatus(status) {
    return Boolean(STATUS_META[status]?.closed);
  }

  // --- Starter Data ---
  function createStarterState() {
    const today = todayISO();
    const v24Id = "ver_240";
    const v25Id = "ver_250";
    const now = Date.now();
    return {
      version: 1,
      versions: [
        {
          id: v24Id,
          name: "v2.4.0",
          summary: "SSO rollout, payment hardening & checkout CRs",
          status: "uat",
          uatDate: addDays(today, -5),
          preprodDate: addDays(today, 5),
          prodDate: addDays(today, 13),
        },
        {
          id: v25Id,
          name: "v2.5.0",
          summary: "Audit log exports & invoice PDF upgrades",
          status: "planning",
          uatDate: addDays(today, 18),
          preprodDate: addDays(today, 28),
          prodDate: addDays(today, 36),
        },
      ],
      items: [
        {
          id: uid(),
          refId: "BLK-14",
          title: "Payment webhook timeout on UAT gateway",
          type: "blocker",
          env: "uat",
          versionId: v24Id,
          status: "blocked",
          priority: "high",
          owner: "Riya",
          startDate: addDays(today, -3),
          targetDate: addDays(today, -1),
          notes: "Waiting on vendor sandbox firewall whitelist before UAT sign-off.",
          subtasks: [
            { id: uid("s"), title: "Share static egress IPs with vendor", done: true },
            { id: uid("s"), title: "Re-test webhook retry flow", done: false },
          ],
          createdAt: now - 5000_000,
        },
        {
          id: uid(),
          refId: "BLK-15",
          title: "Preprod SSL certificate renewal pending",
          type: "blocker",
          env: "preprod",
          versionId: v24Id,
          status: "open",
          priority: "high",
          owner: "DevOps",
          startDate: today,
          targetDate: addDays(today, 2),
          notes: "Required before switching preprod load tests on.",
          subtasks: [],
          createdAt: now - 4000_000,
        },
        {
          id: uid(),
          refId: "BUG-208",
          title: "Date filter off by 1 day on Safari timezone",
          type: "bug",
          env: "uat",
          versionId: v24Id,
          status: "in_progress",
          priority: "medium",
          owner: "Arjun",
          startDate: addDays(today, -2),
          targetDate: addDays(today, 1),
          notes: "Occurs when local timezone is ahead of UTC.",
          subtasks: [],
          createdAt: now - 3500_000,
        },
        {
          id: uid(),
          refId: "BUG-211",
          title: "Invoice PDF footer overlaps on multi-page orders",
          type: "bug",
          env: "preprod",
          versionId: v24Id,
          status: "ready",
          priority: "low",
          owner: "Meera",
          startDate: addDays(today, -4),
          targetDate: addDays(today, 3),
          notes: "Fix merged; awaiting QA retest in preprod.",
          subtasks: [],
          createdAt: now - 3000_000,
        },
        {
          id: uid(),
          refId: "FEAT-42",
          title: "Single Sign-On (SSO) login flow",
          type: "feature",
          env: "uat",
          versionId: v24Id,
          status: "in_progress",
          priority: "high",
          owner: "Karan",
          startDate: addDays(today, -8),
          targetDate: addDays(today, 4),
          notes: "Includes SAML fallback and session expiry notice.",
          subtasks: [
            { id: uid("s"), title: "IdP metadata configured", done: true },
            { id: uid("s"), title: "QA regression checklist", done: false },
          ],
          createdAt: now - 2500_000,
        },
        {
          id: uid(),
          refId: "FEAT-39",
          title: "Automated daily summary emails",
          type: "feature",
          env: "prod",
          versionId: v24Id,
          status: "deployed",
          priority: "medium",
          owner: "Meera",
          startDate: addDays(today, -12),
          targetDate: addDays(today, -3),
          notes: "Live in Prod; monitoring bounce rate.",
          subtasks: [],
          createdAt: now - 2000_000,
        },
        {
          id: uid(),
          refId: "CR-104",
          title: "Multi-currency tax rounding update",
          type: "cr",
          env: "uat",
          versionId: v24Id,
          status: "in_progress",
          priority: "medium",
          owner: "Riya",
          startDate: addDays(today, -4),
          targetDate: addDays(today, 6),
          notes: "Approved by finance; UAT sign-off needed before preprod cut.",
          subtasks: [],
          createdAt: now - 1500_000,
        },
        {
          id: uid(),
          refId: "CR-108",
          title: "Bulk CSV export for audit logs",
          type: "cr",
          env: "preprod",
          versionId: v25Id,
          status: "open",
          priority: "low",
          owner: "Karan",
          startDate: addDays(today, 8),
          targetDate: addDays(today, 22),
          notes: "Scoped for v2.5.0 release window.",
          subtasks: [],
          createdAt: now - 1000_000,
        },
      ],
      personalTasks: createStarterPersonalTasks(),
      ...createStarterSprints(),
    };
  }

  function createStarterSprints() {
    const today = todayISO();
    const s24 = "sp_24";
    const s23 = "sp_23";
    return {
      sprints: [
        {
          id: s24,
          name: "Sprint 24",
          goal: "Auth hardening, SSO rollout & checkout CRs",
          startDate: addDays(today, -6),
          endDate: addDays(today, 8),
          status: "active",
        },
        {
          id: s23,
          name: "Sprint 23",
          goal: "Core summary emails & reporting polish",
          startDate: addDays(today, -20),
          endDate: addDays(today, -7),
          status: "completed",
        },
      ],
      sprintTasks: [
        {
          id: uid("st"),
          sprintId: s24,
          refId: "US-412",
          title: "Implement SAML fallback flow for SSO login",
          owner: "Karan",
          points: "5",
          status: "in_progress",
          versionId: "ver_240",
          notes: "Paired with FEAT-42 in UAT.",
          createdAt: Date.now() - 5000_000,
          completedAt: null,
        },
        {
          id: uid("st"),
          sprintId: s24,
          refId: "TASK-88",
          title: "Add retry exponential backoff for payment webhook",
          owner: "Riya",
          points: "3",
          status: "in_review",
          versionId: "ver_240",
          notes: "Fixes BLK-14 once vendor firewall rule lands.",
          createdAt: Date.now() - 4000_000,
          completedAt: null,
        },
        {
          id: uid("st"),
          sprintId: s24,
          refId: "US-415",
          title: "Multi-currency rounding unit tests",
          owner: "Meera",
          points: "2",
          status: "todo",
          versionId: "ver_240",
          notes: "",
          createdAt: Date.now() - 3000_000,
          completedAt: null,
        },
        {
          id: uid("st"),
          sprintId: s23,
          refId: "US-398",
          title: "Automated daily summary email template",
          owner: "Meera",
          points: "5",
          status: "done",
          versionId: "ver_240",
          notes: "Shipped to Prod in v2.4.0.",
          createdAt: Date.now() - 18000_000,
          completedAt: Date.now() - 9000_000,
        },
        {
          id: uid("st"),
          sprintId: s23,
          refId: "TASK-74",
          title: "Archive old audit logs query optimization",
          owner: "Arjun",
          points: "3",
          status: "done",
          versionId: "ver_240",
          notes: "Reduced P95 from 820ms to 110ms.",
          createdAt: Date.now() - 17000_000,
          completedAt: Date.now() - 8000_000,
        },
      ],
    };
  }

  function createStarterPersonalTasks() {
    const today = todayISO();
    const now = Date.now();
    return [
      {
        id: uid("p"),
        title: "Morning 20-minute walk",
        dueDate: today,
        repeatDaily: true,
        done: false,
        doneAt: null,
        createdAt: now - 3000,
      },
      {
        id: uid("p"),
        title: "Pick up groceries on the way home",
        dueDate: today,
        repeatDaily: false,
        done: false,
        doneAt: null,
        createdAt: now - 2000,
      },
      {
        id: uid("p"),
        title: "Call dentist to confirm appointment",
        dueDate: addDays(today, 1),
        repeatDaily: false,
        done: false,
        doneAt: null,
        createdAt: now - 1000,
      },
    ];
  }

  function normalizeState(parsed) {
    return {
      version: 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      versions: Array.isArray(parsed.versions)
        ? parsed.versions.map((v) => ({
            id: v.id || uid("ver"),
            name: String(v.name || "Untitled"),
            summary: String(v.summary || ""),
            status: VER_STATUS_META[v.status] ? v.status : "planning",
            uatDate: v.uatDate || "",
            preprodDate: v.preprodDate || "",
            prodDate: v.prodDate || "",
          }))
        : [],
      items: Array.isArray(parsed.items)
        ? parsed.items.map((i) => ({
            id: i.id || uid(),
            refId: String(i.refId || ""),
            title: String(i.title || "Untitled item"),
            type: TYPE_META[i.type] ? i.type : "feature",
            env: ENV_META[i.env] ? i.env : "uat",
            versionId: i.versionId || "",
            status: STATUS_META[i.status] ? i.status : "open",
            priority: ["high", "medium", "low"].includes(i.priority) ? i.priority : "medium",
            owner: String(i.owner || ""),
            startDate: i.startDate || "",
            targetDate: i.targetDate || "",
            notes: String(i.notes || ""),
            subtasks: Array.isArray(i.subtasks) ? i.subtasks : [],
            createdAt: i.createdAt || Date.now(),
          }))
        : [],
      personalTasks: Array.isArray(parsed.personalTasks)
        ? parsed.personalTasks.map((p) => ({
            id: p.id || uid("p"),
            title: String(p.title || "Untitled task"),
            notes: String(p.notes || ""),
            dueDate: p.dueDate || "",
            reminderTime: String(p.reminderTime || ""),
            repeatDaily: Boolean(p.repeatDaily),
            done: Boolean(p.done),
            doneAt: p.doneAt || null,
            createdAt: p.createdAt || Date.now(),
          }))
        : createStarterPersonalTasks(),
      sprints: Array.isArray(parsed.sprints)
        ? parsed.sprints.map((s) => ({
            id: s.id || uid("sp"),
            name: String(s.name || "Untitled Sprint"),
            goal: String(s.goal || ""),
            startDate: s.startDate || "",
            endDate: s.endDate || "",
            status: ["planning", "active", "completed"].includes(s.status) ? s.status : "planning",
            updatedAt: s.updatedAt || parsed.updatedAt || new Date().toISOString(),
          }))
        : [],
      sprintTasks: Array.isArray(parsed.sprintTasks)
        ? parsed.sprintTasks.map((t) => ({
            id: t.id || uid("st"),
            sprintId: t.sprintId || "",
            refId: String(t.refId || ""),
            title: String(t.title || "Untitled task"),
            owner: String(t.owner || ""),
            points: String(t.points ?? ""),
            status: ["todo", "in_progress", "in_review", "done", "carried"].includes(t.status)
              ? t.status
              : "todo",
            versionId: t.versionId || "",
            notes: String(t.notes || ""),
            createdAt: t.createdAt || Date.now(),
            completedAt: t.completedAt || null,
            updatedAt: t.updatedAt || parsed.updatedAt || new Date().toISOString(),
          }))
        : [],
      deletedIds: parsed.deletedIds && typeof parsed.deletedIds === "object" ? parsed.deletedIds : {},
    };
  }

  function markDeleted(id) {
    if (!id) return;
    if (!state.deletedIds || typeof state.deletedIds !== "object") state.deletedIds = {};
    state.deletedIds[id] = Date.now();
    // Prune tombstones older than 30 days
    const cutoff = Date.now() - 30 * 86400000;
    Object.keys(state.deletedIds).forEach((k) => {
      if (state.deletedIds[k] < cutoff) delete state.deletedIds[k];
    });
  }

  function mergeCollection(localArr, remoteArr, deletedMap, localFallbackTs, remoteFallbackTs) {
    const byId = new Map();
    const toMs = (val, fallback) => {
      const n = new Date(val || fallback || 0).getTime();
      return Number.isFinite(n) ? n : 0;
    };
    (remoteArr || []).forEach((item) => {
      if (!item || !item.id) return;
      const delTs = deletedMap[item.id] || 0;
      const itemTs = toMs(item.updatedAt || item.createdAt, remoteFallbackTs);
      if (delTs && delTs >= itemTs) return;
      byId.set(item.id, { item, ts: itemTs });
    });
    (localArr || []).forEach((item) => {
      if (!item || !item.id) return;
      const delTs = deletedMap[item.id] || 0;
      const itemTs = toMs(item.updatedAt || item.createdAt, localFallbackTs);
      if (delTs && delTs >= itemTs) return;
      const prev = byId.get(item.id);
      if (!prev || itemTs >= prev.ts) {
        byId.set(item.id, { item, ts: itemTs });
      }
    });
    return Array.from(byId.values()).map((x) => x.item);
  }

  function mergeStates(local, remote, remoteUpdatedAt) {
    const deletedIds = { ...(remote.deletedIds || {}), ...(local.deletedIds || {}) };
    const lTs = local.updatedAt || new Date().toISOString();
    const rTs = remoteUpdatedAt || remote.updatedAt || 0;
    return normalizeState({
      version: 1,
      updatedAt: new Date(Math.max(new Date(lTs).getTime() || 0, new Date(rTs).getTime() || 0, Date.now())).toISOString(),
      versions: mergeCollection(local.versions, remote.versions, deletedIds, lTs, rTs),
      items: mergeCollection(local.items, remote.items, deletedIds, lTs, rTs),
      personalTasks: mergeCollection(local.personalTasks, remote.personalTasks, deletedIds, lTs, rTs),
      sprints: mergeCollection(local.sprints, remote.sprints, deletedIds, lTs, rTs),
      sprintTasks: mergeCollection(local.sprintTasks, remote.sprintTasks, deletedIds, lTs, rTs),
      deletedIds,
    });
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const starter = normalizeState(createStarterState());
        localStorage.setItem(STORAGE_KEY, JSON.stringify(starter));
        return starter;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.versions) || !Array.isArray(parsed.items)) {
        return normalizeState(createStarterState());
      }
      return normalizeState(parsed);
    } catch {
      return normalizeState(createStarterState());
    }
  }

  let state = loadState();
  let ui = {
    tab: "overview", // overview | items | timeline | versions
    search: "",
    envFilter: "all",
    typeFilter: "all",
    versionFilter: "all",
    statusFilter: "active",
    sort: "target",
    selectedItemId: null,
    editingVersionId: null,
    addType: "blocker",
    addEnv: "uat",
    personalFilter: "all",
    personalWhen: "today",
    personalDaily: false,
    editingPersonalId: null,
    peDaily: false,
    activeSprintId: "auto", // auto | all | <sprintId>
    sprintSearch: "",
    sprintStatusFilter: "all",
    editingSprintId: null,
    editingSprintTaskId: null,
  };

  let excelState = {
    sheets: [],
    sheetIndex: 0,
    mapping: {},
    fileName: "",
  };

  let undoSnapshot = null;
  let toastTimer = null;
  let confirmCallback = null;
  let deferredInstallPrompt = null;
  let touchDragJustEnded = false;
  let swRegistration = null;
  let swRefreshing = false;
  let syncConfig = window.ReleaseCloudSync ? window.ReleaseCloudSync.loadConfig() : null;
  let syncPushTimer = null;
  let syncPollTimer = null;
  let syncBusy = false;

  function saveState(opts = {}) {
    if (!opts.skipTimestamp) {
      state.updatedAt = new Date().toISOString();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast("Storage full — export JSON backup and clear old items.");
    }
    if (!opts.skipSync) {
      scheduleCloudPush();
    }
  }

  // --- Theme ---
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.getElementById("theme-color-meta");
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0f1216" : "#f5f6f8");
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
  }

  function toggleTheme() {
    const next =
      (document.documentElement.getAttribute("data-theme") || "light") === "dark"
        ? "light"
        : "dark";
    applyTheme(next);
    localStorage.setItem(THEME_KEY, next);
  }

  // --- DOM refs ---
  const el = {
    viewTitle: document.getElementById("view-title"),
    viewSubtitle: document.getElementById("view-subtitle"),
    navOpenCount: document.getElementById("nav-open-count"),
    navSprintCount: document.getElementById("nav-sprint-count"),
    navPersonalCount: document.getElementById("nav-personal-count"),
    navVersionCount: document.getElementById("nav-version-count"),
    navEnvUat: document.getElementById("nav-env-uat"),
    navEnvPreprod: document.getElementById("nav-env-preprod"),
    navEnvProd: document.getElementById("nav-env-prod"),
    badgeBlockers: document.getElementById("badge-blockers"),
    badgeItems: document.getElementById("badge-items"),
    badgePersonal: document.getElementById("badge-personal"),
    bottomNav: document.getElementById("bottom-nav"),
    bottomNavPill: document.getElementById("bottom-nav-pill"),
    fxLayer: document.getElementById("fx-layer"),
    themeToggle: document.getElementById("theme-toggle"),
    mobileThemeToggle: document.getElementById("mobile-theme-toggle"),
    mobileSettingsBtn: document.getElementById("mobile-settings-btn"),
    openSettingsBtn: document.getElementById("open-settings-btn"),
    headerImportBtn: document.getElementById("header-import-btn"),
    sidebarImportBtn: document.getElementById("sidebar-import-btn"),
    headerAddBtn: document.getElementById("header-add-btn"),
    fabAdd: document.getElementById("fab-add"),
    tabOverview: document.getElementById("tab-overview"),
    tabItems: document.getElementById("tab-items"),
    tabSprints: document.getElementById("tab-sprints"),
    tabPersonal: document.getElementById("tab-personal"),
    tabTimeline: document.getElementById("tab-timeline"),
    tabVersions: document.getElementById("tab-versions"),
    // Personal tab controls
    personalProgressLabel: document.getElementById("personal-progress-label"),
    personalProgressPct: document.getElementById("personal-progress-pct"),
    personalProgressFill: document.getElementById("personal-progress-fill"),
    personalAddForm: document.getElementById("personal-add-form"),
    personalAddInput: document.getElementById("personal-add-input"),
    personalDailyToggle: document.getElementById("personal-daily-toggle"),
    personalFilterChips: document.getElementById("personal-filter-chips"),
    personalListContainer: document.getElementById("personal-list-container"),
    // Items filters
    searchInput: document.getElementById("search-input"),
    envFilterChips: document.getElementById("env-filter-chips"),
    typeFilterChips: document.getElementById("type-filter-chips"),
    versionFilter: document.getElementById("version-filter"),
    statusFilter: document.getElementById("status-filter"),
    sortSelect: document.getElementById("sort-select"),
    swipeHint: document.getElementById("swipe-hint"),
    dismissSwipeHint: document.getElementById("dismiss-swipe-hint"),
    itemsListContainer: document.getElementById("items-list-container"),
    // Detail drawer
    drawer: document.getElementById("detail-drawer"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    drawerCloseBtn: document.getElementById("drawer-close-btn"),
    drawerCompleteBtn: document.getElementById("drawer-complete-btn"),
    drawerDuplicateBtn: document.getElementById("drawer-duplicate-btn"),
    drawerDeleteBtn: document.getElementById("drawer-delete-btn"),
    detailTypeBadge: document.getElementById("detail-type-badge"),
    detailRefBadge: document.getElementById("detail-ref-badge"),
    detailTitle: document.getElementById("detail-title"),
    detailRef: document.getElementById("detail-ref"),
    detailOwner: document.getElementById("detail-owner"),
    detailType: document.getElementById("detail-type"),
    detailEnv: document.getElementById("detail-env"),
    detailVersion: document.getElementById("detail-version"),
    detailStatus: document.getElementById("detail-status"),
    detailPriority: document.getElementById("detail-priority"),
    detailStart: document.getElementById("detail-start"),
    detailTarget: document.getElementById("detail-target"),
    detailNotes: document.getElementById("detail-notes"),
    detailMeta: document.getElementById("detail-meta"),
    subtaskProgress: document.getElementById("subtask-progress"),
    subtaskList: document.getElementById("subtask-list"),
    subtaskForm: document.getElementById("subtask-form"),
    subtaskInput: document.getElementById("subtask-input"),
    // Add Item Sheet
    addItemSheet: document.getElementById("add-item-sheet"),
    closeAddSheet: document.getElementById("close-add-sheet"),
    addItemForm: document.getElementById("add-item-form"),
    addTypeChips: document.getElementById("add-type-chips"),
    addEnvChips: document.getElementById("add-env-chips"),
    addTitleInput: document.getElementById("add-title-input"),
    addVersionSelect: document.getElementById("add-version-select"),
    addPrioritySelect: document.getElementById("add-priority-select"),
    addRefInput: document.getElementById("add-ref-input"),
    addOwnerInput: document.getElementById("add-owner-input"),
    addStartInput: document.getElementById("add-start-input"),
    addTargetInput: document.getElementById("add-target-input"),
    // Version Modal
    versionModal: document.getElementById("version-modal"),
    versionModalTitle: document.getElementById("version-modal-title"),
    versionForm: document.getElementById("version-form"),
    verName: document.getElementById("ver-name"),
    verStatus: document.getElementById("ver-status"),
    verSummary: document.getElementById("ver-summary"),
    verUatDate: document.getElementById("ver-uat-date"),
    verPreprodDate: document.getElementById("ver-preprod-date"),
    verProdDate: document.getElementById("ver-prod-date"),
    verDeleteBtn: document.getElementById("ver-delete-btn"),
    verSubmitBtn: document.getElementById("ver-submit-btn"),
    // Excel Import Modal
    excelModal: document.getElementById("excel-modal"),
    excelDropzone: document.getElementById("excel-dropzone"),
    excelPickBtn: document.getElementById("excel-pick-btn"),
    excelFileInput: document.getElementById("excel-file-input"),
    downloadTemplateBtn: document.getElementById("download-template-btn"),
    excelError: document.getElementById("excel-error"),
    excelPreviewArea: document.getElementById("excel-preview-area"),
    excelFileSummary: document.getElementById("excel-file-summary"),
    excelSheetSelect: document.getElementById("excel-sheet-select"),
    excelImportMode: document.getElementById("excel-import-mode"),
    excelMappingGrid: document.getElementById("excel-mapping-grid"),
    excelPreviewTable: document.getElementById("excel-preview-table"),
    excelConfirmBtn: document.getElementById("excel-confirm-btn"),
    // Settings modal
    settingsModal: document.getElementById("settings-modal"),
    installCard: document.getElementById("install-card"),
    installDesc: document.getElementById("install-desc"),
    installAppBtn: document.getElementById("install-app-btn"),
    settingsTemplateBtn: document.getElementById("settings-template-btn"),
    exportBtn: document.getElementById("export-btn"),
    importJsonTrigger: document.getElementById("import-json-trigger"),
    importJsonInput: document.getElementById("import-json-input"),
    clearAllBtn: document.getElementById("clear-all-btn"),
    // Confirm modal
    confirmModal: document.getElementById("confirm-modal"),
    confirmTitle: document.getElementById("confirm-title"),
    confirmMessage: document.getElementById("confirm-message"),
    confirmOkBtn: document.getElementById("confirm-ok-btn"),
    // Toast
    toast: document.getElementById("toast"),
    toastMessage: document.getElementById("toast-message"),
    toastAction: document.getElementById("toast-action"),
    // Update banner & cloud sync
    updateBanner: document.getElementById("update-banner"),
    updateLaterBtn: document.getElementById("update-later-btn"),
    updateApplyBtn: document.getElementById("update-apply-btn"),
    appVersionBadge: document.getElementById("app-version-badge"),
    updateCheckDesc: document.getElementById("update-check-desc"),
    checkUpdateBtn: document.getElementById("check-update-btn"),
    sidebarSyncStatus: document.getElementById("sidebar-sync-status"),
    syncStatusDot: document.getElementById("sync-status-dot"),
    syncStatusText: document.getElementById("sync-status-text"),
    copySqlBtn: document.getElementById("copy-sql-btn"),
    syncUrlInput: document.getElementById("sync-url-input"),
    syncKeyInput: document.getElementById("sync-key-input"),
    syncWorkspaceInput: document.getElementById("sync-workspace-input"),
    syncError: document.getElementById("sync-error"),
    syncConnectBtn: document.getElementById("sync-connect-btn"),
    syncNowBtn: document.getElementById("sync-now-btn"),
    syncPullBtn: document.getElementById("sync-pull-btn"),
    syncPushBtn: document.getElementById("sync-push-btn"),
    syncDisconnectBtn: document.getElementById("sync-disconnect-btn"),
    // Report, Export, Personal Edit & Reminders
    headerReportBtn: document.getElementById("header-report-btn"),
    itemsExportBtn: document.getElementById("items-export-btn"),
    itemsReportBtn: document.getElementById("items-report-btn"),
    settingsExportProjectBtn: document.getElementById("settings-export-project-btn"),
    settingsExportPersonalBtn: document.getElementById("settings-export-personal-btn"),
    reportModal: document.getElementById("report-modal"),
    reportVersion: document.getElementById("report-version"),
    reportFormat: document.getElementById("report-format"),
    repIncBlockers: document.getElementById("rep-inc-blockers"),
    repIncBugs: document.getElementById("rep-inc-bugs"),
    repIncFeatures: document.getElementById("rep-inc-features"),
    repIncPersonal: document.getElementById("rep-inc-personal"),
    reportPreview: document.getElementById("report-preview"),
    reportExportCsvBtn: document.getElementById("report-export-csv-btn"),
    reportCopyBtn: document.getElementById("report-copy-btn"),
    reportShareBtn: document.getElementById("report-share-btn"),
    personalEditSheet: document.getElementById("personal-edit-sheet"),
    closePersonalEdit: document.getElementById("close-personal-edit"),
    personalEditForm: document.getElementById("personal-edit-form"),
    peTitle: document.getElementById("pe-title"),
    peDate: document.getElementById("pe-date"),
    peReminder: document.getElementById("pe-reminder"),
    peNotes: document.getElementById("pe-notes"),
    peDailyToggle: document.getElementById("pe-daily-toggle"),
    peDeleteBtn: document.getElementById("pe-delete-btn"),
    peToggleDoneBtn: document.getElementById("pe-toggle-done-btn"),
    notifStatusDot: document.getElementById("notif-status-dot"),
    notifStatusText: document.getElementById("notif-status-text"),
    notifEnableBtn: document.getElementById("notif-enable-btn"),
    notifReleaseToggle: document.getElementById("notif-release-toggle"),
    notifPersonalToggle: document.getElementById("notif-personal-toggle"),
    notifDigestTime: document.getElementById("notif-digest-time"),
    notifTestBtn: document.getElementById("notif-test-btn"),
    // Interactive Calendar Picker
    addInlineCalendar: document.getElementById("add-inline-calendar"),
    calendarModal: document.getElementById("calendar-modal"),
    calendarModalTitle: document.getElementById("calendar-modal-title"),
    modalCalendarGrid: document.getElementById("modal-calendar-grid"),
    // Sprints
    sprintSelect: document.getElementById("sprint-select"),
    sprintNewBtn: document.getElementById("sprint-new-btn"),
    sprintExportBtn: document.getElementById("sprint-export-btn"),
    sprintSummaryArea: document.getElementById("sprint-summary-area"),
    sprintQuickAdd: document.getElementById("sprint-quick-add"),
    stQuickTitle: document.getElementById("st-quick-title"),
    stQuickRef: document.getElementById("st-quick-ref"),
    stQuickOwner: document.getElementById("st-quick-owner"),
    stQuickPts: document.getElementById("st-quick-pts"),
    sprintSearchInput: document.getElementById("sprint-search-input"),
    sprintStatusFilter: document.getElementById("sprint-status-filter"),
    sprintTasksContainer: document.getElementById("sprint-tasks-container"),
    sprintModal: document.getElementById("sprint-modal"),
    sprintModalTitle: document.getElementById("sprint-modal-title"),
    sprintForm: document.getElementById("sprint-form"),
    spName: document.getElementById("sp-name"),
    spStatus: document.getElementById("sp-status"),
    spGoal: document.getElementById("sp-goal"),
    spStart: document.getElementById("sp-start"),
    spEnd: document.getElementById("sp-end"),
    spDeleteBtn: document.getElementById("sp-delete-btn"),
    sprintTaskSheet: document.getElementById("sprint-task-sheet"),
    closeStSheet: document.getElementById("close-st-sheet"),
    stEditForm: document.getElementById("st-edit-form"),
    steTitle: document.getElementById("ste-title"),
    steSprint: document.getElementById("ste-sprint"),
    steStatus: document.getElementById("ste-status"),
    steRef: document.getElementById("ste-ref"),
    steOwner: document.getElementById("ste-owner"),
    stePts: document.getElementById("ste-pts"),
    steVersion: document.getElementById("ste-version"),
    steNotes: document.getElementById("ste-notes"),
    steDeleteBtn: document.getElementById("ste-delete-btn"),
    stePromoteBtn: document.getElementById("ste-promote-btn"),
    repIncSprint: document.getElementById("rep-inc-sprint"),
    settingsExportSprintBtn: document.getElementById("settings-export-sprint-btn"),
    // AI Copilot
    headerAiBtn: document.getElementById("header-ai-btn"),
    aiModal: document.getElementById("ai-modal"),
    aiBackendBadge: document.getElementById("ai-backend-badge"),
    aiError: document.getElementById("ai-error"),
    aiPanelChat: document.getElementById("ai-panel-chat"),
    aiPanelExtract: document.getElementById("ai-panel-extract"),
    aiChatLog: document.getElementById("ai-chat-log"),
    aiChatForm: document.getElementById("ai-chat-form"),
    aiChatInput: document.getElementById("ai-chat-input"),
    aiChatSend: document.getElementById("ai-chat-send"),
    aiClearChatBtn: document.getElementById("ai-clear-chat-btn"),
    aiExtractInput: document.getElementById("ai-extract-input"),
    aiExtractBtn: document.getElementById("ai-extract-btn"),
    aiExtractPreview: document.getElementById("ai-extract-preview"),
    aiExtractActions: document.getElementById("ai-extract-actions"),
    aiAddExtractedBtn: document.getElementById("ai-add-extracted-btn"),
    reportPolishAiBtn: document.getElementById("report-polish-ai-btn"),
    aiStatusDot: document.getElementById("ai-status-dot"),
    aiStatusText: document.getElementById("ai-status-text"),
    aiCheckBtn: document.getElementById("ai-check-btn"),
    aiBackendSelect: document.getElementById("ai-backend-select"),
    aiSupaUrlWrap: document.getElementById("ai-supa-url-wrap"),
    aiSupaUrlInput: document.getElementById("ai-supa-url-input"),
  };

  // --- Lookups ---
  function getVersionById(id) {
    return state.versions.find((v) => v.id === id) || null;
  }

  function findVersionByName(name) {
    const clean = String(name || "").trim().toLowerCase();
    if (!clean) return null;
    return state.versions.find((v) => v.name.trim().toLowerCase() === clean) || null;
  }

  function getItemById(id) {
    return state.items.find((i) => i.id === id) || null;
  }

  // --- Toast & Undo ---
  function showToast(msg, actionLabel = null, onAction = null) {
    clearTimeout(toastTimer);
    el.toastMessage.textContent = msg;
    if (actionLabel && onAction) {
      el.toastAction.textContent = actionLabel;
      el.toastAction.hidden = false;
      el.toastAction.onclick = () => {
        hideToast();
        onAction();
      };
    } else {
      el.toastAction.hidden = true;
      el.toastAction.onclick = null;
    }
    el.toast.hidden = false;
    toastTimer = setTimeout(hideToast, actionLabel ? 5200 : 2800);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    el.toast.hidden = true;
  }

  function snapshotForUndo() {
    undoSnapshot = JSON.stringify(state);
  }

  function undoLast() {
    if (!undoSnapshot) return;
    try {
      state = JSON.parse(undoSnapshot);
      undoSnapshot = null;
      saveState();
      if (ui.selectedItemId && !getItemById(ui.selectedItemId)) closeDrawer();
      render();
      showToast("Undone");
    } catch {
      undoSnapshot = null;
    }
  }

  // --- Shared UI Builders ---
  function buildStageTrackHTML(ver) {
    const st = VER_STATUS_META[ver.status]?.step ?? 0;
    const stages = [
      { key: "uat", label: "UAT", date: ver.uatDate, done: st > 1 || ver.status === "released", current: st === 1 },
      { key: "preprod", label: "Preprod", date: ver.preprodDate, done: st > 2 || ver.status === "released", current: st === 2 },
      { key: "prod", label: "Prod", date: ver.prodDate, done: ver.status === "released", current: ver.status === "released" },
    ];
    return `
      <div class="stage-track">
        ${stages
          .map((s) => {
            const rel = s.date ? formatRelative(s.date) : "";
            const isOverdue = !s.done && s.date && diffDays(s.date) < 0;
            const cls = s.done ? "done" : s.current ? "current" : "";
            return `
              <div class="stage-step ${cls}">
                <div class="stage-step-label">
                  <span>${s.label}</span>
                  <span>${s.done ? "✓" : s.current ? "●" : "○"}</span>
                </div>
                <div class="stage-step-date">${s.date ? escapeHTML(formatDate(s.date)) : "TBD"}</div>
                <div class="stage-step-rel ${isOverdue ? "is-overdue" : ""}">${
              s.done ? "Completed" : escapeHTML(rel || "No date set")
            }</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function buildItemCardHTML(item, withSwipe = true) {
    const ver = getVersionById(item.versionId);
    const closed = isClosedStatus(item.status);
    const overdue = !closed && item.targetDate && diffDays(item.targetDate) < 0;
    const isToday = !closed && item.targetDate && diffDays(item.targetDate) === 0;
    const subTotal = (item.subtasks || []).length;
    const subDone = (item.subtasks || []).filter((s) => s.done).length;
    const selected = ui.selectedItemId === item.id ? "is-selected" : "";

    const inner = `
      <div class="item-card spotlight-card type-${escapeHTML(item.type)} ${closed ? "is-closed" : ""} ${selected}" data-item-id="${escapeHTML(item.id)}">
        <div class="item-card-top">
          <div class="item-badges">
            <span class="type-pill type-pill-${escapeHTML(item.type)}">${escapeHTML(TYPE_META[item.type]?.label || item.type)}</span>
            <span class="env-pill env-pill-${escapeHTML(item.env)}">${escapeHTML(ENV_META[item.env]?.label || item.env)}</span>
            ${ver ? `<span class="ver-pill">${escapeHTML(ver.name)}</span>` : ""}
            ${item.refId ? `<span class="ref-tag">${escapeHTML(item.refId)}</span>` : ""}
          </div>
          <span class="status-pill status-pill-${escapeHTML(item.status)}">${escapeHTML(STATUS_META[item.status]?.label || item.status)}</span>
        </div>
        <p class="item-title">${escapeHTML(item.title)}</p>
        <div class="item-meta">
          ${item.targetDate ? `<span class="meta-pill ${overdue ? "is-overdue" : isToday ? "is-today" : ""}">${item.startDate && item.startDate !== item.targetDate ? `${escapeHTML(formatDate(item.startDate))} → ` : ""}${escapeHTML(formatDate(item.targetDate))}${overdue ? ` · ${escapeHTML(formatRelative(item.targetDate))}` : ""}</span>` : ""}
          ${item.owner ? `<span class="meta-pill">${escapeHTML(item.owner)}</span>` : ""}
          ${item.priority === "high" ? `<span class="meta-pill is-overdue">High</span>` : ""}
          ${subTotal > 0 ? `<span class="meta-pill">${subDone}/${subTotal} steps</span>` : ""}
        </div>
      </div>
    `;

    if (!withSwipe) return inner;
    return `
      <div class="item-swipe-wrap" data-item-id="${escapeHTML(item.id)}">
        <div class="item-swipe-bg" aria-hidden="true">
          <span>✓ ${closed ? "Reopen" : "Done"}</span>
          <span>Delete ✕</span>
        </div>
        ${inner}
      </div>
    `;
  }

  // --- Rendering ---
  function render() {
    renderCountsAndNav();
    renderVersionDropdowns();
    renderHeader();
    renderTabVisibility();
    if (ui.tab === "overview") renderOverview();
    if (ui.tab === "items") renderItemsTab();
    if (ui.tab === "sprints") renderSprintsTab();
    if (ui.tab === "personal") renderPersonalTab();
    if (ui.tab === "timeline") renderTimelineTab();
    if (ui.tab === "versions") renderVersionsTab();
    renderDrawerContent();
    requestAnimationFrame(positionBottomNavPill);
  }

  function renderCountsAndNav() {
    const active = state.items.filter((i) => !isClosedStatus(i.status));
    const blockers = active.filter((i) => i.type === "blocker" || i.status === "blocked").length;
    const personalOpen = (state.personalTasks || []).filter((p) => !p.done).length;
    const activeSprint = (state.sprints || []).find((s) => s.status === "active");
    const activeSprintOpen = activeSprint
      ? (state.sprintTasks || []).filter(
          (t) => t.sprintId === activeSprint.id && t.status !== "done" && t.status !== "carried"
        ).length
      : 0;

    el.navOpenCount.textContent = String(active.length);
    if (el.navSprintCount) el.navSprintCount.textContent = String(activeSprintOpen);
    if (el.navPersonalCount) el.navPersonalCount.textContent = String(personalOpen);
    el.navVersionCount.textContent = String(state.versions.length);
    el.navEnvUat.textContent = String(active.filter((i) => i.env === "uat").length);
    el.navEnvPreprod.textContent = String(active.filter((i) => i.env === "preprod").length);
    el.navEnvProd.textContent = String(active.filter((i) => i.env === "prod").length);

    el.badgeBlockers.textContent = blockers > 99 ? "99+" : String(blockers);
    el.badgeBlockers.hidden = blockers === 0;
    el.badgeItems.textContent = active.length > 99 ? "99+" : String(active.length);
    el.badgeItems.hidden = active.length === 0;
    if (el.badgePersonal) {
      el.badgePersonal.textContent = personalOpen > 99 ? "99+" : String(personalOpen);
      el.badgePersonal.hidden = personalOpen === 0;
    }

    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === ui.tab);
    });
  }

  function renderVersionDropdowns() {
    const noneOpt = `<option value="">Unassigned</option>`;
    const verOpts = state.versions
      .map((v) => `<option value="${escapeHTML(v.id)}">${escapeHTML(v.name)}</option>`)
      .join("");

    const prevFilter = el.versionFilter.value;
    el.versionFilter.innerHTML = `<option value="all">All versions</option>${verOpts}`;
    el.versionFilter.value =
      ui.versionFilter === "all" || state.versions.some((v) => v.id === ui.versionFilter)
        ? ui.versionFilter
        : prevFilter && state.versions.some((v) => v.id === prevFilter)
          ? prevFilter
          : "all";

    [el.detailVersion, el.addVersionSelect].forEach((sel) => {
      const prev = sel.value;
      sel.innerHTML = noneOpt + verOpts;
      if (state.versions.some((v) => v.id === prev)) sel.value = prev;
    });
  }

  function renderHeader() {
    const meta = {
      overview: ["Overview", "UAT · Preprod · Prod release readiness"],
      items: ["Project Tasks", "Blockers, bugs, features & change requests"],
      sprints: ["Sprint Tasks", "Current sprint commitments & permanent history"],
      personal: ["Personal Tasks", "Simple everyday to-dos — just type & add"],
      timeline: ["Timelines", "Release milestones, CR windows & Excel upload"],
      versions: ["Versions", "Manage release cuts & environment dates"],
    }[ui.tab] || ["ReleaseTrack", ""];

    el.viewTitle.textContent = meta[0];
    el.viewSubtitle.textContent = meta[1];
    if (el.headerAddBtn) el.headerAddBtn.hidden = ui.tab === "personal" || ui.tab === "sprints";
  }

  function renderTabVisibility() {
    el.tabOverview.hidden = ui.tab !== "overview";
    el.tabItems.hidden = ui.tab !== "items";
    if (el.tabSprints) el.tabSprints.hidden = ui.tab !== "sprints";
    if (el.tabPersonal) el.tabPersonal.hidden = ui.tab !== "personal";
    el.tabTimeline.hidden = ui.tab !== "timeline";
    el.tabVersions.hidden = ui.tab !== "versions";
  }

  function renderOverview() {
    const active = state.items.filter((i) => !isClosedStatus(i.status));
    const envs = ["uat", "preprod", "prod"];

    const envCards = envs
      .map((env) => {
        const list = active.filter((i) => i.env === env);
        const blockers = list.filter((i) => i.type === "blocker" || i.status === "blocked").length;
        const bugs = list.filter((i) => i.type === "bug").length;
        const feats = list.filter((i) => i.type === "feature").length;
        const crs = list.filter((i) => i.type === "cr").length;
        const ver =
          state.versions.find((v) => v.status === env) ||
          (env === "prod" ? state.versions.find((v) => v.status === "released") : null);

        return `
          <button type="button" class="env-card spotlight-card env-card-${env}" data-env-jump="${env}">
            <div class="env-card-top">
              <span class="env-card-name"><span class="env-dot env-dot-${env} ${blockers > 0 ? "pulse-dot" : ""}"></span>${ENV_META[env].label}</span>
              ${
                blockers > 0
                  ? `<span class="env-card-blocker">${blockers} Blocker${blockers > 1 ? "s" : ""}</span>`
                  : `<span class="env-card-clear">Clear</span>`
              }
            </div>
            <div class="env-stats">
              <span><strong data-count-to="${bugs}">${bugs}</strong> Bug${bugs === 1 ? "" : "s"}</span>
              <span><strong data-count-to="${feats}">${feats}</strong> Feat${feats === 1 ? "" : "s"}</span>
              <span><strong data-count-to="${crs}">${crs}</strong> CR${crs === 1 ? "" : "s"}</span>
            </div>
            <div class="env-card-ver">${ver ? `Active: ${escapeHTML(ver.name)}` : `${list.length} open item${list.length === 1 ? "" : "s"}`}</div>
          </button>
        `;
      })
      .join("");

    // Active version spotlight
    const spotlight =
      state.versions.find((v) => v.status === "uat" || v.status === "preprod" || v.status === "delayed") ||
      state.versions[0];

    let spotlightHTML = "";
    if (spotlight) {
      const vItems = state.items.filter((i) => i.versionId === spotlight.id);
      const done = vItems.filter((i) => isClosedStatus(i.status)).length;
      const pct = vItems.length ? Math.round((done / vItems.length) * 100) : 0;
      spotlightHTML = `
        <div class="card">
          <div class="section-header">
            <h2 class="section-title">Active Release · ${escapeHTML(spotlight.name)}</h2>
            <button type="button" class="section-link" data-edit-version="${escapeHTML(spotlight.id)}">Edit Dates</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="ver-pill">${escapeHTML(spotlight.name)}</span>
            <span class="status-pill status-pill-${spotlight.status === "released" ? "done" : spotlight.status === "delayed" ? "blocked" : "in_progress"}">${escapeHTML(VER_STATUS_META[spotlight.status]?.label || spotlight.status)}</span>
            ${spotlight.summary ? `<span style="font-size:13px;color:var(--text-secondary)">${escapeHTML(spotlight.summary)}</span>` : ""}
          </div>
          ${buildStageTrackHTML(spotlight)}
          <div class="progress-meta">
            <span>${done} of ${vItems.length} items completed</span>
            <strong style="color:var(--accent)" data-count-to="${pct}" data-count-suffix="%">${pct}%</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" data-progress="${pct}" style="width:${pct}%"></div></div>
        </div>
      `;
    }

    // Needs attention (open blockers + overdue)
    const today = todayISO();
    const attention = active
      .filter((i) => i.type === "blocker" || i.status === "blocked" || (i.targetDate && i.targetDate < today))
      .sort((a, b) => (a.targetDate || "9999").localeCompare(b.targetDate || "9999"))
      .slice(0, 5);

    const attentionHTML = attention.length
      ? `<div class="compact-list">${attention.map((i) => buildItemCardHTML(i, false)).join("")}</div>`
      : `<div class="empty-state" style="padding:20px"><h3>No active blockers or overdue items</h3><p style="margin-bottom:0">All environments look healthy right now.</p></div>`;

    // Upcoming milestones (version env dates + CR/feature targets)
    const milestones = [];
    state.versions.forEach((v) => {
      if (v.status !== "released" && v.uatDate)
        milestones.push({ title: `${v.name} · UAT`, sub: "Environment milestone", date: v.uatDate, env: "uat", versionId: v.id });
      if (v.status !== "released" && v.preprodDate)
        milestones.push({ title: `${v.name} · Preprod`, sub: "Environment milestone", date: v.preprodDate, env: "preprod", versionId: v.id });
      if (v.status !== "released" && v.prodDate)
        milestones.push({ title: `${v.name} · Prod Go-Live`, sub: "Production release", date: v.prodDate, env: "prod", versionId: v.id });
    });
    active
      .filter((i) => (i.type === "cr" || i.type === "feature") && i.targetDate)
      .forEach((i) => {
        milestones.push({
          title: i.title,
          sub: `${TYPE_META[i.type]?.label}${i.refId ? ` · ${i.refId}` : ""}`,
          date: i.targetDate,
          env: i.env,
          itemId: i.id,
        });
      });

    milestones.sort((a, b) => a.date.localeCompare(b.date));
    const topMilestones = milestones.filter((m) => m.date >= addDays(today, -3)).slice(0, 6);

    const milestonesHTML = topMilestones.length
      ? `<div class="compact-list">${topMilestones
          .map((m) => {
            const rel = formatRelative(m.date);
            const isOver = diffDays(m.date) < 0;
            return `
              <div class="milestone-row" ${m.itemId ? `data-item-id="${escapeHTML(m.itemId)}"` : `data-edit-version="${escapeHTML(m.versionId)}"`}>
                <div class="milestone-left">
                  <span class="env-dot env-dot-${m.env}"></span>
                  <div style="min-width:0">
                    <div class="milestone-title">${escapeHTML(m.title)}</div>
                    <div class="milestone-sub">${escapeHTML(m.sub)}</div>
                  </div>
                </div>
                <div class="milestone-date">
                  <strong>${escapeHTML(formatDate(m.date))}</strong>
                  <span class="${isOver ? "is-overdue" : ""}">${escapeHTML(rel)}</span>
                </div>
              </div>
            `;
          })
          .join("")}</div>`
      : `<div class="empty-state" style="padding:20px"><h3>No upcoming milestones</h3><p style="margin-bottom:0">Upload an Excel sheet or add release dates.</p></div>`;

    const personalOpen = (state.personalTasks || []).filter((p) => !p.done).length;
    const activeSp = (state.sprints || []).find((s) => s.status === "active") || (state.sprints || [])[0];
    const spTasks = activeSp ? (state.sprintTasks || []).filter((t) => t.sprintId === activeSp.id) : [];
    const spDone = spTasks.filter((t) => t.status === "done").length;
    const sprintStrip = activeSp
      ? `
      <div class="personal-overview-strip" data-go-tab="sprints">
        <div class="milestone-left">
          <span class="env-dot env-dot-preprod"></span>
          <div>
            <div class="milestone-title">${escapeHTML(activeSp.name)} · Sprint Tasks</div>
            <div class="milestone-sub">${spDone}/${spTasks.length} done${activeSp.endDate ? ` · Ends ${escapeHTML(formatDate(activeSp.endDate))}` : ""} · ${state.sprints.length} sprint${state.sprints.length === 1 ? "" : "s"} stored</div>
          </div>
        </div>
        <span class="section-link">Open →</span>
      </div>`
      : "";
    const personalStrip = `
      <div class="personal-overview-strip" data-go-tab="personal">
        <div class="milestone-left">
          <span class="env-dot env-dot-prod"></span>
          <div>
            <div class="milestone-title">Personal Tasks</div>
            <div class="milestone-sub">${personalOpen === 0 ? "All caught up for today" : `${personalOpen} active task${personalOpen === 1 ? "" : "s"} — quick everyday list`}</div>
          </div>
        </div>
        <span class="section-link">Open →</span>
      </div>
    `;

    el.tabOverview.innerHTML = `
      <div class="env-grid">${envCards}</div>
      ${sprintStrip}
      ${personalStrip}
      ${spotlightHTML}
      <div class="upload-banner">
        <div>
          <h3 class="upload-banner-title">Have your release plan in Excel?</h3>
          <p class="upload-banner-desc">Upload <code>.xlsx</code> or <code>.csv</code> to automatically populate blockers, bugs, CRs &amp; UAT/Preprod/Prod timelines.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-open-excel="1">Upload Excel</button>
      </div>
      <div>
        <div class="section-header">
          <h2 class="section-title">Needs Attention (${attention.length})</h2>
          <button type="button" class="section-link" data-jump-blockers="1">View all blockers</button>
        </div>
        ${attentionHTML}
      </div>
      <div>
        <div class="section-header">
          <h2 class="section-title">Upcoming Timelines</h2>
          <button type="button" class="section-link" data-go-tab="timeline">Full timeline</button>
        </div>
        ${milestonesHTML}
      </div>
    `;
    runViewChoreography(el.tabOverview);
  }

  function getFilteredItems() {
    let list = state.items.slice();
    if (ui.envFilter !== "all") list = list.filter((i) => i.env === ui.envFilter);
    if (ui.typeFilter !== "all") list = list.filter((i) => i.type === ui.typeFilter);
    if (ui.versionFilter !== "all") list = list.filter((i) => i.versionId === ui.versionFilter);

    if (ui.statusFilter === "active") {
      list = list.filter((i) => !isClosedStatus(i.status));
    } else if (ui.statusFilter !== "all") {
      list = list.filter((i) => i.status === ui.statusFilter);
    }

    const q = ui.search.trim().toLowerCase();
    if (q) {
      list = list.filter((i) => {
        const ver = getVersionById(i.versionId);
        return (
          i.title.toLowerCase().includes(q) ||
          (i.refId && i.refId.toLowerCase().includes(q)) ||
          (i.owner && i.owner.toLowerCase().includes(q)) ||
          (i.notes && i.notes.toLowerCase().includes(q)) ||
          (ver && ver.name.toLowerCase().includes(q))
        );
      });
    }

    if (ui.sort === "priority") {
      list.sort((a, b) => {
        const tDiff = (TYPE_META[a.type]?.rank ?? 9) - (TYPE_META[b.type]?.rank ?? 9);
        if (tDiff !== 0) return tDiff;
        return (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);
      });
    } else if (ui.sort === "env") {
      list.sort((a, b) => (ENV_META[a.env]?.rank ?? 9) - (ENV_META[b.env]?.rank ?? 9));
    } else if (ui.sort === "newest") {
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } else {
      list.sort((a, b) => (a.targetDate || "9999").localeCompare(b.targetDate || "9999"));
    }

    return list;
  }

  function renderItemsTab() {
    el.envFilterChips.querySelectorAll(".filter-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.envFilter === ui.envFilter);
    });
    el.typeFilterChips.querySelectorAll(".filter-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.typeFilter === ui.typeFilter);
    });
    el.statusFilter.value = ui.statusFilter;
    el.sortSelect.value = ui.sort;

    const items = getFilteredItems();
    const dismissed = localStorage.getItem(SWIPE_HINT_KEY) === "1";
    el.swipeHint.hidden = dismissed || items.length === 0;

    if (!items.length) {
      el.itemsListContainer.innerHTML = `
        <div class="empty-state">
          <h3>No matching items</h3>
          <p>Try clearing filters, logging a new item, or uploading an Excel sheet.</p>
          <button type="button" class="btn btn-primary btn-sm" data-open-add="1">Log Item</button>
        </div>
      `;
      return;
    }

    el.itemsListContainer.innerHTML = items.map((i) => buildItemCardHTML(i, true)).join("");
    runViewChoreography(el.itemsListContainer);
  }

  // --- Personal Tasks Tab (Zero-Complication Everyday To-Dos) ---
  function renderPersonalTab() {
    const tasks = state.personalTasks || [];
    const today = todayISO();
    const doneToday = tasks.filter(
      (p) => p.done && p.doneAt && toISODate(new Date(p.doneAt)) === today
    ).length;
    const openToday = tasks.filter((p) => !p.done && (!p.dueDate || p.dueDate <= today)).length;
    const total = doneToday + openToday;
    const pct = total ? Math.round((doneToday / total) * 100) : 0;

    el.personalProgressLabel.textContent = total
      ? `${doneToday} of ${total} done today`
      : "No tasks yet for today";
    el.personalProgressPct.textContent = `${pct}%`;
    el.personalProgressFill.dataset.progress = String(pct);
    el.personalProgressFill.style.width = `${pct}%`;

    document.querySelectorAll("[data-p-when]").forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.pWhen === ui.personalWhen);
    });
    el.personalDailyToggle.classList.toggle("active", ui.personalDaily);
    el.personalDailyToggle.setAttribute("aria-pressed", String(ui.personalDaily));

    el.personalFilterChips.querySelectorAll(".filter-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.pFilter === ui.personalFilter);
    });

    let list = tasks.slice();
    if (ui.personalFilter === "all") {
      list = list.filter((p) => !p.done);
    } else if (ui.personalFilter === "today") {
      list = list.filter((p) => !p.done && p.dueDate && p.dueDate <= today);
    } else if (ui.personalFilter === "upcoming") {
      list = list.filter((p) => !p.done && p.dueDate && p.dueDate > today);
    } else if (ui.personalFilter === "done") {
      list = list.filter((p) => p.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    }

    if (ui.personalFilter !== "done") {
      list.sort((a, b) => {
        if (a.dueDate && !b.dueDate) return -1;
        if (!a.dueDate && b.dueDate) return 1;
        if (a.dueDate !== b.dueDate) return (a.dueDate || "").localeCompare(b.dueDate || "");
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    }

    if (!list.length) {
      const msg =
        ui.personalFilter === "done"
          ? "Check off a task to see it here."
          : "Type a task above and tap Add — done in one second.";
      el.personalListContainer.innerHTML = `
        <div class="empty-state">
          <h3>${ui.personalFilter === "done" ? "No completed tasks yet" : "All clear"}</h3>
          <p style="margin-bottom:0">${msg}</p>
        </div>
      `;
      return;
    }

    const doneCountAll = tasks.filter((p) => p.done).length;
    const footerRow =
      ui.personalFilter === "done" && doneCountAll > 0
        ? `<div class="personal-footer-row"><span>${doneCountAll} completed</span><button type="button" class="btn btn-danger-ghost btn-sm" id="clear-personal-done-btn">Clear completed</button></div>`
        : "";

    el.personalListContainer.innerHTML =
      footerRow +
      list
        .map((p) => {
          const isOver = !p.done && p.dueDate && p.dueDate < today;
          const isToday = !p.done && p.dueDate === today;
          const pills = [];
          if (p.dueDate) {
            const label =
              p.dueDate === today
                ? "Today"
                : p.dueDate === addDays(today, 1)
                  ? "Tomorrow"
                  : formatDate(p.dueDate);
            pills.push(
              `<span class="meta-pill ${isOver ? "is-overdue" : isToday ? "is-today" : ""}">${escapeHTML(label)}</span>`
            );
          }
          if (p.repeatDaily) {
            pills.push(`<span class="meta-pill">↻ Daily</span>`);
          }
          if (p.reminderTime) {
            pills.push(`<span class="meta-pill">🔔 ${escapeHTML(p.reminderTime)}</span>`);
          }
          return `
            <div class="item-swipe-wrap" data-p-task-id="${escapeHTML(p.id)}">
              <div class="item-swipe-bg" aria-hidden="true">
                <span>✓ ${p.done ? "Undo" : "Done"}</span>
                <span>Delete ✕</span>
              </div>
              <div class="p-task-card spotlight-card ${p.done ? "is-done" : ""}" data-p-task-id="${escapeHTML(p.id)}">
                <button type="button" class="p-check" data-p-action="toggle" aria-label="${p.done ? "Mark not done" : "Mark done"}">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </button>
                <div class="p-body" data-p-action="edit">
                  <p class="p-title">${escapeHTML(p.title)}</p>
                  ${p.notes ? `<p class="p-notes-preview">${escapeHTML(p.notes)}</p>` : ""}
                  ${pills.length ? `<div class="p-meta">${pills.join("")}</div>` : ""}
                </div>
                <button type="button" class="p-delete" data-p-action="delete" title="Delete task" aria-label="Delete task">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                  </svg>
                </button>
              </div>
            </div>
          `;
        })
        .join("");

    runViewChoreography(el.personalListContainer);
  }

  function addPersonalTask(title) {
    const clean = title.trim();
    if (!clean) return;
    const today = todayISO();
    const dueDate =
      ui.personalWhen === "today"
        ? today
        : ui.personalWhen === "tomorrow"
          ? addDays(today, 1)
          : "";
    if (!Array.isArray(state.personalTasks)) state.personalTasks = [];
    state.personalTasks.unshift({
      id: uid("p"),
      title: clean,
      dueDate,
      repeatDaily: ui.personalDaily,
      done: false,
      doneAt: null,
      createdAt: Date.now(),
    });
    ui.personalDaily = false;
    saveState();
    haptic(10);
    render();
    showToast("Personal task added");
  }

  function togglePersonalTask(id, fxX, fxY) {
    const p = (state.personalTasks || []).find((x) => x.id === id);
    if (!p) return;
    snapshotForUndo();
    haptic(15);
    if (!p.done) {
      p.done = true;
      p.doneAt = Date.now();
      spawnConfetti(fxX, fxY);
      if (p.repeatDaily) {
        const nextDue = addDays(p.dueDate && p.dueDate >= todayISO() ? p.dueDate : todayISO(), 1);
        state.personalTasks.unshift({
          id: uid("p"),
          title: p.title,
          dueDate: nextDue,
          repeatDaily: true,
          done: false,
          doneAt: null,
          createdAt: Date.now(),
        });
        showToast("Done · next scheduled tomorrow", "Undo", undoLast);
      } else {
        showToast("Task done!", "Undo", undoLast);
      }
    } else {
      p.done = false;
      p.doneAt = null;
      showToast("Task reopened", "Undo", undoLast);
    }
    p.updatedAt = new Date().toISOString();
    saveState();
    render();
  }

  function deletePersonalTask(id) {
    snapshotForUndo();
    haptic(16);
    markDeleted(id);
    state.personalTasks = (state.personalTasks || []).filter((x) => x.id !== id);
    saveState();
    render();
    showToast("Task deleted", "Undo", undoLast);
  }

  function bindPersonalSwipeGestures() {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let card = null;
    let bg = null;
    let id = null;
    let swiping = false;
    let cancelled = false;

    el.personalListContainer.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length !== 1 || e.target.closest("[data-p-action]")) return;
        const found = e.target.closest(".p-task-card[data-p-task-id]");
        if (!found) return;
        card = found;
        id = found.dataset.pTaskId;
        bg = found.parentElement?.querySelector(".item-swipe-bg");
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        dx = 0;
        swiping = false;
        cancelled = false;
      },
      { passive: true }
    );

    el.personalListContainer.addEventListener(
      "touchmove",
      (e) => {
        if (!card || cancelled) return;
        const mx = e.touches[0].clientX - startX;
        const my = e.touches[0].clientY - startY;
        if (!swiping) {
          if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) {
            cancelled = true;
            return;
          }
          if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.2) {
            swiping = true;
            card.classList.add("is-swiping");
          } else {
            return;
          }
        }
        dx = Math.max(-135, Math.min(135, mx));
        card.style.transform = `translateX(${dx}px)`;
        if (bg) {
          const progress = Math.min(1, Math.abs(dx) / 88);
          bg.style.setProperty("--swipe-alpha", String(0.3 + progress * 0.7));
          bg.style.setProperty("--swipe-scale", String(0.7 + progress * 0.45));
          bg.classList.toggle("show-complete", dx > 12);
          bg.classList.toggle("show-delete", dx < -12);
        }
      },
      { passive: true }
    );

    function finish() {
      if (!card) return;
      const c = card;
      const b = bg;
      const tid = id;
      const fdx = dx;
      const did = swiping;
      card = null;
      bg = null;
      id = null;
      swiping = false;
      cancelled = false;
      if (!did) return;
      touchDragJustEnded = true;
      setTimeout(() => (touchDragJustEnded = false), 260);
      c.classList.remove("is-swiping");
      if (fdx >= 88) {
        const r = c.getBoundingClientRect();
        c.style.transform = "translateX(100%)";
        c.style.opacity = "0";
        setTimeout(() => togglePersonalTask(tid, r.left + r.width * 0.4, r.top + r.height / 2), 140);
      } else if (fdx <= -88) {
        c.style.transform = "translateX(-100%)";
        c.style.opacity = "0";
        setTimeout(() => deletePersonalTask(tid), 140);
      } else {
        c.style.transform = "";
        if (b) b.classList.remove("show-complete", "show-delete");
      }
    }

    el.personalListContainer.addEventListener("touchend", finish, { passive: true });
    el.personalListContainer.addEventListener("touchcancel", finish, { passive: true });
  }

  function renderTimelineTab() {
    const versionTracks = state.versions.length
      ? state.versions
          .map(
            (v) => `
            <div class="card">
              <div class="section-header" style="margin-bottom:4px">
                <div style="display:flex;align-items:center;gap:8px">
                  <span class="ver-pill">${escapeHTML(v.name)}</span>
                  <span class="status-pill status-pill-${v.status === "released" ? "done" : v.status === "delayed" ? "blocked" : "in_progress"}">${escapeHTML(VER_STATUS_META[v.status]?.label || v.status)}</span>
                </div>
                <button type="button" class="section-link" data-edit-version="${escapeHTML(v.id)}">Edit</button>
              </div>
              ${v.summary ? `<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:2px">${escapeHTML(v.summary)}</div>` : ""}
              ${buildStageTrackHTML(v)}
            </div>
          `
          )
          .join("")
      : `<div class="empty-state"><h3>No versions yet</h3><p>Add a version or upload an Excel timeline sheet.</p></div>`;

    // Horizontal schedule bars for items with dates
    const dated = state.items
      .filter((i) => i.startDate || i.targetDate)
      .slice()
      .sort((a, b) => (a.startDate || a.targetDate).localeCompare(b.startDate || b.targetDate));

    let scheduleHTML = "";
    if (dated.length) {
      const allDates = [todayISO()];
      dated.forEach((i) => {
        if (i.startDate) allDates.push(i.startDate);
        if (i.targetDate) allDates.push(i.targetDate);
      });
      allDates.sort();
      const minDate = addDays(allDates[0], -2);
      const maxDate = addDays(allDates[allDates.length - 1], 3);
      const span = Math.max(1, diffDays(maxDate, minDate));
      const todayPct = Math.max(0, Math.min(100, (diffDays(todayISO(), minDate) / span) * 100));

      const bars = dated
        .map((i) => {
          const s = i.startDate || i.targetDate;
          const e = i.targetDate || i.startDate;
          const startIso = s <= e ? s : e;
          const endIso = s <= e ? e : s;
          const left = Math.max(0, (diffDays(startIso, minDate) / span) * 100);
          const width = Math.max(3.5, ((diffDays(endIso, startIso) + 1) / span) * 100);
          return `
            <div class="tl-item" data-item-id="${escapeHTML(i.id)}">
              <div class="tl-item-head">
                <span class="tl-item-title">${i.refId ? `<span class="ref-tag" style="margin-right:5px">${escapeHTML(i.refId)}</span>` : ""}${escapeHTML(i.title)}</span>
                <span class="tl-dates">${escapeHTML(formatDate(startIso))}${startIso !== endIso ? ` – ${escapeHTML(formatDate(endIso))}` : ""}</span>
              </div>
              <div class="tl-track">
                <div class="tl-today-line" style="left:${todayPct.toFixed(1)}%" title="Today"></div>
                <div class="tl-bar tl-bar-${escapeHTML(i.type)}" style="left:${left.toFixed(1)}%;width:${Math.min(100 - left, width).toFixed(1)}%"></div>
              </div>
            </div>
          `;
        })
        .join("");

      scheduleHTML = `
        <div class="card">
          <div class="section-header">
            <h2 class="section-title">CRs, Features &amp; Blockers Schedule</h2>
            <span style="font-size:11px;color:var(--danger);font-weight:600">│ Today</span>
          </div>
          <div class="tl-axis" style="margin-bottom:8px">
            <span>${escapeHTML(formatDate(minDate))}</span>
            <span>${escapeHTML(formatDate(maxDate))}</span>
          </div>
          <div class="timeline-bars">${bars}</div>
        </div>
      `;
    }

    el.tabTimeline.innerHTML = `
      <div class="upload-banner">
        <div>
          <h3 class="upload-banner-title">Import timelines from Excel</h3>
          <p class="upload-banner-desc">Supports <code>.xlsx</code> &amp; <code>.csv</code> sheets with UAT, Preprod, Prod, Start, and Target dates.</p>
        </div>
        <div style="display:flex;gap:7px;flex-wrap:wrap">
          <button type="button" class="btn btn-secondary btn-sm" data-download-tpl="1">Template</button>
          <button type="button" class="btn btn-primary btn-sm" data-open-excel="1">Upload Excel</button>
        </div>
      </div>
      <div>
        <div class="section-header">
          <h2 class="section-title">Environment Release Tracks</h2>
          <button type="button" class="section-link" data-new-version="1">+ Add Version</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px">${versionTracks}</div>
      </div>
      ${scheduleHTML}
    `;
    runViewChoreography(el.tabTimeline);
  }

  function renderVersionsTab() {
    const cards = state.versions
      .map((v) => {
        const items = state.items.filter((i) => i.versionId === v.id);
        const done = items.filter((i) => isClosedStatus(i.status)).length;
        const pct = items.length ? Math.round((done / items.length) * 100) : 0;
        const blockers = items.filter((i) => !isClosedStatus(i.status) && (i.type === "blocker" || i.status === "blocked")).length;
        const bugs = items.filter((i) => i.type === "bug").length;
        const feats = items.filter((i) => i.type === "feature").length;
        const crs = items.filter((i) => i.type === "cr").length;

        return `
          <div class="version-card spotlight-card">
            <div class="version-head">
              <div>
                <h3 class="version-name">
                  ${escapeHTML(v.name)}
                  <span class="status-pill status-pill-${v.status === "released" ? "done" : v.status === "delayed" ? "blocked" : "in_progress"}">${escapeHTML(VER_STATUS_META[v.status]?.label || v.status)}</span>
                </h3>
                ${v.summary ? `<p class="version-summary">${escapeHTML(v.summary)}</p>` : ""}
              </div>
              <strong style="color:var(--accent);font-size:15px" data-count-to="${pct}" data-count-suffix="%">${pct}%</strong>
            </div>

            ${buildStageTrackHTML(v)}

            <div class="version-counts">
              <span class="type-pill type-pill-blocker">${blockers} Open Blocker${blockers === 1 ? "" : "s"}</span>
              <span class="type-pill type-pill-bug">${bugs} Bug${bugs === 1 ? "" : "s"}</span>
              <span class="type-pill type-pill-feature">${feats} Feature${feats === 1 ? "" : "s"}</span>
              <span class="type-pill type-pill-cr">${crs} CR${crs === 1 ? "" : "s"}</span>
            </div>

            <div class="progress-track"><div class="progress-fill" data-progress="${pct}" style="width:${pct}%"></div></div>

            <div class="version-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-filter-version="${escapeHTML(v.id)}">View Items (${items.length})</button>
              <button type="button" class="btn btn-ghost btn-sm" data-edit-version="${escapeHTML(v.id)}">Edit Milestones</button>
            </div>
          </div>
        `;
      })
      .join("");

    el.tabVersions.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <span style="font-size:13px;color:var(--text-secondary)">${state.versions.length} release version${state.versions.length === 1 ? "" : "s"}</span>
        <button type="button" class="btn btn-primary btn-sm" data-new-version="1">+ New Version</button>
      </div>
      ${cards || `<div class="empty-state"><h3>No release versions yet</h3><p>Create a version like v1.0.0 or upload your Excel plan.</p></div>`}
    `;
    runViewChoreography(el.tabVersions);
  }

  // --- Detail Drawer ---
  function openDrawer(itemId) {
    if (!getItemById(itemId)) return;
    ui.selectedItemId = itemId;
    el.drawer.classList.add("open");
    el.drawer.setAttribute("aria-hidden", "false");
    if (window.innerWidth <= 1080) el.drawerBackdrop.hidden = false;
    renderDrawerContent();
  }

  function closeDrawer() {
    ui.selectedItemId = null;
    el.drawer.classList.remove("open");
    el.drawer.setAttribute("aria-hidden", "true");
    el.drawerBackdrop.hidden = true;
  }

  function renderDrawerContent() {
    if (!ui.selectedItemId) return;
    const item = getItemById(ui.selectedItemId);
    if (!item) {
      closeDrawer();
      return;
    }

    el.detailTypeBadge.className = `type-pill type-pill-${item.type}`;
    el.detailTypeBadge.textContent = TYPE_META[item.type]?.label || item.type;
    if (item.refId) {
      el.detailRefBadge.textContent = item.refId;
      el.detailRefBadge.hidden = false;
    } else {
      el.detailRefBadge.hidden = true;
    }

    if (document.activeElement !== el.detailTitle) el.detailTitle.value = item.title;
    if (document.activeElement !== el.detailRef) el.detailRef.value = item.refId || "";
    if (document.activeElement !== el.detailOwner) el.detailOwner.value = item.owner || "";
    if (document.activeElement !== el.detailNotes) el.detailNotes.value = item.notes || "";
    el.detailType.value = item.type;
    el.detailEnv.value = item.env;
    el.detailVersion.value = item.versionId || "";
    el.detailStatus.value = item.status;
    el.detailPriority.value = item.priority || "medium";
    el.detailStart.value = item.startDate || "";
    el.detailTarget.value = item.targetDate || "";
    el.drawerCompleteBtn.textContent = isClosedStatus(item.status) ? "Reopen" : "Mark Done";
    el.detailMeta.textContent = `Logged ${formatShortTs(item.createdAt)}`;

    const subs = item.subtasks || [];
    const done = subs.filter((s) => s.done).length;
    el.subtaskProgress.textContent = subs.length ? `${done}/${subs.length}` : "";
    el.subtaskList.innerHTML = subs
      .map(
        (s) => `
          <li class="subtask-item ${s.done ? "done" : ""}" data-sub-id="${escapeHTML(s.id)}">
            <input type="checkbox" ${s.done ? "checked" : ""} aria-label="Toggle step" />
            <span class="subtask-text">${escapeHTML(s.title)}</span>
            <button type="button" class="subtask-remove" aria-label="Remove">&times;</button>
          </li>`
      )
      .join("");
  }

  // --- Mutations ---
  function toggleItemDone(id, fxX, fxY) {
    const item = getItemById(id);
    if (!item) return;
    snapshotForUndo();
    haptic(15);
    if (isClosedStatus(item.status)) {
      item.status = "in_progress";
      showToast("Item reopened", "Undo", undoLast);
    } else {
      item.status = item.env === "prod" ? "deployed" : "done";
      spawnConfetti(fxX, fxY);
      showToast(`Marked ${STATUS_META[item.status].label}`, "Undo", undoLast);
    }
    item.updatedAt = new Date().toISOString();
    saveState();
    render();
  }

  function deleteItem(id) {
    if (!getItemById(id)) return;
    snapshotForUndo();
    haptic(18);
    markDeleted(id);
    state.items = state.items.filter((i) => i.id !== id);
    if (ui.selectedItemId === id) closeDrawer();
    saveState();
    render();
    showToast("Item deleted", "Undo", undoLast);
  }

  function duplicateItem(id) {
    const item = getItemById(id);
    if (!item) return;
    const copy = {
      ...item,
      id: uid(),
      title: `${item.title} (copy)`,
      refId: item.refId ? `${item.refId}-COPY` : "",
      status: "open",
      createdAt: Date.now(),
      subtasks: (item.subtasks || []).map((s) => ({ ...s, id: uid("s") })),
    };
    state.items.unshift(copy);
    saveState();
    openDrawer(copy.id);
    render();
    showToast("Item duplicated");
  }

  // --- Modals ---
  function openModal(id) {
    const node = document.getElementById(id);
    if (node) node.hidden = false;
  }

  function closeModal(id) {
    const node = document.getElementById(id);
    if (node) node.hidden = true;
  }

  function openConfirm(title, message, okLabel, cb) {
    el.confirmTitle.textContent = title;
    el.confirmMessage.textContent = message;
    el.confirmOkBtn.textContent = okLabel;
    confirmCallback = cb;
    openModal("confirm-modal");
  }

  function openAddSheet() {
    el.addTitleInput.value = "";
    el.addRefInput.value = "";
    el.addOwnerInput.value = "";
    el.addStartInput.value = todayISO();
    el.addTargetInput.value = addDays(todayISO(), 5);
    el.addPrioritySelect.value = ui.addType === "blocker" ? "high" : "medium";
    el.addVersionSelect.value =
      ui.versionFilter !== "all" ? ui.versionFilter : state.versions[0]?.id || "";
    syncAddChips();
    const baseD = parseISO(el.addTargetInput.value) || new Date();
    inlineCalMonth = { year: baseD.getFullYear(), month: baseD.getMonth() };
    renderInlineAddCalendar();
    el.addItemSheet.hidden = false;
    el.fabAdd.classList.add("is-open");
    setTimeout(() => el.addTitleInput.focus(), 80);
  }

  function syncAddChips() {
    el.addTypeChips.querySelectorAll(".sheet-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.addType === ui.addType);
    });
    el.addEnvChips.querySelectorAll(".sheet-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.addEnv === ui.addEnv);
    });
  }

  function openVersionModal(versionId = null) {
    ui.editingVersionId = versionId;
    if (versionId) {
      const v = getVersionById(versionId);
      if (!v) return;
      el.versionModalTitle.textContent = `Edit ${v.name}`;
      el.verName.value = v.name;
      el.verStatus.value = v.status;
      el.verSummary.value = v.summary || "";
      el.verUatDate.value = v.uatDate || "";
      el.verPreprodDate.value = v.preprodDate || "";
      el.verProdDate.value = v.prodDate || "";
      el.verDeleteBtn.hidden = false;
    } else {
      el.versionModalTitle.textContent = "New release version";
      el.verName.value = "";
      el.verStatus.value = "planning";
      el.verSummary.value = "";
      el.verUatDate.value = addDays(todayISO(), 7);
      el.verPreprodDate.value = addDays(todayISO(), 14);
      el.verProdDate.value = addDays(todayISO(), 21);
      el.verDeleteBtn.hidden = true;
    }
    openModal("version-modal");
    setTimeout(() => el.verName.focus(), 40);
  }

  // --- Excel / CSV Import ---
  function downloadCSVTemplate() {
    const csv = window.ReleaseExcel.buildCSVTemplate();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "releasetrack-timeline-template.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Template downloaded");
  }

  function openExcelModal() {
    el.excelError.hidden = true;
    el.excelPreviewArea.hidden = true;
    el.excelConfirmBtn.disabled = true;
    el.excelFileInput.value = "";
    excelState = { sheets: [], sheetIndex: 0, mapping: {}, fileName: "" };
    openModal("excel-modal");
  }

  async function handleExcelFile(file) {
    if (!file) return;
    el.excelError.hidden = true;
    el.excelPreviewArea.hidden = true;
    el.excelConfirmBtn.disabled = true;

    try {
      const sheets = await window.ReleaseExcel.parseSpreadsheetFile(file);
      excelState.sheets = sheets;
      excelState.sheetIndex = 0;
      excelState.fileName = file.name;

      el.excelSheetSelect.innerHTML = sheets
        .map((s, idx) => `<option value="${idx}">${escapeHTML(s.name)} (${Math.max(0, s.rows.length - 1)} rows)</option>`)
        .join("");
      el.excelSheetSelect.hidden = sheets.length <= 1;

      selectExcelSheet(0);
    } catch (err) {
      el.excelError.textContent = err?.message || "Could not parse this file.";
      el.excelError.hidden = false;
    }
  }

  function selectExcelSheet(idx) {
    excelState.sheetIndex = idx;
    const sheet = excelState.sheets[idx];
    if (!sheet || sheet.rows.length < 2) {
      el.excelError.textContent = "This worksheet needs a header row and at least one data row.";
      el.excelError.hidden = false;
      el.excelPreviewArea.hidden = true;
      el.excelConfirmBtn.disabled = true;
      return;
    }

    const headers = sheet.rows[0];
    excelState.mapping = window.ReleaseExcel.detectHeaderMapping(headers);
    const dataRows = sheet.rows.slice(1);

    el.excelFileSummary.textContent = `${excelState.fileName} · ${dataRows.length} rows ready`;
    renderExcelMapping(headers);
    renderExcelPreview(headers, dataRows);
    el.excelPreviewArea.hidden = false;
    el.excelConfirmBtn.disabled = false;
    el.excelConfirmBtn.textContent = `Import ${dataRows.length} Rows`;
  }

  function renderExcelMapping(headers) {
    const colOpts = headers
      .map((h, i) => `<option value="${i}">${escapeHTML(h || `Column ${i + 1}`)}</option>`)
      .join("");

    el.excelMappingGrid.innerHTML = IMPORT_FIELDS.map(
      (f) => `
        <div class="map-field">
          <label for="map-${f.key}">${f.label}</label>
          <select id="map-${f.key}" data-map-key="${f.key}">
            <option value="">— Ignore —</option>
            ${colOpts}
          </select>
        </div>`
    ).join("");

    IMPORT_FIELDS.forEach((f) => {
      const sel = document.getElementById(`map-${f.key}`);
      if (sel && excelState.mapping[f.key] !== undefined) {
        sel.value = String(excelState.mapping[f.key]);
      }
    });
  }

  function getCell(row, key) {
    const idx = excelState.mapping[key];
    if (idx === undefined || idx === "" || idx === null) return "";
    return String(row[Number(idx)] ?? "").trim();
  }

  function renderExcelPreview(headers, dataRows) {
    const sample = dataRows.slice(0, 5);
    const activeCols = [
      { key: "refId", label: "ID" },
      { key: "title", label: "Title" },
      { key: "type", label: "Type" },
      { key: "env", label: "Env" },
      { key: "version", label: "Version" },
      { key: "status", label: "Status" },
      { key: "targetDate", label: "Target" },
      { key: "uatDate", label: "UAT" },
      { key: "preprodDate", label: "Preprod" },
      { key: "prodDate", label: "Prod" },
    ].filter((c) => excelState.mapping[c.key] !== undefined);

    if (!activeCols.length) {
      el.excelPreviewTable.innerHTML = `<tr><td>Map at least the <strong>Title</strong> column to preview rows.</td></tr>`;
      return;
    }

    const head = `<thead><tr>${activeCols.map((c) => `<th>${c.label}</th>`).join("")}</tr></thead>`;
    const body = `<tbody>${sample
      .map(
        (r) =>
          `<tr>${activeCols
            .map((c) => {
              let v = getCell(r, c.key);
              if (["targetDate", "uatDate", "preprodDate", "prodDate"].includes(c.key)) {
                v = window.ReleaseExcel.normalizeDateValue(v) || v;
              }
              return `<td>${escapeHTML(v || "—")}</td>`;
            })
            .join("")}</tr>`
      )
      .join("")}</tbody>`;
    el.excelPreviewTable.innerHTML = head + body;
  }

  function executeExcelImport() {
    const sheet = excelState.sheets[excelState.sheetIndex];
    if (!sheet || sheet.rows.length < 2) return;
    const dataRows = sheet.rows.slice(1);
    const mode = el.excelImportMode.value;
    const RX = window.ReleaseExcel;

    snapshotForUndo();
    if (mode === "replace") {
      state.versions = [];
      state.items = [];
    }

    let importedItems = 0;
    let updatedVersions = 0;

    dataRows.forEach((row) => {
      const rawTitle = getCell(row, "title");
      const rawVer = getCell(row, "version");
      const uatDate = RX.normalizeDateValue(getCell(row, "uatDate"));
      const preprodDate = RX.normalizeDateValue(getCell(row, "preprodDate"));
      const prodDate = RX.normalizeDateValue(getCell(row, "prodDate"));

      // Upsert version & record timeline milestones if present
      let versionObj = null;
      if (rawVer) {
        versionObj = findVersionByName(rawVer);
        if (!versionObj) {
          versionObj = {
            id: uid("ver"),
            name: rawVer,
            summary: "",
            status: prodDate && prodDate <= todayISO() ? "released" : uatDate ? "uat" : "planning",
            uatDate,
            preprodDate,
            prodDate,
          };
          state.versions.push(versionObj);
          updatedVersions++;
        } else {
          let changed = false;
          if (uatDate && uatDate !== versionObj.uatDate) {
            versionObj.uatDate = uatDate;
            changed = true;
          }
          if (preprodDate && preprodDate !== versionObj.preprodDate) {
            versionObj.preprodDate = preprodDate;
            changed = true;
          }
          if (prodDate && prodDate !== versionObj.prodDate) {
            versionObj.prodDate = prodDate;
            changed = true;
          }
          if (changed) updatedVersions++;
        }
      }

      if (!rawTitle) return;

      const refId = getCell(row, "refId");
      const type = RX.normalizeType(getCell(row, "type"), `${refId} ${rawTitle}`);
      const env = RX.normalizeEnv(getCell(row, "env"));
      const status = RX.normalizeStatus(getCell(row, "status"));
      const priority = RX.normalizePriority(getCell(row, "priority"));
      const owner = getCell(row, "owner");
      const startDate = RX.normalizeDateValue(getCell(row, "startDate"));
      const targetDate = RX.normalizeDateValue(getCell(row, "targetDate")) || (env === "uat" ? uatDate : env === "preprod" ? preprodDate : prodDate);
      const notes = getCell(row, "notes");

      const existing =
        mode === "merge" && refId
          ? state.items.find((i) => i.refId && i.refId.toLowerCase() === refId.toLowerCase())
          : null;

      if (existing) {
        existing.title = rawTitle;
        existing.type = type;
        existing.env = env;
        if (versionObj) existing.versionId = versionObj.id;
        existing.status = status;
        existing.priority = priority;
        if (owner) existing.owner = owner;
        if (startDate) existing.startDate = startDate;
        if (targetDate) existing.targetDate = targetDate;
        if (notes) existing.notes = notes;
      } else {
        state.items.push({
          id: uid(),
          refId,
          title: rawTitle,
          type,
          env,
          versionId: versionObj ? versionObj.id : "",
          status,
          priority,
          owner,
          startDate,
          targetDate,
          notes,
          subtasks: [],
          createdAt: Date.now(),
        });
      }
      importedItems++;
    });

    saveState();
    closeModal("excel-modal");
    ui.tab = "timeline";
    render();
    showToast(
      `Imported ${importedItems} item${importedItems === 1 ? "" : "s"}${updatedVersions ? ` · ${updatedVersions} version timeline${updatedVersions === 1 ? "" : "s"}` : ""}`,
      "Undo",
      undoLast
    );
  }

  // --- Backup JSON ---
  function exportBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `releasetrack-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Backup exported");
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.versions) || !Array.isArray(parsed.items)) {
          showToast("Invalid ReleaseTrack backup JSON");
          return;
        }
        snapshotForUndo();
        state = normalizeState(parsed);
        saveState();
        closeModal("settings-modal");
        render();
        showToast(`Restored ${state.items.length} items`, "Undo", undoLast);
      } catch {
        showToast("Could not read JSON file");
      }
    };
    reader.readAsText(file);
  }

  // --- Swipe Gestures (Right = Done/Reopen, Left = Delete) ---
  function bindSwipeGestures() {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let card = null;
    let bg = null;
    let itemId = null;
    let swiping = false;
    let cancelled = false;

    el.itemsListContainer.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length !== 1) return;
        const found = e.target.closest(".item-card[data-item-id]");
        if (!found) return;
        card = found;
        itemId = found.dataset.itemId;
        bg = found.parentElement?.querySelector(".item-swipe-bg");
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        dx = 0;
        swiping = false;
        cancelled = false;
      },
      { passive: true }
    );

    el.itemsListContainer.addEventListener(
      "touchmove",
      (e) => {
        if (!card || cancelled) return;
        const moveX = e.touches[0].clientX - startX;
        const moveY = e.touches[0].clientY - startY;
        if (!swiping) {
          if (Math.abs(moveY) > 10 && Math.abs(moveY) > Math.abs(moveX)) {
            cancelled = true;
            return;
          }
          if (Math.abs(moveX) > 10 && Math.abs(moveX) > Math.abs(moveY) * 1.2) {
            swiping = true;
            card.classList.add("is-swiping");
          } else {
            return;
          }
        }
        dx = Math.max(-135, Math.min(135, moveX));
        card.style.transform = `translateX(${dx}px)`;
        if (bg) {
          const progress = Math.min(1, Math.abs(dx) / 88);
          bg.style.setProperty("--swipe-alpha", String(0.3 + progress * 0.7));
          bg.style.setProperty("--swipe-scale", String(0.7 + progress * 0.45));
          bg.classList.toggle("show-complete", dx > 12);
          bg.classList.toggle("show-delete", dx < -12);
        }
      },
      { passive: true }
    );

    function endSwipe() {
      if (!card) return;
      const activeCard = card;
      const activeBg = bg;
      const activeId = itemId;
      const finalDx = dx;
      const did = swiping;
      card = null;
      bg = null;
      itemId = null;
      swiping = false;
      cancelled = false;
      if (!did) return;

      touchDragJustEnded = true;
      setTimeout(() => (touchDragJustEnded = false), 260);
      activeCard.classList.remove("is-swiping");

      if (finalDx >= 88) {
        const r = activeCard.getBoundingClientRect();
        activeCard.style.transform = "translateX(100%)";
        activeCard.style.opacity = "0";
        setTimeout(() => toggleItemDone(activeId, r.left + r.width * 0.45, r.top + r.height / 2), 140);
      } else if (finalDx <= -88) {
        activeCard.style.transform = "translateX(-100%)";
        activeCard.style.opacity = "0";
        setTimeout(() => deleteItem(activeId), 140);
      } else {
        activeCard.style.transform = "";
        if (activeBg) activeBg.classList.remove("show-complete", "show-delete");
      }
    }

    el.itemsListContainer.addEventListener("touchend", endSwipe, { passive: true });
    el.itemsListContainer.addEventListener("touchcancel", endSwipe, { passive: true });
  }

  // --- Global Event Binding ---
  function setTab(tab) {
    ui.tab = tab;
    const scroller = document.querySelector(".main-scroll");
    if (scroller) scroller.scrollTop = 0;
    render();
  }

  function bindEvents() {
    el.themeToggle.addEventListener("click", toggleTheme);
    el.mobileThemeToggle.addEventListener("click", toggleTheme);
    el.openSettingsBtn.addEventListener("click", () => openModal("settings-modal"));
    el.mobileSettingsBtn.addEventListener("click", () => openModal("settings-modal"));
    el.headerImportBtn.addEventListener("click", openExcelModal);
    el.sidebarImportBtn.addEventListener("click", openExcelModal);
    el.headerAddBtn.addEventListener("click", openAddSheet);
    el.fabAdd.addEventListener("click", () => {
      if (ui.tab === "personal") {
        el.personalAddInput.focus();
        el.personalAddInput.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      openAddSheet();
    });
    el.closeAddSheet.addEventListener("click", () => {
      el.addItemSheet.hidden = true;
      el.fabAdd.classList.remove("is-open");
    });
    el.addItemSheet.addEventListener("click", (e) => {
      if (e.target === el.addItemSheet) {
        el.addItemSheet.hidden = true;
        el.fabAdd.classList.remove("is-open");
      }
    });

    // Global button ripple + card spotlight sheen
    document.addEventListener("click", (e) => {
      const btn = e.target.closest(".btn-primary, .btn-secondary");
      if (btn && !btn.disabled) spawnRipple(btn, e.clientX, e.clientY);
    });
    document.addEventListener(
      "pointermove",
      (e) => {
        const card = e.target.closest?.(".spotlight-card");
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      },
      { passive: true }
    );
    window.addEventListener("resize", () => requestAnimationFrame(positionBottomNavPill));

    // Tab buttons
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        haptic(8);
        setTab(btn.dataset.tab);
      });
    });

    // Delegated clicks inside main content
    document.querySelector(".main-scroll").addEventListener("click", (e) => {
      if (touchDragJustEnded) return;

      const envJump = e.target.closest("[data-env-jump]");
      if (envJump) {
        ui.envFilter = envJump.dataset.envJump;
        ui.typeFilter = "all";
        ui.statusFilter = "active";
        setTab("items");
        return;
      }
      if (e.target.closest("[data-open-excel]")) {
        openExcelModal();
        return;
      }
      if (e.target.closest("[data-download-tpl]")) {
        downloadCSVTemplate();
        return;
      }
      if (e.target.closest("[data-open-add]")) {
        openAddSheet();
        return;
      }
      if (e.target.closest("[data-new-version]")) {
        openVersionModal(null);
        return;
      }
      if (e.target.closest("[data-jump-blockers]")) {
        ui.envFilter = "all";
        ui.typeFilter = "blocker";
        ui.statusFilter = "active";
        setTab("items");
        return;
      }
      const goTab = e.target.closest("[data-go-tab]");
      if (goTab) {
        setTab(goTab.dataset.goTab);
        return;
      }
      const editVer = e.target.closest("[data-edit-version]");
      if (editVer) {
        openVersionModal(editVer.dataset.editVersion);
        return;
      }
      const filterVer = e.target.closest("[data-filter-version]");
      if (filterVer) {
        ui.versionFilter = filterVer.dataset.filterVersion;
        ui.envFilter = "all";
        ui.typeFilter = "all";
        ui.statusFilter = "all";
        setTab("items");
        return;
      }
      const itemEl = e.target.closest("[data-item-id]");
      if (itemEl) {
        openDrawer(itemEl.dataset.itemId);
      }
    });

    // Sidebar env jumps
    document.querySelectorAll(".sidebar [data-env-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.envFilter = btn.dataset.envJump;
        ui.typeFilter = "all";
        ui.statusFilter = "active";
        setTab("items");
      });
    });

    // Items tab filters
    el.searchInput.addEventListener("input", () => {
      ui.search = el.searchInput.value;
      renderItemsTab();
    });
    el.envFilterChips.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-env-filter]");
      if (!chip) return;
      ui.envFilter = chip.dataset.envFilter;
      renderItemsTab();
    });
    el.typeFilterChips.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-type-filter]");
      if (!chip) return;
      ui.typeFilter = chip.dataset.typeFilter;
      renderItemsTab();
    });
    el.versionFilter.addEventListener("change", () => {
      ui.versionFilter = el.versionFilter.value;
      renderItemsTab();
    });
    el.statusFilter.addEventListener("change", () => {
      ui.statusFilter = el.statusFilter.value;
      renderItemsTab();
    });
    el.sortSelect.addEventListener("change", () => {
      ui.sort = el.sortSelect.value;
      renderItemsTab();
    });
    el.dismissSwipeHint.addEventListener("click", () => {
      localStorage.setItem(SWIPE_HINT_KEY, "1");
      el.swipeHint.hidden = true;
    });

    // Personal tab events
    el.personalAddForm.addEventListener("submit", (e) => {
      e.preventDefault();
      addPersonalTask(el.personalAddInput.value);
      el.personalAddInput.value = "";
      el.personalAddInput.focus();
    });
    document.querySelectorAll("[data-p-when]").forEach((chip) => {
      chip.addEventListener("click", () => {
        ui.personalWhen = chip.dataset.pWhen;
        document.querySelectorAll("[data-p-when]").forEach((c) => {
          c.classList.toggle("active", c.dataset.pWhen === ui.personalWhen);
        });
      });
    });
    el.personalDailyToggle.addEventListener("click", () => {
      ui.personalDaily = !ui.personalDaily;
      el.personalDailyToggle.classList.toggle("active", ui.personalDaily);
      el.personalDailyToggle.setAttribute("aria-pressed", String(ui.personalDaily));
    });
    el.personalFilterChips.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-p-filter]");
      if (!chip) return;
      ui.personalFilter = chip.dataset.pFilter;
      renderPersonalTab();
    });
    el.personalListContainer.addEventListener("click", (e) => {
      if (touchDragJustEnded) return;
      if (e.target.closest("#clear-personal-done-btn")) {
        snapshotForUndo();
        state.personalTasks = (state.personalTasks || []).filter((p) => !p.done);
        saveState();
        render();
        showToast("Cleared completed tasks", "Undo", undoLast);
        return;
      }
      const card = e.target.closest("[data-p-task-id]");
      if (!card) return;
      const id = card.dataset.pTaskId;
      const action = e.target.closest("[data-p-action]");
      if (action?.dataset.pAction === "toggle") {
        togglePersonalTask(id, e.clientX, e.clientY);
      } else if (action?.dataset.pAction === "delete") {
        deletePersonalTask(id);
      } else {
        openPersonalEditSheet(id);
      }
    });

    bindSwipeGestures();
    bindPersonalSwipeGestures();

    // Add item sheet
    el.addTypeChips.addEventListener("click", (e) => {
      const c = e.target.closest("[data-add-type]");
      if (!c) return;
      ui.addType = c.dataset.addType;
      el.addPrioritySelect.value = ui.addType === "blocker" ? "high" : "medium";
      syncAddChips();
    });
    el.addEnvChips.addEventListener("click", (e) => {
      const c = e.target.closest("[data-add-env]");
      if (!c) return;
      ui.addEnv = c.dataset.addEnv;
      syncAddChips();
    });
    el.addItemForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = el.addTitleInput.value.trim();
      if (!title) return;
      const newItem = {
        id: uid(),
        refId: el.addRefInput.value.trim(),
        title,
        type: ui.addType,
        env: ui.addEnv,
        versionId: el.addVersionSelect.value,
        status: ui.addType === "blocker" ? "blocked" : "open",
        priority: el.addPrioritySelect.value,
        owner: el.addOwnerInput.value.trim(),
        startDate: el.addStartInput.value,
        targetDate: el.addTargetInput.value,
        notes: "",
        subtasks: [],
        createdAt: Date.now(),
      };
      state.items.unshift(newItem);
      saveState();
      haptic(10);
      el.addItemSheet.hidden = true;
      el.fabAdd.classList.remove("is-open");
      render();
      showToast(`${TYPE_META[newItem.type].label} logged`);
    });

    // Detail drawer
    el.drawerCloseBtn.addEventListener("click", closeDrawer);
    el.drawerBackdrop.addEventListener("click", closeDrawer);
    el.drawerCompleteBtn.addEventListener("click", (e) => {
      if (ui.selectedItemId) toggleItemDone(ui.selectedItemId, e.clientX, e.clientY);
    });
    el.drawerDuplicateBtn.addEventListener("click", () => {
      if (ui.selectedItemId) duplicateItem(ui.selectedItemId);
    });
    el.drawerDeleteBtn.addEventListener("click", () => {
      if (ui.selectedItemId) deleteItem(ui.selectedItemId);
    });

    const bindDetailField = (node, prop, evt = "change", rerenderAll = true) => {
      node.addEventListener(evt, () => {
        const item = getItemById(ui.selectedItemId);
        if (!item) return;
        const val = node.value;
        if (prop === "title" && !val.trim()) return;
        item[prop] = prop === "title" ? val.trim() : val;
        item.updatedAt = new Date().toISOString();
        saveState();
        if (rerenderAll) render();
      });
    };
    bindDetailField(el.detailTitle, "title", "input", true);
    bindDetailField(el.detailRef, "refId", "input", true);
    bindDetailField(el.detailOwner, "owner", "input", true);
    bindDetailField(el.detailType, "type", "change", true);
    bindDetailField(el.detailEnv, "env", "change", true);
    bindDetailField(el.detailVersion, "versionId", "change", true);
    bindDetailField(el.detailStatus, "status", "change", true);
    bindDetailField(el.detailPriority, "priority", "change", true);
    bindDetailField(el.detailStart, "startDate", "change", true);
    bindDetailField(el.detailTarget, "targetDate", "change", true);
    bindDetailField(el.detailNotes, "notes", "input", false);

    el.subtaskForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const item = getItemById(ui.selectedItemId);
      const text = el.subtaskInput.value.trim();
      if (!item || !text) return;
      if (!Array.isArray(item.subtasks)) item.subtasks = [];
      item.subtasks.push({ id: uid("s"), title: text, done: false });
      el.subtaskInput.value = "";
      saveState();
      render();
    });

    el.subtaskList.addEventListener("click", (e) => {
      const item = getItemById(ui.selectedItemId);
      const li = e.target.closest("[data-sub-id]");
      if (!item || !li) return;
      const sid = li.dataset.subId;
      if (e.target.closest(".subtask-remove")) {
        item.subtasks = item.subtasks.filter((s) => s.id !== sid);
        saveState();
        render();
      } else if (e.target.type === "checkbox") {
        const sub = item.subtasks.find((s) => s.id === sid);
        if (sub) {
          sub.done = e.target.checked;
          saveState();
          render();
        }
      }
    });

    // Version form
    el.versionForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = el.verName.value.trim();
      if (!name) return;
      const data = {
        name,
        status: el.verStatus.value,
        summary: el.verSummary.value.trim(),
        uatDate: el.verUatDate.value,
        preprodDate: el.verPreprodDate.value,
        prodDate: el.verProdDate.value,
      };
      if (ui.editingVersionId) {
        const v = getVersionById(ui.editingVersionId);
        if (v) Object.assign(v, data);
        showToast(`${name} updated`);
      } else {
        state.versions.push({ id: uid("ver"), ...data });
        showToast(`${name} created`);
      }
      saveState();
      closeModal("version-modal");
      render();
    });

    el.verDeleteBtn.addEventListener("click", () => {
      const id = ui.editingVersionId;
      const v = getVersionById(id);
      if (!v) return;
      closeModal("version-modal");
      openConfirm(
        `Delete ${v.name}?`,
        "Items linked to this version will be kept as Unassigned.",
        "Delete version",
        () => {
          snapshotForUndo();
          markDeleted(id);
          state.versions = state.versions.filter((x) => x.id !== id);
          state.items.forEach((i) => {
            if (i.versionId === id) i.versionId = "";
          });
          saveState();
          render();
          showToast(`${v.name} deleted`, "Undo", undoLast);
        }
      );
    });

    // Excel modal events
    el.excelPickBtn.addEventListener("click", () => el.excelFileInput.click());
    el.downloadTemplateBtn.addEventListener("click", downloadCSVTemplate);
    el.settingsTemplateBtn.addEventListener("click", downloadCSVTemplate);
    el.excelFileInput.addEventListener("change", () => {
      handleExcelFile(el.excelFileInput.files[0]);
    });
    el.excelSheetSelect.addEventListener("change", () => {
      selectExcelSheet(Number(el.excelSheetSelect.value));
    });
    el.excelMappingGrid.addEventListener("change", (e) => {
      const sel = e.target.closest("[data-map-key]");
      if (!sel) return;
      const key = sel.dataset.mapKey;
      if (sel.value === "") delete excelState.mapping[key];
      else excelState.mapping[key] = Number(sel.value);
      const sheet = excelState.sheets[excelState.sheetIndex];
      if (sheet) renderExcelPreview(sheet.rows[0], sheet.rows.slice(1));
    });
    el.excelConfirmBtn.addEventListener("click", executeExcelImport);

    ["dragenter", "dragover"].forEach((evt) => {
      el.excelDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.excelDropzone.classList.add("drag-active");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      el.excelDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.excelDropzone.classList.remove("drag-active");
      });
    });
    el.excelDropzone.addEventListener("drop", (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handleExcelFile(file);
    });

    // Settings & backup
    el.installAppBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") el.installAppBtn.hidden = true;
      deferredInstallPrompt = null;
    });
    el.exportBtn.addEventListener("click", exportBackup);
    el.importJsonTrigger.addEventListener("click", () => el.importJsonInput.click());
    el.importJsonInput.addEventListener("change", () => {
      importBackup(el.importJsonInput.files[0]);
      el.importJsonInput.value = "";
    });
    el.clearAllBtn.addEventListener("click", () => {
      closeModal("settings-modal");
      openConfirm(
        "Clear all data?",
        "This removes all versions and items from this device so you can start fresh.",
        "Clear all",
        () => {
          snapshotForUndo();
          state = { version: 1, versions: [], items: [], personalTasks: [], sprints: [], sprintTasks: [] };
          saveState();
          closeDrawer();
          render();
          showToast("All data cleared", "Undo", undoLast);
        }
      );
    });

    // Confirm & generic modal close
    el.confirmOkBtn.addEventListener("click", () => {
      closeModal("confirm-modal");
      if (typeof confirmCallback === "function") {
        const fn = confirmCallback;
        confirmCallback = null;
        fn();
      }
    });
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-overlay").forEach((ov) => {
      ov.addEventListener("click", (e) => {
        if (e.target === ov) ov.hidden = true;
      });
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const tag = document.activeElement?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "Escape") {
        const openOv = document.querySelector(".modal-overlay:not([hidden])");
        if (openOv) {
          openOv.hidden = true;
          return;
        }
        if (!el.addItemSheet.hidden) {
          el.addItemSheet.hidden = true;
          el.fabAdd.classList.remove("is-open");
          return;
        }
        if (el.personalEditSheet && !el.personalEditSheet.hidden) {
          el.personalEditSheet.hidden = true;
          return;
        }
        if (el.sprintTaskSheet && !el.sprintTaskSheet.hidden) {
          el.sprintTaskSheet.hidden = true;
          return;
        }
        if (ui.selectedItemId) closeDrawer();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "n") {
        if (ui.tab === "personal") el.personalAddInput.focus();
        else openAddSheet();
      }
      if (e.key === "1") setTab("overview");
      if (e.key === "2") setTab("items");
      if (e.key === "3") setTab("personal");
      if (e.key === "4") setTab("timeline");
      if (e.key === "5") setTab("versions");
    });
  }

  function initInstallUI() {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    if (standalone) {
      el.installCard.hidden = true;
      return;
    }
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream) {
      el.installDesc.innerHTML =
        "Tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong>.";
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      el.installAppBtn.hidden = false;
      el.installDesc.textContent = "Install ReleaseTrack on your home screen for offline use.";
    });
  }

  function handleLaunchParams() {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab && ["overview", "items", "sprints", "personal", "timeline", "versions"].includes(tab)) {
      ui.tab = tab;
    }
    if (params.get("action") === "add") {
      setTimeout(openAddSheet, 120);
    }
  }

  // --- In-Place Service Worker Updates ---
  function showUpdateBanner(reg) {
    swRegistration = reg;
    if (el.updateBanner) el.updateBanner.hidden = false;
    if (el.updateCheckDesc) {
      el.updateCheckDesc.textContent = "A new update is ready — tap Refresh (your data stays safe).";
    }
  }

  function applyPendingUpdate() {
    if (swRegistration && swRegistration.waiting) {
      swRegistration.waiting.postMessage({ type: "SKIP_WAITING" });
    } else {
      window.location.reload();
    }
  }

  async function manualUpdateCheck() {
    if (!swRegistration) {
      if (el.updateCheckDesc) {
        el.updateCheckDesc.textContent = `Running v${APP_VERSION}. Auto-updates work once hosted over HTTPS.`;
      }
      showToast(`Running v${APP_VERSION}`);
      return;
    }
    el.checkUpdateBtn.disabled = true;
    el.updateCheckDesc.textContent = "Checking for updates…";
    try {
      await swRegistration.update();
      if (swRegistration.waiting) {
        showUpdateBanner(swRegistration);
      } else {
        el.updateCheckDesc.textContent = `Up to date (v${APP_VERSION}) — your data stays safe on updates.`;
        showToast("Already on latest version");
      }
    } catch {
      el.updateCheckDesc.textContent = "Could not check right now (offline).";
    } finally {
      el.checkUpdateBtn.disabled = false;
    }
  }

  function registerSW() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(window.location.protocol)) {
      return;
    }

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        swRegistration = reg;
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(reg);
        }
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              showUpdateBanner(reg);
            }
          });
        });

        // Periodically check for updates in the background
        setInterval(() => {
          reg.update().catch(() => {});
        }, 15 * 60 * 1000);
      })
      .catch(() => {});
  }

  // --- Optional Supabase Cloud Sync (Offline-First) ---
  function formatTimeAgo(iso) {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 15) return "just now";
    if (diffSec < 60) return `${diffSec}s ago`;
    if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
    return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function setSyncUI(status, message, errText = "") {
    if (el.syncStatusDot) {
      el.syncStatusDot.className = `sync-dot ${status || ""}`;
    }
    if (el.syncStatusText) el.syncStatusText.textContent = message;
    if (el.sidebarSyncStatus) {
      el.sidebarSyncStatus.textContent =
        status === "synced"
          ? `Cloud synced · ${formatTimeAgo(syncConfig?.lastSyncedAt)}`
          : status === "syncing"
            ? "Syncing with cloud…"
            : status === "pending"
              ? "Offline · sync queued"
              : status === "error"
                ? "Cloud sync needs attention"
                : "Local only · works offline";
    }
    if (el.syncError) {
      el.syncError.textContent = errText;
      el.syncError.hidden = !errText;
    }

    const connected = Boolean(syncConfig && syncConfig.enabled);
    if (el.syncConnectBtn) el.syncConnectBtn.textContent = connected ? "Save Config" : "Connect & Sync";
    if (el.syncNowBtn) el.syncNowBtn.hidden = !connected;
    if (el.syncPullBtn) el.syncPullBtn.hidden = !connected;
    if (el.syncPushBtn) el.syncPushBtn.hidden = !connected;
    if (el.syncDisconnectBtn) el.syncDisconnectBtn.hidden = !connected;
  }

  function initCloudSyncUI() {
    if (el.appVersionBadge) el.appVersionBadge.textContent = `v${APP_VERSION}`;
    if (syncConfig) {
      el.syncUrlInput.value = syncConfig.url;
      el.syncKeyInput.value = syncConfig.anonKey;
      el.syncWorkspaceInput.value = syncConfig.workspaceId;
      if (syncConfig.pendingPush && !navigator.onLine) {
        setSyncUI("pending", `Offline — queued changes for "${syncConfig.workspaceId}".`);
      } else {
        setSyncUI(
          "synced",
          `Connected to "${syncConfig.workspaceId}"${syncConfig.lastSyncedAt ? ` · synced ${formatTimeAgo(syncConfig.lastSyncedAt)}` : ""}.`
        );
      }
      startSyncPolling();
      setTimeout(() => runCloudSync("auto"), 900);
    } else {
      setSyncUI(
        "",
        "Local only — connect a free Supabase project to sync Android, iPhone & desktop."
      );
    }
  }

  function startSyncPolling() {
    clearInterval(syncPollTimer);
    if (!syncConfig || !syncConfig.enabled) return;
    syncPollTimer = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        runCloudSync("auto");
      }
    }, 30000);
  }

  function scheduleCloudPush(immediate = false) {
    if (!syncConfig || !syncConfig.enabled || !window.ReleaseCloudSync) return;
    syncConfig.pendingPush = true;
    window.ReleaseCloudSync.saveConfig(syncConfig);

    if (!navigator.onLine) {
      setSyncUI("pending", `Offline — changes saved locally and queued for "${syncConfig.workspaceId}".`);
      return;
    }

    clearTimeout(syncPushTimer);
    setSyncUI("syncing", "Saving to cloud…");
    if (immediate) {
      runCloudSync("auto");
    } else {
      syncPushTimer = setTimeout(() => runCloudSync("auto"), 350);
    }
  }

  function syncCountsLabel() {
    const sp = (state.sprints || []).length;
    const st = (state.sprintTasks || []).length;
    const it = (state.items || []).length;
    const pt = (state.personalTasks || []).length;
    return `${it} items · ${st} sprint tasks (${sp} sprints) · ${pt} personal`;
  }

  async function runCloudSync(mode = "auto") {
    const CS = window.ReleaseCloudSync;
    if (!CS || !syncConfig || !syncConfig.enabled || syncBusy) return;
    if (!navigator.onLine) {
      setSyncUI("pending", "Offline — will sync automatically when back online.");
      return;
    }

    syncBusy = true;
    setSyncUI("syncing", `Syncing "${syncConfig.workspaceId}"…`);

    try {
      if (mode === "push") {
        const res = await CS.pushWorkspace(syncConfig, state);
        syncConfig.lastSyncedAt = res.updated_at || new Date().toISOString();
        syncConfig.pendingPush = false;
        CS.saveConfig(syncConfig);
        setSyncUI("synced", `Synced "${syncConfig.workspaceId}" · ${formatTimeAgo(syncConfig.lastSyncedAt)}.`);
        return;
      }

      const remote = await CS.pullWorkspace(syncConfig);

      if (mode === "pull") {
        if (!remote || !remote.data) {
          setSyncUI("synced", `No cloud snapshot yet for "${syncConfig.workspaceId}".`);
          showToast("No cloud data found yet");
          return;
        }
        snapshotForUndo();
        state = normalizeState(remote.data);
        state.updatedAt = remote.updated_at || new Date().toISOString();
        saveState({ skipSync: true, skipTimestamp: true });
        syncConfig.lastSyncedAt = state.updatedAt;
        syncConfig.pendingPush = false;
        CS.saveConfig(syncConfig);
        render();
        setSyncUI("synced", `Pulled latest from "${syncConfig.workspaceId}".`);
        showToast("Synced from cloud", "Undo", undoLast);
        return;
      }

      // Auto mode: smart per-item union merge so edits across devices never wipe each other
      if (!remote || !remote.data) {
        const res = await CS.pushWorkspace(syncConfig, state);
        syncConfig.lastSyncedAt = res.updated_at || new Date().toISOString();
        syncConfig.pendingPush = false;
        CS.saveConfig(syncConfig);
        setSyncUI("synced", `Initialized "${syncConfig.workspaceId}" · ${syncCountsLabel()}.`);
        return;
      }

      const remoteState = normalizeState(remote.data);
      const localPending = Boolean(syncConfig.pendingPush);

      if (localPending) {
        // Merge local pending changes WITH remote instead of dropping either side
        state = mergeStates(state, remoteState, remote.updated_at);
        const res = await CS.pushWorkspace(syncConfig, state);
        state.updatedAt = res.updated_at || state.updatedAt;
        saveState({ skipSync: true, skipTimestamp: true });
        syncConfig.lastSyncedAt = state.updatedAt;
        syncConfig.pendingPush = false;
        CS.saveConfig(syncConfig);
        render();
        setSyncUI("synced", `Synced "${syncConfig.workspaceId}" · ${syncCountsLabel()} · ${formatTimeAgo(syncConfig.lastSyncedAt)}.`);
      } else {
        const remoteTime = new Date(remote.updated_at || remote.data.updatedAt || 0).getTime();
        const localTime = new Date(state.updatedAt || 0).getTime();
        const remoteHasMissingSprints =
          !Array.isArray(remote.data.sprints) && (state.sprints || []).length > 0;
        const remoteHasMissingSprintTasks =
          !Array.isArray(remote.data.sprintTasks) && (state.sprintTasks || []).length > 0;

        if (remoteHasMissingSprints || remoteHasMissingSprintTasks) {
          // Keep local sprint data if an older client pushed without sprint arrays
          state = mergeStates(state, remoteState, remote.updated_at);
          const res = await CS.pushWorkspace(syncConfig, state);
          state.updatedAt = res.updated_at || state.updatedAt;
          saveState({ skipSync: true, skipTimestamp: true });
          syncConfig.lastSyncedAt = state.updatedAt;
          CS.saveConfig(syncConfig);
          render();
          setSyncUI("synced", `Synced "${syncConfig.workspaceId}" · ${syncCountsLabel()} · ${formatTimeAgo(syncConfig.lastSyncedAt)}.`);
        } else if (remoteTime > localTime + 200) {
          snapshotForUndo();
          state = mergeStates(state, remoteState, remote.updated_at);
          state.updatedAt = remote.updated_at || state.updatedAt;
          saveState({ skipSync: true, skipTimestamp: true });
          syncConfig.lastSyncedAt = state.updatedAt;
          syncConfig.pendingPush = false;
          CS.saveConfig(syncConfig);
          render();
          setSyncUI("synced", `Updated from cloud · ${syncCountsLabel()} · ${formatTimeAgo(syncConfig.lastSyncedAt)}.`);
        } else {
          syncConfig.lastSyncedAt = new Date().toISOString();
          syncConfig.pendingPush = false;
          CS.saveConfig(syncConfig);
          setSyncUI("synced", `Synced "${syncConfig.workspaceId}" · ${syncCountsLabel()} · ${formatTimeAgo(syncConfig.lastSyncedAt)}.`);
        }
      }
    } catch (err) {
      setSyncUI("error", "Cloud sync paused — local data is safe.", err?.message || "Sync error.");
    } finally {
      syncBusy = false;
    }
  }

  function bindUpdateAndSyncEvents() {
    el.updateLaterBtn.addEventListener("click", () => {
      el.updateBanner.hidden = true;
    });
    el.updateApplyBtn.addEventListener("click", applyPendingUpdate);
    el.checkUpdateBtn.addEventListener("click", manualUpdateCheck);

    el.copySqlBtn.addEventListener("click", async () => {
      const sql = window.ReleaseCloudSync?.SCHEMA_SQL || "";
      try {
        await navigator.clipboard.writeText(sql);
        showToast("SQL copied — paste in Supabase SQL Editor");
      } catch {
        showToast("See supabase-schema.sql in project folder");
      }
    });

    el.syncConnectBtn.addEventListener("click", async () => {
      const CS = window.ReleaseCloudSync;
      const url = el.syncUrlInput.value.trim().replace(/\/+$/, "");
      const anonKey = el.syncKeyInput.value.trim();
      const workspaceId = el.syncWorkspaceInput.value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-");

      if (!url || !CS.isValidUrl(url)) {
        setSyncUI("error", "Check your Supabase URL.", "Enter a valid https://….supabase.co project URL.");
        return;
      }
      if (!anonKey || anonKey.length < 20) {
        setSyncUI("error", "Check your anon key.", "Paste your project's public anon key from Supabase API settings.");
        return;
      }
      if (!workspaceId || workspaceId.length < 4) {
        setSyncUI("error", "Choose a Workspace ID.", "Use at least 4 letters, numbers, dashes, or underscores.");
        return;
      }

      el.syncWorkspaceInput.value = workspaceId;
      syncConfig = {
        url,
        anonKey,
        workspaceId,
        enabled: true,
        lastSyncedAt: null,
        pendingPush: false,
      };
      CS.saveConfig(syncConfig);
      startSyncPolling();
      await runCloudSync("auto");
    });

    el.syncNowBtn.addEventListener("click", () => runCloudSync("auto"));
    el.syncPullBtn.addEventListener("click", () => runCloudSync("pull"));
    el.syncPushBtn.addEventListener("click", () => runCloudSync("push"));
    el.syncDisconnectBtn.addEventListener("click", () => {
      clearInterval(syncPollTimer);
      clearTimeout(syncPushTimer);
      syncConfig = null;
      window.ReleaseCloudSync?.saveConfig(null);
      setSyncUI("", "Disconnected — all data remains saved locally on this device.");
      showToast("Cloud sync disconnected");
    });

    window.addEventListener("online", () => {
      if (syncConfig && syncConfig.enabled) runCloudSync("auto");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        if (syncConfig && syncConfig.enabled && syncConfig.pendingPush && navigator.onLine) {
          clearTimeout(syncPushTimer);
          runCloudSync("auto");
        }
      } else if (document.visibilityState === "visible") {
        if (swRegistration) swRegistration.update().catch(() => {});
        if (syncConfig && syncConfig.enabled) runCloudSync("auto");
      }
    });
    window.addEventListener("pagehide", () => {
      if (syncConfig && syncConfig.enabled && syncConfig.pendingPush && navigator.onLine) {
        clearTimeout(syncPushTimer);
        runCloudSync("auto");
      }
    });
  }

  // --- Tap-to-Edit Personal Tasks ---
  function syncPeWhenChips(iso) {
    const today = todayISO();
    const tomorrow = addDays(today, 1);
    const active = !iso ? "anytime" : iso === today ? "today" : iso === tomorrow ? "tomorrow" : "";
    document.querySelectorAll("[data-pe-when]").forEach((c) => {
      c.classList.toggle("active", c.dataset.peWhen === active);
    });
  }

  function openPersonalEditSheet(id) {
    const p = (state.personalTasks || []).find((x) => x.id === id);
    if (!p) return;
    ui.editingPersonalId = id;
    ui.peDaily = Boolean(p.repeatDaily);
    el.peTitle.value = p.title;
    el.peDate.value = p.dueDate || "";
    el.peReminder.value = p.reminderTime || "";
    el.peNotes.value = p.notes || "";
    el.peDailyToggle.classList.toggle("active", ui.peDaily);
    el.peDailyToggle.setAttribute("aria-pressed", String(ui.peDaily));
    el.peToggleDoneBtn.textContent = p.done ? "Reopen" : "Mark Done";
    syncPeWhenChips(p.dueDate || "");
    el.personalEditSheet.hidden = false;
    setTimeout(() => el.peTitle.focus(), 60);
  }

  function closePersonalEditSheet() {
    ui.editingPersonalId = null;
    el.personalEditSheet.hidden = true;
  }

  // --- Export Project & Personal Tasks to CSV (Excel-ready UTF-8 BOM) ---
  function csvCell(val) {
    return `"${String(val ?? "").replace(/"/g, '""')}"`;
  }

  function downloadCSV(filename, rows) {
    const csv = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportProjectCSV(onlyFiltered = false) {
    const items = onlyFiltered ? getFilteredItems() : state.items;
    const header = [
      "ID", "Title", "Type", "Environment", "Version", "Status",
      "Priority", "Owner", "Start Date", "Target Date",
      "UAT Date", "Preprod Date", "Prod Date", "Notes",
    ];
    const rows = [header];
    items.forEach((i) => {
      const v = getVersionById(i.versionId);
      rows.push([
        i.refId || "",
        i.title || "",
        TYPE_META[i.type]?.label || i.type,
        ENV_META[i.env]?.label || i.env,
        v ? v.name : "",
        STATUS_META[i.status]?.label || i.status,
        i.priority || "",
        i.owner || "",
        i.startDate || "",
        i.targetDate || "",
        v ? v.uatDate || "" : "",
        v ? v.preprodDate || "" : "",
        v ? v.prodDate || "" : "",
        i.notes || "",
      ]);
    });
    downloadCSV(`releasetrack-project-${todayISO()}.csv`, rows);
    showToast(`Exported ${items.length} project item${items.length === 1 ? "" : "s"}`);
  }

  function exportPersonalCSV() {
    const tasks = state.personalTasks || [];
    const rows = [["Title", "Status", "Due Date", "Reminder", "Daily", "Notes"]];
    tasks.forEach((p) => {
      rows.push([
        p.title || "",
        p.done ? "Completed" : "Active",
        p.dueDate || "",
        p.reminderTime || "",
        p.repeatDaily ? "Yes" : "No",
        p.notes || "",
      ]);
    });
    downloadCSV(`releasetrack-personal-${todayISO()}.csv`, rows);
    showToast(`Exported ${tasks.length} personal task${tasks.length === 1 ? "" : "s"}`);
  }

  // --- Share Status Report (WhatsApp / Slack / Teams / Email) ---
  function buildStatusReportText() {
    const scope = el.reportVersion.value;
    const isWA = el.reportFormat.value === "whatsapp";
    const bold = (s) => (isWA ? `*${s}*` : s);
    const incBlockers = el.repIncBlockers.checked;
    const incBugs = el.repIncBugs.checked;
    const incFeatures = el.repIncFeatures.checked;
    const incPersonal = el.repIncPersonal.checked;

    const versions =
      scope === "all"
        ? state.versions
        : state.versions.filter((v) => v.id === scope);
    const items =
      scope === "all"
        ? state.items.filter((i) => !isClosedStatus(i.status))
        : state.items.filter((i) => i.versionId === scope && !isClosedStatus(i.status));

    const lines = [];
    const dateLabel = new Date().toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    lines.push(`${isWA ? "🚀 " : ""}${bold("ReleaseTrack Status Update")} — ${dateLabel}`);
    lines.push("");

    if (versions.length) {
      lines.push(bold(isWA ? "📅 Release Timelines" : "RELEASE TIMELINES"));
      versions.forEach((v) => {
        const st = VER_STATUS_META[v.status]?.label || v.status;
        const parts = [];
        if (v.uatDate) parts.push(`UAT: ${formatDate(v.uatDate)}`);
        if (v.preprodDate) parts.push(`Preprod: ${formatDate(v.preprodDate)}`);
        if (v.prodDate) parts.push(`Prod: ${formatDate(v.prodDate)}`);
        lines.push(`• ${bold(v.name)} (${st})${parts.length ? ` — ${parts.join(" | ")}` : ""}`);
      });
      lines.push("");
    }

    const fmtItem = (i) => {
      const ref = i.refId ? `[${i.refId}] ` : "";
      const env = ENV_META[i.env]?.label || i.env;
      const own = i.owner ? ` · ${i.owner}` : "";
      const due = i.targetDate ? ` · Due ${formatDate(i.targetDate)}` : "";
      return `• ${ref}${i.title} (${env}${own}${due})`;
    };

    if (incBlockers) {
      const blockers = items.filter((i) => i.type === "blocker" || i.status === "blocked");
      lines.push(bold(isWA ? `🔴 Blockers (${blockers.length})` : `BLOCKERS (${blockers.length})`));
      if (blockers.length) blockers.forEach((b) => lines.push(fmtItem(b)));
      else lines.push("• None — all clear");
      lines.push("");
    }

    if (incBugs) {
      const bugs = items.filter((i) => i.type === "bug" && i.status !== "blocked");
      lines.push(bold(isWA ? `🟠 Open Bugs (${bugs.length})` : `OPEN BUGS (${bugs.length})`));
      if (bugs.length) bugs.forEach((b) => lines.push(fmtItem(b)));
      else lines.push("• None");
      lines.push("");
    }

    if (incFeatures) {
      const feats = items.filter((i) => (i.type === "feature" || i.type === "cr") && i.status !== "blocked");
      lines.push(bold(isWA ? `✨ Features & CRs (${feats.length})` : `FEATURES & CRs (${feats.length})`));
      if (feats.length) feats.forEach((f) => lines.push(fmtItem(f)));
      else lines.push("• None");
      lines.push("");
    }

    if (incPersonal) {
      const today = todayISO();
      const pTasks = (state.personalTasks || []).filter(
        (p) => !p.done && (!p.dueDate || p.dueDate <= today)
      );
      lines.push(bold(isWA ? `✅ Personal Today (${pTasks.length})` : `PERSONAL TODAY (${pTasks.length})`));
      if (pTasks.length) pTasks.forEach((p) => lines.push(`• ${p.title}`));
      else lines.push("• All caught up");
      lines.push("");
    }

    if (el.repIncSprint && el.repIncSprint.checked) {
      const sp = (state.sprints || []).find((s) => s.status === "active");
      if (sp) {
        const stList = (state.sprintTasks || []).filter((t) => t.sprintId === sp.id);
        const stDone = stList.filter((t) => t.status === "done").length;
        lines.push(bold(isWA ? `⚡ ${sp.name} (${stDone}/${stList.length} done)` : `${sp.name.toUpperCase()} (${stDone}/${stList.length} DONE)`));
        stList.forEach((t) => {
          const ref = t.refId ? `[${t.refId}] ` : "";
          const pts = t.points ? ` · ${t.points}pt` : "";
          const own = t.owner ? ` · ${t.owner}` : "";
          lines.push(`• ${ref}${t.title} (${SPRINT_STATUS_LABEL[t.status] || t.status}${own}${pts})`);
        });
        lines.push("");
      }
    }

    lines.push("Tracked via ReleaseTrack");
    return lines.join("\n").trim();
  }

  function openReportModal() {
    const prev = el.reportVersion.value;
    el.reportVersion.innerHTML =
      `<option value="all">All active releases</option>` +
      state.versions
        .map((v) => `<option value="${escapeHTML(v.id)}">${escapeHTML(v.name)}</option>`)
        .join("");
    if (prev && (prev === "all" || state.versions.some((v) => v.id === prev))) {
      el.reportVersion.value = prev;
    }
    el.reportPreview.value = buildStatusReportText();
    openModal("report-modal");
  }

  // --- Local Reminder Notifications (Android, Desktop & Installed iPhone PWAs) ---
  function loadNotifPrefs() {
    try {
      const raw = localStorage.getItem(NOTIF_PREFS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // Defaults
    }
    return { releaseAlerts: true, personalAlerts: true, digestTime: "09:00" };
  }

  function saveNotifPrefs(prefs) {
    localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
  }

  function getNotifLog() {
    try {
      return JSON.parse(localStorage.getItem(NOTIF_LOG_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function markNotifFired(key) {
    const log = getNotifLog();
    log[key] = Date.now();
    // Keep last 4 days only
    const cutoff = Date.now() - 4 * 86400000;
    Object.keys(log).forEach((k) => {
      if (log[k] < cutoff) delete log[k];
    });
    localStorage.setItem(NOTIF_LOG_KEY, JSON.stringify(log));
  }

  function hasNotifFired(key) {
    return Boolean(getNotifLog()[key]);
  }

  function refreshNotifUI() {
    const prefs = loadNotifPrefs();
    el.notifReleaseToggle.checked = prefs.releaseAlerts !== false;
    el.notifPersonalToggle.checked = prefs.personalAlerts !== false;
    el.notifDigestTime.value = prefs.digestTime || "09:00";

    if (!("Notification" in window)) {
      el.notifStatusDot.className = "sync-dot error";
      el.notifStatusText.textContent =
        "Not supported in this browser tab. On iPhone, add to Home Screen first (iOS 16.4+).";
      el.notifEnableBtn.hidden = true;
      el.notifTestBtn.disabled = true;
      return;
    }

    const perm = Notification.permission;
    el.notifTestBtn.disabled = perm !== "granted";
    if (perm === "granted") {
      el.notifStatusDot.className = "sync-dot synced";
      el.notifStatusText.textContent = "Notifications enabled on this device.";
      el.notifEnableBtn.hidden = true;
    } else if (perm === "denied") {
      el.notifStatusDot.className = "sync-dot error";
      el.notifStatusText.textContent = "Blocked in browser settings — allow notifications for this site to enable reminders.";
      el.notifEnableBtn.hidden = true;
    } else {
      el.notifStatusDot.className = "sync-dot pending";
      el.notifStatusText.textContent = "Tap Enable to receive blocker, Go-Live & personal task reminders.";
      el.notifEnableBtn.hidden = false;
    }
  }

  async function fireLocalNotification(title, body, url = "./") {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const opts = {
      body,
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      data: { url },
    };
    try {
      if (swRegistration && swRegistration.showNotification) {
        await swRegistration.showNotification(title, opts);
      } else {
        new Notification(title, opts);
      }
    } catch {
      // Ignore browser-blocked notification calls
    }
  }

  function checkReminders() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const prefs = loadNotifPrefs();
    const today = todayISO();
    const now = new Date();
    const nowHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    // 1. Personal task exact reminder time checks
    if (prefs.personalAlerts !== false) {
      (state.personalTasks || []).forEach((p) => {
        if (p.done || !p.reminderTime) return;
        if (p.dueDate && p.dueDate !== today) return;
        if (nowHHMM >= p.reminderTime) {
          const key = `${today}:p:${p.id}:${p.reminderTime}`;
          if (!hasNotifFired(key)) {
            markNotifFired(key);
            fireLocalNotification("Personal Task Reminder", p.title, "./?tab=personal");
          }
        }
      });
    }

    // 2. Daily release digest check (overdue blockers + Go-Live dates today/tomorrow)
    const digestTime = prefs.digestTime || "09:00";
    if (prefs.releaseAlerts !== false && nowHHMM >= digestTime) {
      const digestKey = `${today}:digest`;
      if (!hasNotifFired(digestKey)) {
        const blockers = state.items.filter(
          (i) => !isClosedStatus(i.status) && (i.type === "blocker" || i.status === "blocked")
        );
        const upcomingGoLive = state.versions.filter(
          (v) =>
            v.status !== "released" &&
            (v.uatDate === today || v.preprodDate === today || v.prodDate === today || v.prodDate === addDays(today, 1))
        );
        if (blockers.length || upcomingGoLive.length) {
          markNotifFired(digestKey);
          const parts = [];
          if (blockers.length) parts.push(`${blockers.length} open blocker${blockers.length === 1 ? "" : "s"}`);
          if (upcomingGoLive.length) parts.push(`${upcomingGoLive[0].name} milestone due`);
          fireLocalNotification("ReleaseTrack Daily Summary", parts.join(" · "), "./?tab=overview");
        }
      }
    }
  }

  function bindNewFeatureEvents() {
    // Share Status Report
    el.headerReportBtn.addEventListener("click", openReportModal);
    el.itemsReportBtn.addEventListener("click", openReportModal);
    [el.reportVersion, el.reportFormat, el.repIncBlockers, el.repIncBugs, el.repIncFeatures, el.repIncSprint, el.repIncPersonal].forEach(
      (ctrl) => {
        if (!ctrl) return;
        ctrl.addEventListener("change", () => {
          el.reportPreview.value = buildStatusReportText();
        });
      }
    );
    el.reportCopyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(el.reportPreview.value);
        showToast("Status report copied!");
      } catch {
        el.reportPreview.select();
        document.execCommand("copy");
        showToast("Status report copied!");
      }
    });
    el.reportShareBtn.addEventListener("click", async () => {
      const text = el.reportPreview.value;
      if (navigator.share) {
        try {
          await navigator.share({ title: "ReleaseTrack Status Report", text });
          return;
        } catch {
          // User cancelled or unsupported — fall back to copy
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        showToast("Copied — paste in WhatsApp, Slack, or Email");
      } catch {
        showToast("Select preview text to copy");
      }
    });
    el.reportExportCsvBtn.addEventListener("click", () => exportProjectCSV(false));

    // Export CSV
    el.itemsExportBtn.addEventListener("click", () => exportProjectCSV(true));
    el.settingsExportProjectBtn.addEventListener("click", () => exportProjectCSV(false));
    el.settingsExportPersonalBtn.addEventListener("click", exportPersonalCSV);

    // Personal Task Edit Sheet
    el.closePersonalEdit.addEventListener("click", closePersonalEditSheet);
    el.personalEditSheet.addEventListener("click", (e) => {
      if (e.target === el.personalEditSheet) closePersonalEditSheet();
    });
    document.querySelectorAll("[data-pe-when]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const mode = chip.dataset.peWhen;
        const today = todayISO();
        const iso = mode === "today" ? today : mode === "tomorrow" ? addDays(today, 1) : "";
        el.peDate.value = iso;
        syncPeWhenChips(iso);
      });
    });
    el.peDate.addEventListener("change", () => syncPeWhenChips(el.peDate.value));
    el.peDailyToggle.addEventListener("click", () => {
      ui.peDaily = !ui.peDaily;
      el.peDailyToggle.classList.toggle("active", ui.peDaily);
      el.peDailyToggle.setAttribute("aria-pressed", String(ui.peDaily));
    });
    el.personalEditForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const p = (state.personalTasks || []).find((x) => x.id === ui.editingPersonalId);
      const title = el.peTitle.value.trim();
      if (!p || !title) return;
      p.title = title;
      p.dueDate = el.peDate.value;
      p.reminderTime = el.peReminder.value;
      p.notes = el.peNotes.value.trim();
      p.repeatDaily = ui.peDaily;
      p.updatedAt = new Date().toISOString();
      saveState();
      closePersonalEditSheet();
      render();
      showToast("Personal task updated");
    });
    el.peDeleteBtn.addEventListener("click", () => {
      const id = ui.editingPersonalId;
      if (!id) return;
      closePersonalEditSheet();
      deletePersonalTask(id);
    });
    el.peToggleDoneBtn.addEventListener("click", (e) => {
      const id = ui.editingPersonalId;
      if (!id) return;
      closePersonalEditSheet();
      togglePersonalTask(id, e.clientX, e.clientY);
    });

    // Reminders & Notifications
    el.notifEnableBtn.addEventListener("click", async () => {
      if (!("Notification" in window)) return;
      const perm = await Notification.requestPermission();
      refreshNotifUI();
      if (perm === "granted") {
        showToast("Reminders enabled!");
        checkReminders();
      }
    });
    const savePrefsFromUI = () => {
      saveNotifPrefs({
        releaseAlerts: el.notifReleaseToggle.checked,
        personalAlerts: el.notifPersonalToggle.checked,
        digestTime: el.notifDigestTime.value || "09:00",
      });
    };
    el.notifReleaseToggle.addEventListener("change", savePrefsFromUI);
    el.notifPersonalToggle.addEventListener("change", savePrefsFromUI);
    el.notifDigestTime.addEventListener("change", savePrefsFromUI);
    el.notifTestBtn.addEventListener("click", () => {
      fireLocalNotification(
        "ReleaseTrack Test Reminder",
        "Reminders are working on this device!",
        "./?tab=overview"
      );
      showToast("Test notification sent");
    });

    // Check reminders every 60s and when app returns to foreground
    setInterval(checkReminders, 60000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkReminders();
    });
  }

  // --- Interactive Month Calendar Picker (with UAT/Preprod/Prod milestone dots) ---
  let inlineCalMonth = { year: new Date().getFullYear(), month: new Date().getMonth() };
  let modalCalState = { inputId: null, year: new Date().getFullYear(), month: new Date().getMonth() };

  function buildMilestoneDotMap() {
    const map = {};
    state.versions.forEach((v) => {
      if (v.uatDate) {
        if (!map[v.uatDate]) map[v.uatDate] = new Set();
        map[v.uatDate].add("uat");
      }
      if (v.preprodDate) {
        if (!map[v.preprodDate]) map[v.preprodDate] = new Set();
        map[v.preprodDate].add("preprod");
      }
      if (v.prodDate) {
        if (!map[v.prodDate]) map[v.prodDate] = new Set();
        map[v.prodDate].add("prod");
      }
    });
    return map;
  }

  function renderCalendarWidget(container, year, month, selectedISO, rangeStartISO, rangeEndISO, onPick, onShift) {
    const today = todayISO();
    const dotMap = buildMilestoneDotMap();
    const monthLabel = new Date(year, month, 1).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });

    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay(); // 0 = Sun
    const gridStart = new Date(year, month, 1 - startOffset);

    const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
      .map((w) => `<div class="cal-weekday">${w}</div>`)
      .join("");

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = toISODate(d);
      const isOther = d.getMonth() !== month;
      const isToday = iso === today;
      const isSel = iso === selectedISO || iso === rangeStartISO || iso === rangeEndISO;
      const inRange =
        rangeStartISO && rangeEndISO && rangeStartISO < rangeEndISO && iso > rangeStartISO && iso < rangeEndISO;
      const dots = dotMap[iso]
        ? `<div class="cal-dots">${Array.from(dotMap[iso])
            .map((env) => `<span class="cal-dot cal-dot-${env}"></span>`)
            .join("")}</div>`
        : "";
      cells.push(
        `<button type="button" class="cal-day ${isOther ? "is-other-month" : ""} ${isToday ? "is-today" : ""} ${inRange ? "is-in-range" : ""} ${isSel ? "is-selected" : ""}" data-cal-iso="${iso}" aria-label="${iso}">${d.getDate()}${dots}</button>`
      );
    }

    container.innerHTML = `
      <div class="cal-nav-row">
        <button type="button" class="cal-nav-btn" data-cal-shift="-1" aria-label="Previous month">‹</button>
        <span class="cal-month-label">${escapeHTML(monthLabel)}</span>
        <button type="button" class="cal-nav-btn" data-cal-shift="1" aria-label="Next month">›</button>
      </div>
      <div class="cal-weekdays">${weekdays}</div>
      <div class="cal-grid">${cells.join("")}</div>
      <div class="cal-legend">
        <span><i class="cal-dot cal-dot-uat"></i> UAT</span>
        <span><i class="cal-dot cal-dot-preprod"></i> Preprod</span>
        <span><i class="cal-dot cal-dot-prod"></i> Prod</span>
      </div>
    `;

    container.onclick = (e) => {
      const shiftBtn = e.target.closest("[data-cal-shift]");
      if (shiftBtn) {
        onShift(Number(shiftBtn.dataset.calShift));
        return;
      }
      const dayBtn = e.target.closest("[data-cal-iso]");
      if (dayBtn) {
        onPick(dayBtn.dataset.calIso);
      }
    };
  }

  function renderInlineAddCalendar() {
    if (!el.addInlineCalendar) return;
    renderCalendarWidget(
      el.addInlineCalendar,
      inlineCalMonth.year,
      inlineCalMonth.month,
      el.addTargetInput.value,
      el.addStartInput.value,
      el.addTargetInput.value,
      (iso) => {
        el.addTargetInput.value = iso;
        if (el.addStartInput.value && iso < el.addStartInput.value) {
          el.addStartInput.value = iso;
        }
        renderInlineAddCalendar();
      },
      (delta) => {
        const next = new Date(inlineCalMonth.year, inlineCalMonth.month + delta, 1);
        inlineCalMonth = { year: next.getFullYear(), month: next.getMonth() };
        renderInlineAddCalendar();
      }
    );
  }

  function renderModalCalendar() {
    if (!el.modalCalendarGrid || !modalCalState.inputId) return;
    const input = document.getElementById(modalCalState.inputId);
    const val = input ? input.value : "";
    renderCalendarWidget(
      el.modalCalendarGrid,
      modalCalState.year,
      modalCalState.month,
      val,
      "",
      "",
      (iso) => {
        if (input) {
          input.value = iso;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        if (modalCalState.inputId === "add-target-input" || modalCalState.inputId === "add-start-input") {
          renderInlineAddCalendar();
        }
        closeModal("calendar-modal");
      },
      (delta) => {
        const next = new Date(modalCalState.year, modalCalState.month + delta, 1);
        modalCalState.year = next.getFullYear();
        modalCalState.month = next.getMonth();
        renderModalCalendar();
      }
    );
  }

  function openCalendarModal(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const base = parseISO(input.value) || new Date();
    modalCalState = { inputId, year: base.getFullYear(), month: base.getMonth() };
    const isStart = inputId.includes("start");
    el.calendarModalTitle.textContent = isStart ? "Pick Start Date" : "Pick Target Date";
    renderModalCalendar();
    openModal("calendar-modal");
  }

  function bindCalendarEvents() {
    document.addEventListener("click", (e) => {
      const trigger = e.target.closest("[data-open-cal]");
      if (trigger) {
        openCalendarModal(trigger.dataset.openCal);
        return;
      }
      const addQuick = e.target.closest("[data-add-quick-date]");
      if (addQuick) {
        const m = addQuick.dataset.addQuickDate;
        const today = todayISO();
        const iso =
          m === "today" ? today : m === "tomorrow" ? addDays(today, 1) : m === "3d" ? addDays(today, 3) : addDays(today, 7);
        el.addTargetInput.value = iso;
        const d = parseISO(iso);
        if (d) inlineCalMonth = { year: d.getFullYear(), month: d.getMonth() };
        renderInlineAddCalendar();
        return;
      }
      const calQuick = e.target.closest("[data-cal-quick]");
      if (calQuick && modalCalState.inputId) {
        const input = document.getElementById(modalCalState.inputId);
        const m = calQuick.dataset.calQuick;
        const today = todayISO();
        const iso =
          m === "clear"
            ? ""
            : m === "today"
              ? today
              : m === "tomorrow"
                ? addDays(today, 1)
                : m === "3d"
                  ? addDays(today, 3)
                  : addDays(today, 7);
        if (input) {
          input.value = iso;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        if (modalCalState.inputId === "add-target-input" || modalCalState.inputId === "add-start-input") {
          renderInlineAddCalendar();
        }
        closeModal("calendar-modal");
      }
    });

    el.addStartInput.addEventListener("change", renderInlineAddCalendar);
    el.addTargetInput.addEventListener("change", () => {
      const d = parseISO(el.addTargetInput.value);
      if (d) inlineCalMonth = { year: d.getFullYear(), month: d.getMonth() };
      renderInlineAddCalendar();
    });
  }

  // --- Sprint Tasks & Permanent History Archive ---
  const SPRINT_STATUS_LABEL = {
    todo: "To Do",
    in_progress: "In Progress",
    in_review: "In Review",
    done: "Done",
    carried: "Carried Over",
  };

  function getSprintById(id) {
    return (state.sprints || []).find((s) => s.id === id) || null;
  }

  function resolveSelectedSprintId() {
    const sprints = state.sprints || [];
    if (ui.activeSprintId === "all") return "all";
    if (ui.activeSprintId !== "auto" && sprints.some((s) => s.id === ui.activeSprintId)) {
      return ui.activeSprintId;
    }
    const active = sprints.find((s) => s.status === "active") || sprints[0];
    return active ? active.id : "all";
  }

  function renderSprintsTab() {
    const sprints = state.sprints || [];
    const selId = resolveSelectedSprintId();
    const totalArchivedTasks = (state.sprintTasks || []).length;

    el.sprintSelect.innerHTML =
      sprints
        .map((s) => {
          const badge = s.status === "active" ? " (Active)" : s.status === "completed" ? " (Archived)" : " (Planning)";
          return `<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}${badge}</option>`;
        })
        .join("") +
      `<option value="all">All Sprints Archive (${totalArchivedTasks} tasks)</option>`;
    el.sprintSelect.value = selId;

    const currentSprint = selId === "all" ? null : getSprintById(selId);
    el.sprintQuickAdd.hidden = !currentSprint;

    // Summary card
    if (currentSprint) {
      const spTasks = (state.sprintTasks || []).filter((t) => t.sprintId === currentSprint.id);
      const done = spTasks.filter((t) => t.status === "done").length;
      const carried = spTasks.filter((t) => t.status === "carried").length;
      const open = spTasks.length - done - carried;
      const pct = spTasks.length ? Math.round((done / spTasks.length) * 100) : 0;
      const ptsTotal = spTasks.reduce((sum, t) => sum + (Number(t.points) || 0), 0);
      const ptsDone = spTasks
        .filter((t) => t.status === "done")
        .reduce((sum, t) => sum + (Number(t.points) || 0), 0);
      const statusCls =
        currentSprint.status === "completed"
          ? "st-status-done"
          : currentSprint.status === "active"
            ? "st-status-in_progress"
            : "st-status-todo";
      const statusText =
        currentSprint.status === "completed"
          ? "Archived"
          : currentSprint.status === "active"
            ? "Active"
            : "Planning";

      el.sprintSummaryArea.innerHTML = `
        <div class="card spotlight-card">
          <div class="section-header" style="margin-bottom:4px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:17px">${escapeHTML(currentSprint.name)}</strong>
              <span class="status-pill ${statusCls}">${statusText}</span>
              ${currentSprint.startDate || currentSprint.endDate ? `<span class="meta-pill">${escapeHTML(formatDate(currentSprint.startDate))} → ${escapeHTML(formatDate(currentSprint.endDate))}</span>` : ""}
            </div>
            <div style="display:flex;gap:4px">
              ${currentSprint.status === "active" && open > 0 ? `<button type="button" class="section-link" id="sprint-close-carry-btn">Close &amp; Carry Over</button>` : ""}
              <button type="button" class="section-link" id="sprint-edit-btn">Edit</button>
            </div>
          </div>
          ${currentSprint.goal ? `<p style="margin:2px 0 0;font-size:13px;color:var(--text-secondary)">${escapeHTML(currentSprint.goal)}</p>` : ""}
          <div class="sprint-stats-row">
            <span class="meta-pill">${spTasks.length} Total</span>
            <span class="status-pill st-status-done">${done} Done</span>
            <span class="status-pill st-status-in_progress">${open} Open</span>
            ${carried > 0 ? `<span class="status-pill st-status-carried">${carried} Carried</span>` : ""}
            ${ptsTotal > 0 ? `<span class="sprint-pts-pill">${ptsDone}/${ptsTotal} pts</span>` : ""}
          </div>
          <div class="progress-meta">
            <span>${done} of ${spTasks.length} tasks completed</span>
            <strong style="color:var(--accent)">${pct}%</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" data-progress="${pct}" style="width:${pct}%"></div></div>
        </div>
      `;
    } else {
      const allTasks = state.sprintTasks || [];
      const done = allTasks.filter((t) => t.status === "done").length;
      el.sprintSummaryArea.innerHTML = `
        <div class="card">
          <div class="section-header" style="margin-bottom:2px">
            <h2 class="section-title">Permanent Sprint Archive</h2>
            <span class="ver-pill">${sprints.length} Sprint${sprints.length === 1 ? "" : "s"}</span>
          </div>
          <p style="margin:4px 0 0;font-size:13px;color:var(--text-secondary)">
            Showing all <strong>${allTasks.length}</strong> recorded sprint tasks (${done} done) across every sprint for future reference.
          </p>
        </div>
      `;
    }

    // Filter tasks
    let list = (state.sprintTasks || []).slice();
    if (selId !== "all") list = list.filter((t) => t.sprintId === selId);
    if (ui.sprintStatusFilter !== "all") list = list.filter((t) => t.status === ui.sprintStatusFilter);
    const q = ui.sprintSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((t) => {
        const sp = getSprintById(t.sprintId);
        return (
          t.title.toLowerCase().includes(q) ||
          (t.refId && t.refId.toLowerCase().includes(q)) ||
          (t.owner && t.owner.toLowerCase().includes(q)) ||
          (t.notes && t.notes.toLowerCase().includes(q)) ||
          (sp && sp.name.toLowerCase().includes(q))
        );
      });
    }
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (!list.length) {
      el.sprintTasksContainer.innerHTML = `
        <div class="empty-state">
          <h3>No sprint tasks here yet</h3>
          <p style="margin-bottom:0">${currentSprint ? "Add the tasks you're picking up above — stored permanently for future reference." : "Create a new sprint to start logging sprint commitments."}</p>
        </div>
      `;
      return;
    }

    el.sprintTasksContainer.innerHTML = list
      .map((t) => {
        const sp = getSprintById(t.sprintId);
        const ver = getVersionById(t.versionId);
        return `
          <div class="st-card spotlight-card status-${escapeHTML(t.status)}" data-st-id="${escapeHTML(t.id)}">
            <div class="item-card-top">
              <div class="item-badges">
                ${selId === "all" && sp ? `<span class="ver-pill">${escapeHTML(sp.name)}</span>` : ""}
                ${t.refId ? `<span class="ref-tag">${escapeHTML(t.refId)}</span>` : ""}
                ${t.points ? `<span class="sprint-pts-pill">${escapeHTML(t.points)} pt${t.points === "1" ? "" : "s"}</span>` : ""}
                ${ver ? `<span class="ver-pill">${escapeHTML(ver.name)}</span>` : ""}
              </div>
              <span class="status-pill st-status-${escapeHTML(t.status)}">${escapeHTML(SPRINT_STATUS_LABEL[t.status] || t.status)}</span>
            </div>
            <p class="item-title">${escapeHTML(t.title)}</p>
            ${t.notes ? `<p class="p-notes-preview">${escapeHTML(t.notes)}</p>` : ""}
            <div class="item-meta">
              ${t.owner ? `<span class="meta-pill">${escapeHTML(t.owner)}</span>` : ""}
              <span class="meta-pill">Picked ${escapeHTML(formatShortTs(t.createdAt))}</span>
              ${t.completedAt ? `<span class="meta-pill">Done ${escapeHTML(formatShortTs(t.completedAt))}</span>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    runViewChoreography(el.tabSprints);
  }

  function openSprintModal(sprintId = null) {
    ui.editingSprintId = sprintId;
    if (sprintId) {
      const s = getSprintById(sprintId);
      if (!s) return;
      el.sprintModalTitle.textContent = `Edit ${s.name}`;
      el.spName.value = s.name;
      el.spStatus.value = s.status;
      el.spGoal.value = s.goal || "";
      el.spStart.value = s.startDate || "";
      el.spEnd.value = s.endDate || "";
      el.spDeleteBtn.hidden = false;
    } else {
      const nextNum = (state.sprints || []).length + 23;
      el.sprintModalTitle.textContent = "New Sprint";
      el.spName.value = `Sprint ${nextNum}`;
      el.spStatus.value = "active";
      el.spGoal.value = "";
      el.spStart.value = todayISO();
      el.spEnd.value = addDays(todayISO(), 13);
      el.spDeleteBtn.hidden = true;
    }
    openModal("sprint-modal");
    setTimeout(() => el.spName.focus(), 40);
  }

  function openSprintTaskSheet(id) {
    const t = (state.sprintTasks || []).find((x) => x.id === id);
    if (!t) return;
    ui.editingSprintTaskId = id;
    el.steSprint.innerHTML = (state.sprints || [])
      .map((s) => `<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`)
      .join("");
    el.steVersion.innerHTML =
      `<option value="">None</option>` +
      state.versions.map((v) => `<option value="${escapeHTML(v.id)}">${escapeHTML(v.name)}</option>`).join("");

    el.steTitle.value = t.title;
    el.steSprint.value = t.sprintId;
    el.steStatus.value = t.status;
    el.steRef.value = t.refId || "";
    el.steOwner.value = t.owner || "";
    el.stePts.value = t.points || "";
    el.steVersion.value = t.versionId || "";
    el.steNotes.value = t.notes || "";
    el.sprintTaskSheet.hidden = false;
    setTimeout(() => el.steTitle.focus(), 60);
  }

  function closeAndCarryOverSprint(sprintId) {
    const sp = getSprintById(sprintId);
    if (!sp) return;
    const unfinished = (state.sprintTasks || []).filter(
      (t) => t.sprintId === sprintId && t.status !== "done" && t.status !== "carried"
    );
    openConfirm(
      `Archive ${sp.name} & carry over?`,
      `This archives ${sp.name} permanently and copies ${unfinished.length} unfinished task${unfinished.length === 1 ? "" : "s"} into a new active sprint while keeping the original history.`,
      "Archive & Carry Over",
      () => {
        snapshotForUndo();
        sp.status = "completed";
        const newSpId = uid("sp");
        const nextNum = (state.sprints || []).length + 23;
        const newSp = {
          id: newSpId,
          name: `Sprint ${nextNum}`,
          goal: `Carry-over from ${sp.name}`,
          startDate: todayISO(),
          endDate: addDays(todayISO(), 13),
          status: "active",
        };
        state.sprints.unshift(newSp);
        unfinished.forEach((t) => {
          t.status = "carried";
          state.sprintTasks.unshift({
            id: uid("st"),
            sprintId: newSpId,
            refId: t.refId,
            title: t.title,
            owner: t.owner,
            points: t.points,
            status: "todo",
            versionId: t.versionId,
            notes: t.notes ? `${t.notes}\n(Carried from ${sp.name})` : `Carried from ${sp.name}`,
            createdAt: Date.now(),
            completedAt: null,
          });
        });
        ui.activeSprintId = newSpId;
        saveState();
        render();
        showToast(`Archived ${sp.name} · created ${newSp.name}`, "Undo", undoLast);
      }
    );
  }

  function exportSprintsCSV() {
    const rows = [["Sprint", "Sprint Status", "Start", "End", "Ticket ID", "Title", "Owner", "Points", "Task Status", "Version", "Notes"]];
    (state.sprintTasks || []).forEach((t) => {
      const sp = getSprintById(t.sprintId);
      const ver = getVersionById(t.versionId);
      rows.push([
        sp ? sp.name : "",
        sp ? sp.status : "",
        sp ? sp.startDate || "" : "",
        sp ? sp.endDate || "" : "",
        t.refId || "",
        t.title || "",
        t.owner || "",
        t.points || "",
        SPRINT_STATUS_LABEL[t.status] || t.status,
        ver ? ver.name : "",
        t.notes || "",
      ]);
    });
    downloadCSV(`releasetrack-sprints-archive-${todayISO()}.csv`, rows);
    showToast(`Exported ${(state.sprintTasks || []).length} sprint tasks`);
  }

  function bindSprintEvents() {
    el.sprintSelect.addEventListener("change", () => {
      ui.activeSprintId = el.sprintSelect.value;
      renderSprintsTab();
    });
    el.sprintNewBtn.addEventListener("click", () => openSprintModal(null));
    el.sprintExportBtn.addEventListener("click", exportSprintsCSV);
    el.settingsExportSprintBtn.addEventListener("click", exportSprintsCSV);

    el.sprintSummaryArea.addEventListener("click", (e) => {
      if (e.target.closest("#sprint-edit-btn")) {
        const id = resolveSelectedSprintId();
        if (id && id !== "all") openSprintModal(id);
      } else if (e.target.closest("#sprint-close-carry-btn")) {
        const id = resolveSelectedSprintId();
        if (id && id !== "all") closeAndCarryOverSprint(id);
      }
    });

    el.sprintQuickAdd.addEventListener("submit", (e) => {
      e.preventDefault();
      const spId = resolveSelectedSprintId();
      const title = el.stQuickTitle.value.trim();
      if (!spId || spId === "all" || !title) return;
      if (!Array.isArray(state.sprintTasks)) state.sprintTasks = [];
      state.sprintTasks.unshift({
        id: uid("st"),
        sprintId: spId,
        refId: el.stQuickRef.value.trim(),
        title,
        owner: el.stQuickOwner.value.trim(),
        points: el.stQuickPts.value,
        status: "todo",
        versionId: "",
        notes: "",
        createdAt: Date.now(),
        completedAt: null,
        updatedAt: new Date().toISOString(),
      });
      el.stQuickTitle.value = "";
      el.stQuickRef.value = "";
      el.stQuickPts.value = "";
      saveState();
      haptic(10);
      render();
      showToast("Sprint task saved");
    });

    el.sprintSearchInput.addEventListener("input", () => {
      ui.sprintSearch = el.sprintSearchInput.value;
      renderSprintsTab();
    });
    el.sprintStatusFilter.addEventListener("change", () => {
      ui.sprintStatusFilter = el.sprintStatusFilter.value;
      renderSprintsTab();
    });
    el.sprintTasksContainer.addEventListener("click", (e) => {
      const card = e.target.closest("[data-st-id]");
      if (card) openSprintTaskSheet(card.dataset.stId);
    });

    el.sprintForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = el.spName.value.trim();
      if (!name) return;
      const data = {
        name,
        status: el.spStatus.value,
        goal: el.spGoal.value.trim(),
        startDate: el.spStart.value,
        endDate: el.spEnd.value,
      };
      if (ui.editingSprintId) {
        const sp = getSprintById(ui.editingSprintId);
        if (sp) Object.assign(sp, data, { updatedAt: new Date().toISOString() });
        showToast(`${name} updated`);
      } else {
        const id = uid("sp");
        if (!Array.isArray(state.sprints)) state.sprints = [];
        state.sprints.unshift({ id, ...data, updatedAt: new Date().toISOString() });
        ui.activeSprintId = id;
        showToast(`${name} created`);
      }
      saveState();
      closeModal("sprint-modal");
      render();
    });

    el.spDeleteBtn.addEventListener("click", () => {
      const id = ui.editingSprintId;
      const sp = getSprintById(id);
      if (!sp) return;
      closeModal("sprint-modal");
      openConfirm(
        `Delete ${sp.name}?`,
        "This permanently removes this sprint and its logged tasks.",
        "Delete sprint",
        () => {
          snapshotForUndo();
          markDeleted(id);
          state.sprints = state.sprints.filter((s) => s.id !== id);
          state.sprintTasks.filter((t) => t.sprintId === id).forEach((t) => markDeleted(t.id));
          state.sprintTasks = state.sprintTasks.filter((t) => t.sprintId !== id);
          ui.activeSprintId = "auto";
          saveState();
          render();
          showToast(`${sp.name} deleted`, "Undo", undoLast);
        }
      );
    });

    el.closeStSheet.addEventListener("click", () => (el.sprintTaskSheet.hidden = true));
    el.sprintTaskSheet.addEventListener("click", (e) => {
      if (e.target === el.sprintTaskSheet) el.sprintTaskSheet.hidden = true;
    });

    el.stEditForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const t = (state.sprintTasks || []).find((x) => x.id === ui.editingSprintTaskId);
      const title = el.steTitle.value.trim();
      if (!t || !title) return;
      const wasDone = t.status === "done";
      t.title = title;
      t.sprintId = el.steSprint.value;
      t.status = el.steStatus.value;
      t.refId = el.steRef.value.trim();
      t.owner = el.steOwner.value.trim();
      t.points = el.stePts.value;
      t.versionId = el.steVersion.value;
      t.notes = el.steNotes.value.trim();
      if (t.status === "done" && !wasDone) {
        t.completedAt = Date.now();
        spawnConfetti();
      } else if (t.status !== "done") {
        t.completedAt = null;
      }
      t.updatedAt = new Date().toISOString();
      saveState();
      el.sprintTaskSheet.hidden = true;
      render();
      showToast("Sprint task updated");
    });

    el.steDeleteBtn.addEventListener("click", () => {
      const id = ui.editingSprintTaskId;
      if (!id) return;
      snapshotForUndo();
      markDeleted(id);
      state.sprintTasks = (state.sprintTasks || []).filter((t) => t.id !== id);
      el.sprintTaskSheet.hidden = true;
      saveState();
      render();
      showToast("Sprint task deleted", "Undo", undoLast);
    });

    el.stePromoteBtn.addEventListener("click", () => {
      const t = (state.sprintTasks || []).find((x) => x.id === ui.editingSprintTaskId);
      if (!t) return;
      state.items.unshift({
        id: uid(),
        refId: t.refId || "",
        title: t.title,
        type: "feature",
        env: "uat",
        versionId: t.versionId || state.versions[0]?.id || "",
        status: "open",
        priority: "medium",
        owner: t.owner || "",
        startDate: todayISO(),
        targetDate: addDays(todayISO(), 5),
        notes: t.notes || `Promoted from ${getSprintById(t.sprintId)?.name || "sprint"}`,
        subtasks: [],
        createdAt: Date.now(),
      });
      saveState();
      el.sprintTaskSheet.hidden = true;
      render();
      showToast("Copied to UAT Release Items!");
    });
  }

  // --- AI Copilot (Ask AI, Paste-to-Task, Polish Report) ---
  let aiExtractedCache = { items: [], sprintTasks: [], personalTasks: [] };

  function syncAiConfigUI() {
    if (!window.ReleaseAI) return;
    const cfg = window.ReleaseAI.loadConfig();
    if (el.aiBackendSelect) el.aiBackendSelect.value = cfg.backend;
    if (el.aiSupaUrlWrap) el.aiSupaUrlWrap.hidden = cfg.backend !== "supabase";
    if (el.aiSupaUrlInput) el.aiSupaUrlInput.value = cfg.supabaseFnUrl || window.ReleaseAI.DEFAULT_SUPABASE_FN_URL;
    if (el.aiBackendBadge) {
      el.aiBackendBadge.textContent = cfg.backend === "supabase" ? "Supabase · Live" : "Vercel · Live";
    }
  }

  function showAiError(msg) {
    if (!el.aiError) return;
    el.aiError.textContent = msg || "";
    el.aiError.hidden = !msg;
  }

  // Safe rich Markdown renderer — eliminates raw **** / ** / * and styles inline badges
  function formatInlineMarkdown(escaped) {
    let out = escaped;
    // Strip stray empty bold markers like **** or ***
    out = out.replace(/\*{3,}/g, "");
    // Inline code first (protect content inside backticks)
    out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    // Bold (**text**) and single-asterisk bold/emphasis (*text*)
    out = out.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/__([^_\n]+?)__/g, "<strong>$1</strong>");
    out = out.replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=$|[\s.,;:!?)])/g, "$1<strong>$2</strong>");
    // Clean any leftover unmatched double asterisks
    out = out.replace(/\*\*/g, "");
    // Subtle colored tags for key release words (outside HTML tags and <code>)
    let inCode = false;
    out = out
      .split(/(<[^>]+>)/g)
      .map((part) => {
        if (part.startsWith("<")) {
          if (/^<code\b/i.test(part)) inCode = true;
          else if (/^<\/code>/i.test(part)) inCode = false;
          return part;
        }
        if (inCode) return part;
        return part
          .replace(/\b(BLOCKER|BLOCKED)\b/gi, '<span class="ai-tag ai-tag-blocker">$1</span>')
          .replace(/\b(UAT)\b/g, '<span class="ai-tag ai-tag-uat">$1</span>')
          .replace(/\b(Preprod|PREPROD)\b/g, '<span class="ai-tag ai-tag-preprod">$1</span>')
          .replace(/\b(Prod|PROD)\b/g, '<span class="ai-tag ai-tag-prod">$1</span>');
      })
      .join("");
    return out;
  }

  function renderAiMarkdown(rawText) {
    const clean = String(rawText || "")
      .replace(/\r\n/g, "\n")
      .replace(/\*{4,}/g, "")
      .trim();
    if (!clean) return "<p>No response received.</p>";

    const lines = clean.split("\n");
    const html = [];
    let listType = null; // "ul" | "ol"

    const closeList = () => {
      if (listType) {
        html.push(`</${listType}>`);
        listType = null;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        closeList();
        continue;
      }
      // Headings
      const hMatch = line.match(/^#{1,4}\s+(.*)$/);
      if (hMatch) {
        closeList();
        html.push(`<h4>${formatInlineMarkdown(escapeHTML(hMatch[1].replace(/\*+/g, "").trim()))}</h4>`);
        continue;
      }
      // Bullet list items (-, *, •)
      const ulMatch = line.match(/^[-*•]\s+(.*)$/);
      if (ulMatch) {
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          html.push("<ul>");
        }
        html.push(`<li>${formatInlineMarkdown(escapeHTML(ulMatch[1]))}</li>`);
        continue;
      }
      // Numbered list items
      const olMatch = line.match(/^\d+[.)]\s+(.*)$/);
      if (olMatch) {
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          html.push("<ol>");
        }
        html.push(`<li>${formatInlineMarkdown(escapeHTML(olMatch[1]))}</li>`);
        continue;
      }
      // Horizontal rule
      if (/^[-*_]{3,}$/.test(line)) {
        closeList();
        continue;
      }
      // Standalone bold line as subheading
      const boldHead = line.match(/^\*\*([^*]+)\*\*:?$/);
      if (boldHead) {
        closeList();
        html.push(`<h4>${formatInlineMarkdown(escapeHTML(boldHead[1].trim()))}</h4>`);
        continue;
      }

      closeList();
      html.push(`<p>${formatInlineMarkdown(escapeHTML(line))}</p>`);
    }
    closeList();
    return html.join("");
  }

  let aiThinkingTimer = null;
  const THINKING_PHRASES = [
    "Reading your live releases…",
    "Checking blockers & owners…",
    "Scanning sprints & timelines…",
    "Drafting a clean summary…",
  ];

  function createTypingIndicator() {
    const row = document.createElement("div");
    row.className = "ai-row ai-row-bot";
    row.id = "ai-typing-row";
    row.innerHTML = `
      <span class="ai-avatar is-thinking" aria-hidden="true">✦</span>
      <div class="ai-typing-bubble">
        <span class="ai-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="ai-thinking-text">${THINKING_PHRASES[0]}</span>
      </div>
    `;
    el.aiChatLog.appendChild(row);
    el.aiChatLog.scrollTop = el.aiChatLog.scrollHeight;

    let idx = 0;
    clearInterval(aiThinkingTimer);
    aiThinkingTimer = setInterval(() => {
      idx = (idx + 1) % THINKING_PHRASES.length;
      const label = row.querySelector(".ai-thinking-text");
      if (label) label.textContent = THINKING_PHRASES[idx];
    }, 1500);
    return row;
  }

  function removeTypingIndicator() {
    clearInterval(aiThinkingTimer);
    aiThinkingTimer = null;
    const node = document.getElementById("ai-typing-row");
    if (node) node.remove();
  }

  function appendChatMsg(role, text, providerLabel = "") {
    if (!el.aiChatLog) return;
    const row = document.createElement("div");
    row.className = `ai-row ${role === "user" ? "ai-row-user" : "ai-row-bot"}`;

    if (role === "user") {
      const bubble = document.createElement("div");
      bubble.className = "ai-msg ai-msg-user";
      bubble.textContent = text;
      row.appendChild(bubble);
    } else {
      const avatar = document.createElement("span");
      avatar.className = "ai-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = "✦";

      const bubble = document.createElement("div");
      bubble.className = "ai-msg ai-msg-bot";
      bubble.innerHTML = renderAiMarkdown(text);

      const footer = document.createElement("div");
      footer.className = "ai-msg-footer";
      const meta = document.createElement("span");
      meta.textContent = providerLabel ? providerLabel : "ReleaseTrack AI";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "ai-copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(text).replace(/\*{2,}/g, ""));
          copyBtn.textContent = "Copied ✓";
          setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
        } catch {
          showToast("Copied unavailable");
        }
      });
      footer.appendChild(meta);
      footer.appendChild(copyBtn);
      bubble.appendChild(footer);

      row.appendChild(avatar);
      row.appendChild(bubble);
    }

    el.aiChatLog.appendChild(row);
    el.aiChatLog.scrollTop = el.aiChatLog.scrollHeight;
  }

  async function submitAiChat(question) {
    const q = String(question || "").trim();
    if (!q || !window.ReleaseAI || el.aiChatSend.disabled) return;
    showAiError("");
    appendChatMsg("user", q);
    el.aiChatInput.value = "";
    el.aiChatSend.disabled = true;
    el.aiChatInput.disabled = true;
    createTypingIndicator();

    try {
      const res = await window.ReleaseAI.requestAI({
        mode: "chat",
        input: q,
        state,
        syncCfg: syncConfig,
      });
      removeTypingIndicator();
      appendChatMsg("bot", res.text || "No response received.", res.provider || "");
    } catch (err) {
      removeTypingIndicator();
      showAiError(err?.message || "Could not reach AI backend.");
    } finally {
      el.aiChatSend.disabled = false;
      el.aiChatInput.disabled = false;
      el.aiChatInput.focus();
    }
  }

  function renderExtractedPreview() {
    const rows = [];
    aiExtractedCache.items.forEach((it, idx) => {
      rows.push(`
        <label class="ai-ex-item">
          <input type="checkbox" checked data-ex-kind="item" data-ex-idx="${idx}" />
          <div>
            <div><span class="type-pill type-pill-${escapeHTML(it.type || "feature")}">${escapeHTML((it.type || "feature").toUpperCase())}</span> <span class="env-pill env-pill-${escapeHTML(it.env || "uat")}">${escapeHTML((it.env || "uat").toUpperCase())}</span> ${it.refId ? `<span class="ref-tag">${escapeHTML(it.refId)}</span>` : ""}</div>
            <strong>${escapeHTML(it.title || "")}</strong>
            <div style="color:var(--text-muted);font-size:11.5px">${[it.version, it.owner, it.targetDate].filter(Boolean).map(escapeHTML).join(" · ") || "Release item"}</div>
          </div>
        </label>`);
    });
    aiExtractedCache.sprintTasks.forEach((st, idx) => {
      rows.push(`
        <label class="ai-ex-item">
          <input type="checkbox" checked data-ex-kind="sprint" data-ex-idx="${idx}" />
          <div>
            <div><span class="ver-pill">Sprint Task</span> ${st.refId ? `<span class="ref-tag">${escapeHTML(st.refId)}</span>` : ""} ${st.points ? `<span class="sprint-pts-pill">${escapeHTML(st.points)} pts</span>` : ""}</div>
            <strong>${escapeHTML(st.title || "")}</strong>
            <div style="color:var(--text-muted);font-size:11.5px">${[st.owner, st.status].filter(Boolean).map(escapeHTML).join(" · ") || "Current sprint"}</div>
          </div>
        </label>`);
    });
    aiExtractedCache.personalTasks.forEach((pt, idx) => {
      rows.push(`
        <label class="ai-ex-item">
          <input type="checkbox" checked data-ex-kind="personal" data-ex-idx="${idx}" />
          <div>
            <div><span class="status-pill st-status-done">Personal</span></div>
            <strong>${escapeHTML(pt.title || "")}</strong>
            <div style="color:var(--text-muted);font-size:11.5px">${[pt.dueDate, pt.reminderTime ? `🔔 ${pt.reminderTime}` : "", pt.repeatDaily ? "Daily" : ""].filter(Boolean).map(escapeHTML).join(" · ") || "Everyday task"}</div>
          </div>
        </label>`);
    });

    if (!rows.length) {
      el.aiExtractPreview.innerHTML = `<div style="padding:10px;color:var(--text-muted);font-size:12.5px">No structured tasks detected — try adding a bit more detail.</div>`;
      el.aiExtractPreview.hidden = false;
      el.aiExtractActions.hidden = true;
      return;
    }

    el.aiExtractPreview.innerHTML = rows.join("");
    el.aiExtractPreview.hidden = false;
    el.aiExtractActions.hidden = false;
  }

  function bindAiEvents() {
    if (!window.ReleaseAI) return;
    syncAiConfigUI();

    el.headerAiBtn.addEventListener("click", () => {
      syncAiConfigUI();
      showAiError("");
      openModal("ai-modal");
    });

    document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.aiMode;
        document.querySelectorAll("[data-ai-mode]").forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", String(b === btn));
        });
        el.aiPanelChat.hidden = mode !== "chat";
        el.aiPanelExtract.hidden = mode !== "extract";
        showAiError("");
      });
    });

    document.querySelectorAll("[data-ai-prompt]").forEach((chip) => {
      chip.addEventListener("click", () => submitAiChat(chip.dataset.aiPrompt));
    });

    el.aiChatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      submitAiChat(el.aiChatInput.value);
    });

    if (el.aiClearChatBtn) {
      el.aiClearChatBtn.addEventListener("click", () => {
        removeTypingIndicator();
        el.aiChatLog.innerHTML = `
          <div class="ai-row ai-row-bot">
            <span class="ai-avatar" aria-hidden="true">✦</span>
            <div class="ai-msg ai-msg-bot">
              <p>Chat cleared! Ask me anything about your releases, blockers, sprints, or personal tasks.</p>
            </div>
          </div>`;
        showAiError("");
      });
    }

    el.aiExtractBtn.addEventListener("click", async () => {
      const text = el.aiExtractInput.value.trim();
      if (!text) return;
      showAiError("");
      el.aiExtractBtn.disabled = true;
      el.aiExtractBtn.textContent = "Extracting…";
      try {
        const res = await window.ReleaseAI.requestAI({
          mode: "extract",
          input: text,
          state,
          syncCfg: syncConfig,
        });
        aiExtractedCache = res.extracted || { items: [], sprintTasks: [], personalTasks: [] };
        renderExtractedPreview();
      } catch (err) {
        showAiError(err?.message || "Extraction failed.");
      } finally {
        el.aiExtractBtn.disabled = false;
        el.aiExtractBtn.textContent = "✨ Extract Tasks";
      }
    });

    el.aiAddExtractedBtn.addEventListener("click", () => {
      const checked = Array.from(el.aiExtractPreview.querySelectorAll("input[type='checkbox']:checked"));
      if (!checked.length) return;
      snapshotForUndo();
      let added = 0;
      const nowIso = new Date().toISOString();
      const activeSp = (state.sprints || []).find((s) => s.status === "active") || state.sprints[0];

      checked.forEach((box) => {
        const kind = box.dataset.exKind;
        const idx = Number(box.dataset.exIdx);
        if (kind === "item") {
          const it = aiExtractedCache.items[idx];
          if (!it || !it.title) return;
          let verObj = it.version ? findVersionByName(it.version) : null;
          if (it.version && !verObj) {
            verObj = { id: uid("ver"), name: it.version, summary: "", status: "planning", uatDate: "", preprodDate: "", prodDate: "", updatedAt: nowIso };
            state.versions.push(verObj);
          }
          state.items.unshift({
            id: uid(),
            refId: it.refId || "",
            title: it.title,
            type: TYPE_META[it.type] ? it.type : "feature",
            env: ENV_META[it.env] ? it.env : "uat",
            versionId: verObj ? verObj.id : "",
            status: STATUS_META[it.status] ? it.status : it.type === "blocker" ? "blocked" : "open",
            priority: ["high", "medium", "low"].includes(it.priority) ? it.priority : "medium",
            owner: it.owner || "",
            startDate: it.startDate || "",
            targetDate: it.targetDate || "",
            notes: it.notes || "",
            subtasks: [],
            createdAt: Date.now(),
            updatedAt: nowIso,
          });
          added++;
        } else if (kind === "sprint") {
          const st = aiExtractedCache.sprintTasks[idx];
          if (!st || !st.title) return;
          if (!Array.isArray(state.sprintTasks)) state.sprintTasks = [];
          state.sprintTasks.unshift({
            id: uid("st"),
            sprintId: activeSp ? activeSp.id : "",
            refId: st.refId || "",
            title: st.title,
            owner: st.owner || "",
            points: String(st.points || ""),
            status: ["todo", "in_progress", "in_review", "done"].includes(st.status) ? st.status : "todo",
            versionId: "",
            notes: st.notes || "",
            createdAt: Date.now(),
            completedAt: null,
            updatedAt: nowIso,
          });
          added++;
        } else if (kind === "personal") {
          const pt = aiExtractedCache.personalTasks[idx];
          if (!pt || !pt.title) return;
          if (!Array.isArray(state.personalTasks)) state.personalTasks = [];
          state.personalTasks.unshift({
            id: uid("p"),
            title: pt.title,
            notes: pt.notes || "",
            dueDate: pt.dueDate || todayISO(),
            reminderTime: pt.reminderTime || "",
            repeatDaily: Boolean(pt.repeatDaily),
            done: false,
            doneAt: null,
            createdAt: Date.now(),
            updatedAt: nowIso,
          });
          added++;
        }
      });

      saveState();
      el.aiExtractInput.value = "";
      el.aiExtractPreview.hidden = true;
      el.aiExtractActions.hidden = true;
      closeModal("ai-modal");
      render();
      showToast(`Added ${added} task${added === 1 ? "" : "s"} with AI!`, "Undo", undoLast);
    });

    el.reportPolishAiBtn.addEventListener("click", async () => {
      const draft = el.reportPreview.value.trim();
      if (!draft) return;
      el.reportPolishAiBtn.disabled = true;
      el.reportPolishAiBtn.textContent = "Polishing…";
      try {
        const res = await window.ReleaseAI.requestAI({
          mode: "polish",
          input: draft,
          format: el.reportFormat.value,
          state,
          syncCfg: syncConfig,
        });
        el.reportPreview.value = res.text || draft;
        showToast(`Polished via ${res.provider || "AI"}`);
      } catch (err) {
        showToast(err?.message || "Add an AI key in Vercel or Supabase first");
      } finally {
        el.reportPolishAiBtn.disabled = false;
        el.reportPolishAiBtn.textContent = "✨ Polish with AI";
      }
    });

    el.aiBackendSelect.addEventListener("change", () => {
      const cfg = window.ReleaseAI.loadConfig();
      cfg.backend = el.aiBackendSelect.value;
      window.ReleaseAI.saveConfig(cfg);
      syncAiConfigUI();
    });
    el.aiSupaUrlInput.addEventListener("change", () => {
      const cfg = window.ReleaseAI.loadConfig();
      cfg.supabaseFnUrl = el.aiSupaUrlInput.value.trim() || window.ReleaseAI.DEFAULT_SUPABASE_FN_URL;
      window.ReleaseAI.saveConfig(cfg);
    });

    el.aiCheckBtn.addEventListener("click", async () => {
      el.aiCheckBtn.disabled = true;
      el.aiStatusDot.className = "sync-dot syncing";
      el.aiStatusText.textContent = "Checking AI backend…";
      try {
        const st = await window.ReleaseAI.checkStatus(syncConfig);
        if (st.configured) {
          el.aiStatusDot.className = "sync-dot synced";
          el.aiStatusText.textContent = `Connected (${st.backend}) — AI key configured and ready!`;
        } else {
          el.aiStatusDot.className = "sync-dot pending";
          el.aiStatusText.textContent = `Endpoint reachable (${st.backend}) — add AI_GATEWAY_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY to activate.`;
        }
      } catch {
        el.aiStatusDot.className = "sync-dot error";
        el.aiStatusText.textContent = "Not reachable here (expected on local static server — test on Vercel or Supabase backend).";
      } finally {
        el.aiCheckBtn.disabled = false;
      }
    });
  }

  // --- Boot ---
  initTheme();
  initInstallUI();
  bindEvents();
  bindUpdateAndSyncEvents();
  bindNewFeatureEvents();
  bindCalendarEvents();
  bindSprintEvents();
  bindAiEvents();
  handleLaunchParams();
  render();
  refreshNotifUI();
  initCloudSyncUI();
  registerSW();
  setTimeout(checkReminders, 1500);
})();
