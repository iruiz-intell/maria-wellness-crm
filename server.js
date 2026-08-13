"use strict";
/*
 * Maria CRM — lightweight lead-intake CRM + dashboard.
 *
 * Two front doors:
 *  - PUBLIC:  POST /api/public/leads   — the website's contact form posts here.
 *  - STAFF:   /api/leads*, /api/stats  — password-gated dashboard + API, for
 *             Maria/whoever runs the practice's intake to triage leads.
 *
 * Run: `npm install && npm start` (defaults to http://localhost:4000).
 * See README.md for environment variables and the [DATA NEEDED] items that
 * must be set before this touches real client data.
 */
const path = require("path");
const express = require("express");
const session = require("express-session");

const db = require("./lib/db");
const { scoreLead, checkSafetyFlag } = require("./lib/scoring");
const { notifyNewLead } = require("./lib/notify");

const PORT = process.env.PORT || 4000;
const ADMIN_PASSWORD = process.env.CRM_ADMIN_PASSWORD || "change-me-now";
const SESSION_SECRET = process.env.CRM_SESSION_SECRET || "dev-only-insecure-secret-change-me";
const ALLOWED_ORIGIN = process.env.CRM_ALLOWED_ORIGIN || "*"; // [DATA NEEDED] lock to the live site origin before launch

if (ADMIN_PASSWORD === "change-me-now") {
  console.warn(
    "⚠ CRM_ADMIN_PASSWORD is not set — using the insecure default. " +
    "Set a real password before this ever holds real lead data. See README.md."
  );
}

const app = express();
app.use(express.json({ limit: "100kb" }));
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", maxAge: 8 * 60 * 60 * 1000 },
  })
);

// --- CORS: only the public intake route needs cross-origin access, and it
// never uses cookies/credentials, so a permissive origin there is safe. The
// authenticated dashboard API is same-origin only (no CORS headers). ---
app.use("/api/public", (req, res, next) => {
  res.header("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  res.header("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// --- Minimal in-memory rate limiter for the public endpoint (per-IP). ---
const hits = new Map(); // ip -> [timestamps]
const RATE_LIMIT = { windowMs: 10 * 60 * 1000, max: 12 };
function rateLimit(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || "unknown";
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_LIMIT.windowMs);
  if (list.length >= RATE_LIMIT.max) {
    return res.status(429).json({ error: "Too many submissions — please try again later." });
  }
  list.push(now);
  hits.set(ip, list);
  next();
}

// ============================== PUBLIC API ================================

app.post("/api/public/leads", rateLimit, (req, res) => {
  const body = req.body || {};

  // Honeypot: a real visitor never fills this hidden field; a bot usually does.
  if (body.company) {
    return res.status(200).json({ ok: true }); // pretend success, drop silently
  }

  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim();
  if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "A valid name and email are required." });
  }

  const record = {
    name,
    email,
    phone: String(body.phone || "").trim(),
    reason: String(body.reason || "General inquiry").trim(),
    message: String(body.message || "").trim().slice(0, 4000),
    source: String(body.source || "website").trim(),
    page: String(body.page || "").trim(),
    utm_source: String(body.utm_source || "").trim() || undefined,
    utm_medium: String(body.utm_medium || "").trim() || undefined,
    utm_campaign: String(body.utm_campaign || "").trim() || undefined,
  };

  const score = scoreLead(record);
  const safetyFlag = checkSafetyFlag(record.message);
  const lead = db.createLead({ ...record, score, safetyFlag });
  notifyNewLead(lead);

  res.status(201).json({ ok: true, id: lead.id });
});

// ============================== AUTH ======================================

app.post("/api/login", express.json(), (req, res) => {
  const { password } = req.body || {};
  if (password && password === ADMIN_PASSWORD) {
    req.session.authed = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ error: "Incorrect password." });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/session", (req, res) => {
  res.json({ authed: !!(req.session && req.session.authed) });
});

function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  res.status(401).json({ error: "Not authenticated." });
}

// ========================== STAFF DASHBOARD API ============================

app.get("/api/leads", requireAuth, (req, res) => {
  const { stage, q } = req.query;
  res.json({ leads: db.listLeads({ stage, q }) });
});

app.get("/api/leads/:id", requireAuth, (req, res) => {
  const lead = db.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: "Not found." });
  res.json({ lead });
});

app.patch("/api/leads/:id", requireAuth, (req, res) => {
  const allowed = ["stage", "assignedTo"];
  const patch = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }
  const lead = db.updateLead(req.params.id, patch);
  if (!lead) return res.status(404).json({ error: "Not found." });
  res.json({ lead });
});

app.post("/api/leads/:id/notes", requireAuth, (req, res) => {
  const text = String((req.body || {}).text || "").trim();
  if (!text) return res.status(400).json({ error: "Note text is required." });
  const lead = db.addNote(req.params.id, text);
  if (!lead) return res.status(404).json({ error: "Not found." });
  res.json({ lead });
});

app.post("/api/leads/:id/archive", requireAuth, (req, res) => {
  const lead = db.archiveLead(req.params.id);
  if (!lead) return res.status(404).json({ error: "Not found." });
  res.json({ lead });
});

app.get("/api/stats", requireAuth, (req, res) => {
  res.json(db.stats());
});

// ================================ STATIC ===================================

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, () => {
  console.log(`Maria CRM listening on http://localhost:${PORT}`);
});

module.exports = app;
