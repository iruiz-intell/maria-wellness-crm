"use strict";
/*
 * Notification stub.
 *
 * [DATA NEEDED]: no real email/SMS provider is wired up — sending real
 * notifications requires a provider (SMTP creds, Postmark/SendGrid/Twilio
 * API key, etc.) that must come from the practice owner, never invented
 * here. Until then, this logs to the console and to `data/notify.log` so
 * nothing is silently lost, and every caller gets an honest `{sent:false}`
 * back instead of a fabricated "email sent" claim.
 */
const fs = require("fs");
const path = require("path");

const LOG_FILE = path.join(__dirname, "..", "data", "notify.log");

function notifyNewLead(lead) {
  const line = `[${new Date().toISOString()}] NEW LEAD ${lead.id} — ${lead.name} <${lead.email}> ` +
    `score=${lead.score} reason="${lead.reason}"` +
    (lead.safetyFlag ? " ⚠ SAFETY-FLAGGED — review immediately" : "") + "\n";
  try {
    fs.appendFileSync(LOG_FILE, line);
  } catch (_) {
    // Non-fatal — the lead is already saved in leads.json regardless.
  }
  console.log(line.trim());
  return { sent: false, logged: true, reason: "no email/SMS provider configured — see lib/notify.js" };
}

module.exports = { notifyNewLead };
