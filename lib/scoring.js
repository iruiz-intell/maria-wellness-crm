"use strict";
/*
 * Lead scoring — "optimized lead gen" heuristic.
 *
 * [RECOMMENDED / VERIFY]: these weights are a reasonable starting point, not
 * a proven conversion model — there is no historical Maria Wellness data to
 * calibrate against yet. Re-tune once real lead → consult → client outcomes
 * exist (see `stats.conversionRate` in the dashboard, and cross-reference
 * against which score bands actually convert).
 *
 * Score is 0–100. Higher = warmer lead, worth contacting first.
 */

const REASON_WEIGHTS = {
  // Service-specific inquiries signal higher intent than a general question.
  "EMDR & trauma therapy": 20,
  "Cultural & intergenerational healing": 18,
  "Relationships, boundaries & emotional regulation": 18,
  "Chronic illness-informed therapy": 18,
  "Insurance / rates question": 8, // price-shopping signal, still real intent
  "General inquiry": 10,
};

// Keyword flag, NOT a clinical risk assessment. This exists so a message
// mentioning crisis language surfaces at the top of the dashboard for a
// human to review immediately — it is deliberately over-inclusive (a false
// positive costs a human 10 seconds of reading; a false negative could cost
// far more). [VERIFY]: replace/extend this list with actual clinical intake
// safety-screening guidance from the practice before relying on it.
const SAFETY_KEYWORDS = [
  "suicide", "suicidal", "kill myself", "end my life", "self-harm", "self harm",
  "hurt myself", "want to die", "crisis", "overdose", "abuse right now",
  "unsafe at home", "emergency",
];

function scoreLead({ reason, message = "", phone, utm_campaign, utm_source }) {
  let score = 0;
  score += REASON_WEIGHTS[reason] ?? REASON_WEIGHTS["General inquiry"];

  // A phone number is a stronger commitment than email alone.
  if (phone && phone.trim().length >= 7) score += 15;

  // A longer, specific message signals a more considered, higher-intent inquiry
  // than a one-line "hi". Capped so a wall of text doesn't dominate scoring.
  const wordCount = message.trim().split(/\s+/).filter(Boolean).length;
  score += Math.min(20, Math.round(wordCount / 5));

  // Paid/campaign traffic that converts to a form fill is a validated channel —
  // worth flagging for the marketing side of lead-gen reporting, small bonus here.
  if (utm_campaign) score += 8;
  if (utm_source && utm_source !== "direct") score += 4;

  return Math.max(0, Math.min(100, score));
}

function checkSafetyFlag(message = "") {
  const text = message.toLowerCase();
  return SAFETY_KEYWORDS.some((kw) => text.includes(kw));
}

module.exports = { scoreLead, checkSafetyFlag, REASON_WEIGHTS, SAFETY_KEYWORDS };
