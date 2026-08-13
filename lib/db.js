"use strict";
/*
 * Zero-dependency JSON-file datastore.
 *
 * Why not SQLite/Postgres: this CRM is scoped for one small practice's lead
 * volume (dozens–hundreds of leads, not millions), and a flat-file store
 * means `npm install` never has to compile a native module — it just works
 * on any machine with Node installed. If Maria's practice grows past what a
 * single JSON file comfortably handles, swap this module for a real
 * database; every other file talks to `db.js`'s exported functions only, so
 * that's a one-file migration.
 *
 * Every mutation is a plain synchronous read-modify-write (fs.*Sync). This
 * is deliberate, not lazy: because Node is single-threaded and none of these
 * functions ever `await` between the read and the write, two "concurrent"
 * requests can never interleave mid-mutation — the first request's sync
 * read+write always fully completes before the next request's JS runs. An
 * earlier version wrapped this in a promise queue for extra safety; that
 * queue meant callers received a Promise instead of the saved record and a
 * caller that forgot to `await` it got back `undefined` fields. Plain sync
 * functions are both simpler and correct here — no `await` required, no way
 * to forget one.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "leads.json");

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ leads: [] }, null, 2));
  }
}
ensureStore();

function readRaw() {
  ensureStore();
  const text = fs.readFileSync(DB_FILE, "utf8");
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`leads.json is corrupt: ${err.message}`);
  }
}

function writeRaw(data) {
  // Write to a temp file then rename — atomic on POSIX and NTFS, so a crash
  // mid-write never leaves leads.json half-written/corrupt.
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

// Synchronous read-modify-write. See the file-header note on why this is
// safe without a promise queue or lock.
function mutate(fn) {
  const data = readRaw();
  const value = fn(data);
  writeRaw(data);
  return value;
}

function listLeads({ stage, q, includeArchived = false } = {}) {
  const { leads } = readRaw();
  return leads
    .filter((l) => includeArchived || !l.archived)
    .filter((l) => !stage || l.stage === stage)
    .filter((l) => {
      if (!q) return true;
      const needle = q.toLowerCase();
      return (
        (l.name || "").toLowerCase().includes(needle) ||
        (l.email || "").toLowerCase().includes(needle) ||
        (l.reason || "").toLowerCase().includes(needle)
      );
    })
    .sort((a, b) => (b.score - a.score) || (b.createdAt.localeCompare(a.createdAt)));
}

function getLead(id) {
  const { leads } = readRaw();
  return leads.find((l) => l.id === id) || null;
}

function createLead(record) {
  return mutate((data) => {
    const lead = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stage: "New",
      archived: false,
      notes: [],
      ...record,
    };
    data.leads.push(lead);
    return lead;
  });
}

function updateLead(id, patch) {
  return mutate((data) => {
    const lead = data.leads.find((l) => l.id === id);
    if (!lead) return null;
    Object.assign(lead, patch, { updatedAt: new Date().toISOString() });
    return lead;
  });
}

function addNote(id, text, author = "team") {
  return mutate((data) => {
    const lead = data.leads.find((l) => l.id === id);
    if (!lead) return null;
    lead.notes = lead.notes || [];
    lead.notes.push({ text, author, at: new Date().toISOString() });
    lead.updatedAt = new Date().toISOString();
    return lead;
  });
}

// Leads are archived, never hard-deleted — a CRM full of real client inquiry
// history should not have a one-click permanent-delete path.
function archiveLead(id) {
  return updateLead(id, { archived: true, stage: "Lost/Archived" });
}

function stats() {
  const { leads } = readRaw();
  const active = leads.filter((l) => !l.archived);
  const byStage = {};
  const bySource = {};
  let scoreSum = 0;
  let flagged = 0;
  for (const l of active) {
    byStage[l.stage] = (byStage[l.stage] || 0) + 1;
    const src = l.utm_source || l.source || "direct";
    bySource[src] = (bySource[src] || 0) + 1;
    scoreSum += l.score || 0;
    if (l.safetyFlag) flagged += 1;
  }
  const consultsBooked = byStage["Consultation Booked"] || 0;
  const clients = byStage["Client"] || 0;
  return {
    total: active.length,
    byStage,
    bySource,
    avgScore: active.length ? Math.round((scoreSum / active.length) * 10) / 10 : 0,
    safetyFlagged: flagged,
    conversionRate: active.length
      ? Math.round(((consultsBooked + clients) / active.length) * 1000) / 10
      : 0,
  };
}

module.exports = {
  listLeads,
  getLead,
  createLead,
  updateLead,
  addNote,
  archiveLead,
  stats,
};
