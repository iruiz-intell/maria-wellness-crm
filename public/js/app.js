/* Maria CRM dashboard — vanilla JS, no build step, no framework. */
const STAGES = ["New", "Contacted", "Consultation Booked", "Client", "Lost/Archived"];

const state = { stage: "", q: "", leads: [], activeId: null };

const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------- session --
async function checkSession() {
  const res = await fetch("/api/session");
  const { authed } = await res.json();
  if (authed) showApp(); else showLogin();
}

function showLogin() {
  $("#login-view").style.display = "flex";
  $("#app-view").style.display = "none";
}
function showApp() {
  $("#login-view").style.display = "none";
  $("#app-view").style.display = "block";
  renderStageTabs();
  loadStats();
  loadLeads();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = $("#login-password").value;
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (res.ok) {
    $("#login-error").textContent = "";
    showApp();
  } else {
    $("#login-error").textContent = "Incorrect password.";
  }
});

$("#logout-btn").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  showLogin();
});

// ------------------------------------------------------------------ stats --
async function loadStats() {
  const res = await fetch("/api/stats");
  if (!res.ok) return;
  const s = await res.json();
  const tiles = [
    { label: "Active leads", value: s.total },
    { label: "Avg. lead score", value: s.avgScore },
    { label: "Consult / client rate", value: `${s.conversionRate}%` },
    { label: "⚠ Safety-flagged", value: s.safetyFlagged, alert: s.safetyFlagged > 0 },
  ];
  $("#stat-strip").innerHTML = tiles
    .map(
      (t) => `<div class="stat-tile ${t.alert ? "alert" : ""}">
        <div class="value">${t.value}</div>
        <div class="label">${t.label}</div>
      </div>`
    )
    .join("");
}

// ------------------------------------------------------------------ tabs ---
function renderStageTabs() {
  const tabs = ["", ...STAGES];
  $("#stage-tabs").innerHTML = tabs
    .map(
      (s) =>
        `<button data-stage="${s}" class="${state.stage === s ? "active" : ""}">${s || "All"}</button>`
    )
    .join("");
  $("#stage-tabs").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.stage = btn.dataset.stage;
      renderStageTabs();
      loadLeads();
    });
  });
}

let searchTimer;
$("#search-input").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = e.target.value;
    loadLeads();
  }, 250);
});

// ----------------------------------------------------------------- leads ---
async function loadLeads() {
  const params = new URLSearchParams();
  if (state.stage) params.set("stage", state.stage);
  if (state.q) params.set("q", state.q);
  const res = await fetch(`/api/leads?${params}`);
  if (!res.ok) return;
  const { leads } = await res.json();
  state.leads = leads;
  renderLeads();
}

function scoreBand(score) {
  if (score >= 55) return "hot";
  if (score >= 30) return "warm";
  return "cool";
}

function renderLeads() {
  const list = $("#lead-list");
  const empty = $("#empty-state");
  if (!state.leads.length) {
    list.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";
  list.innerHTML = state.leads
    .map(
      (l) => `
      <div class="lead-card ${l.safetyFlag ? "safety" : ""}" data-id="${l.id}">
        <div class="score-badge ${scoreBand(l.score)}" title="Lead score">${l.score}</div>
        <div class="lead-main">
          <div class="name">${escapeHtml(l.name)} ${l.safetyFlag ? '<span class="tag-pill danger">⚠ review</span>' : ""}</div>
          <div class="meta">${escapeHtml(l.email)} ${l.phone ? "· " + escapeHtml(l.phone) : ""}</div>
          <div style="margin-top:6px;"><span class="tag-pill">${escapeHtml(l.reason || "General inquiry")}</span>
          <span class="tag-pill">${escapeHtml(l.utm_source || l.source || "direct")}</span></div>
        </div>
        <div class="meta">${timeAgo(l.createdAt)}</div>
        <select class="stage-select" data-id="${l.id}">
          ${STAGES.map((s) => `<option value="${s}" ${s === l.stage ? "selected" : ""}>${s}</option>`).join("")}
        </select>
      </div>`
    )
    .join("");

  list.querySelectorAll(".lead-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.tagName === "SELECT") return;
      openDrawer(card.dataset.id);
    });
  });
  list.querySelectorAll(".stage-select").forEach((sel) => {
    sel.addEventListener("click", (e) => e.stopPropagation());
    sel.addEventListener("change", async (e) => {
      await updateStage(sel.dataset.id, sel.value);
    });
  });
}

async function updateStage(id, stage) {
  await fetch(`/api/leads/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stage }),
  });
  loadLeads();
  loadStats();
}

// ---------------------------------------------------------------- drawer ---
async function openDrawer(id) {
  const res = await fetch(`/api/leads/${id}`);
  if (!res.ok) return;
  const { lead } = await res.json();
  state.activeId = id;

  $("#drawer").innerHTML = `
    <button class="secondary close-btn" id="drawer-close">Close</button>
    <h2>${escapeHtml(lead.name)}</h2>
    <div class="meta" style="color:var(--ink-muted);margin-bottom:10px;">${escapeHtml(lead.email)}${lead.phone ? " · " + escapeHtml(lead.phone) : ""}</div>
    ${lead.safetyFlag ? '<div class="notice-banner">⚠ This message contains crisis-related language. Review immediately — this is a keyword heuristic, not a clinical assessment.</div>' : ""}
    <div class="field"><div class="label">Reason</div>${escapeHtml(lead.reason || "General inquiry")}</div>
    <div class="field"><div class="label">Message</div>${escapeHtml(lead.message || "(no message)")}</div>
    <div class="field"><div class="label">Source</div>${escapeHtml(lead.utm_source || lead.source || "direct")}${lead.utm_campaign ? " / " + escapeHtml(lead.utm_campaign) : ""} — page: ${escapeHtml(lead.page || "n/a")}</div>
    <div class="field"><div class="label">Lead score</div>${lead.score} / 100</div>
    <div class="field"><div class="label">Received</div>${new Date(lead.createdAt).toLocaleString()}</div>
    <div class="field">
      <div class="label">Notes</div>
      <div id="notes-list">${(lead.notes || []).map((n) => `<div class="note-item">${escapeHtml(n.text)}<div class="when">${new Date(n.at).toLocaleString()}</div></div>`).join("") || '<span class="meta">No notes yet.</span>'}</div>
      <form id="note-form" style="margin-top:10px;display:flex;gap:8px;">
        <input type="text" id="note-input" placeholder="Add a note…" style="flex:1;">
        <button type="submit">Add</button>
      </form>
    </div>
    <button class="danger" id="archive-btn" style="margin-top:16px;">Archive lead</button>
  `;

  $("#drawer-close").addEventListener("click", closeDrawer);
  $("#drawer-backdrop").addEventListener("click", closeDrawer);
  $("#note-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#note-input").value.trim();
    if (!text) return;
    await fetch(`/api/leads/${id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    openDrawer(id);
  });
  $("#archive-btn").addEventListener("click", async () => {
    if (!confirm("Archive this lead? It stays in the record, just out of the active view.")) return;
    await fetch(`/api/leads/${id}/archive`, { method: "POST" });
    closeDrawer();
    loadLeads();
    loadStats();
  });

  $("#drawer").classList.add("open");
  $("#drawer-backdrop").classList.add("open");
}

function closeDrawer() {
  $("#drawer").classList.remove("open");
  $("#drawer-backdrop").classList.remove("open");
}

// ----------------------------------------------------------------- utils ---
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

checkSession();
