# Maria CRM — Lead-Intake CRM & Dashboard

A lightweight, self-hosted CRM that captures leads from the
[`maria-wellness-redesign`](https://github.com/iruiz-intell/maria-wellness-redesign) website's contact
form, scores them for "who to call first," flags anything that looks safety-related for immediate human
review, and gives whoever runs intake a simple dashboard to triage and track leads through a pipeline.

No framework build step, no native-module database — `npm install && npm start` and it runs.

---

## How it connects to the website

The website's contact form (`contact.html` / `js/main.js` in `maria-wellness-redesign`) POSTs directly to
this CRM's public intake endpoint:

```
POST {CRM origin}/api/public/leads
```

See `maria-wellness-redesign`'s README for the exact wiring — in short, `contact.html` sets
`window.CRM_API_BASE` to this CRM's URL, and `main.js` `fetch()`s the submission there (falling back to
the original `mailto:` draft if the request fails, so a visitor's message is never silently lost even if
the CRM is offline).

## Run it locally

```bash
npm install
cp .env.example .env   # then edit .env — at minimum set CRM_ADMIN_PASSWORD
npm start
# Dashboard: http://localhost:4000  (staff login)
# Public intake endpoint: http://localhost:4000/api/public/leads
```

## Lead scoring — "optimized lead gen"

Every incoming lead is scored 0–100 on intake (`lib/scoring.js`):

| Signal | Why it matters |
|---|---|
| Specific service selected (EMDR, cultural healing, relationships, chronic illness) | Higher intent than a generic "general inquiry" |
| Phone number provided | Stronger commitment than email-only |
| Message length/specificity | A considered message signals higher intent than a one-liner |
| Came from a tracked campaign (`utm_campaign`/`utm_source`) | Validates which marketing channel is actually converting |

`[RECOMMENDED / VERIFY]`: these weights are a sensible starting point, not a data-proven model — there's
no historical conversion data yet. Once real leads move through the pipeline (New → Contacted →
Consultation Booked → Client), revisit `lib/scoring.js` against `GET /api/stats`'s `conversionRate` and
re-tune.

**Safety flag (not a clinical tool):** any message containing crisis-adjacent language (see
`lib/scoring.js` `SAFETY_KEYWORDS`) is flagged red at the top of the dashboard for a human to check
immediately. This is a blunt keyword match, deliberately over-inclusive — it is **not** a clinical risk
assessment and must never be treated as one. `[VERIFY]`: have the practice review/extend this keyword list
against real intake safety-screening guidance.

**Anti-spam:** a hidden honeypot field (`company`) silently drops bot submissions that fill it in, and the
public endpoint is rate-limited (12 submissions / 10 minutes / IP) so it can't be used to flood the
dashboard.

## API reference

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/public/leads` | none (rate-limited) | Website contact form submits here |
| `POST /api/login` | — | `{ password }` → session cookie |
| `POST /api/logout` | — | Clear session |
| `GET /api/session` | — | `{ authed: bool }` |
| `GET /api/leads?stage=&q=` | session | List active leads, optional stage/search filter |
| `GET /api/leads/:id` | session | One lead, full detail incl. notes |
| `PATCH /api/leads/:id` | session | Update `stage` / `assignedTo` |
| `POST /api/leads/:id/notes` | session | Append a note |
| `POST /api/leads/:id/archive` | session | Archive (never a hard delete — see below) |
| `GET /api/stats` | session | Totals by stage/source, avg score, conversion rate |

## Data model & storage

Leads live in `data/leads.json` (gitignored — it's real client data, never commit it). Every write goes
through a single serialized queue in `lib/db.js` so concurrent requests can't corrupt the file, and writes
are atomic (write-to-temp-then-rename). **Leads are archived, never hard-deleted** — there is no delete
endpoint. If this practice's volume ever outgrows a JSON file, swap `lib/db.js` for a real database; every
route only calls its exported functions, so that's a one-file migration.

## `[DATA NEEDED]` before this touches real client data

- **`CRM_ADMIN_PASSWORD`** — set a real password (the shipped default is intentionally insecure and logs a
  warning on startup if left unset).
- **`CRM_SESSION_SECRET`** — set a real random secret.
- **`CRM_ALLOWED_ORIGIN`** — lock CORS to the live website's real origin instead of `*`.
- **A real notification channel** — `lib/notify.js` currently only logs new leads to the console and
  `data/notify.log`; no email/SMS is actually sent. Wire a real provider (SMTP, Postmark, SendGrid,
  Twilio…) before relying on it to alert anyone in real time.
- **Hosting** — this needs to run somewhere reachable by the website (Render, Railway, Fly.io, a small VPS,
  etc.) with persistent disk for `data/leads.json`, or migrate to a hosted database first.
- **HTTPS** — serve this over TLS in production; session cookies and lead PII should never travel in the
  clear.

## An honest security note

This is scoped as a small-practice lead-intake tool, not an audited system of record for protected health
information. It has: a single shared staff password (not per-user accounts, no MFA, no audit log of who
viewed what), a JSON-file datastore (no encryption at rest by default), and no independent security
review. **Do not treat this as HIPAA-compliant** — nothing here has been verified against that standard.
If Maria's practice needs to store actual clinical/PHI data long-term, a purpose-built, compliance-audited
platform (e.g. SimplePractice, TherapyNotes) is the safer choice for that data; this CRM is well-suited to
pre-clinical lead triage — name, contact info, and "what are they interested in" — not clinical records.

## Project structure

```
server.js          Express app: public intake route, session auth, staff API, static hosting
lib/db.js          JSON-file datastore (atomic writes, serialized queue, archive-not-delete)
lib/scoring.js      Lead scoring + safety-keyword flag
lib/notify.js       New-lead notification stub (console + log file; no real email/SMS wired up)
public/             Dashboard front end (vanilla HTML/CSS/JS, same design system as the website)
data/               Runtime data (gitignored) — leads.json, notify.log
```
