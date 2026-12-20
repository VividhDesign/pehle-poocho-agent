// The rules engine's answers in the plain shape the assistant and partner sites read.
// Pure: no page access, so the page, site-actions.js and the action bridge share it.
import { analyze, ENGINE_VERSION } from './engine/analyze.js';
import { PATTERNS } from './engine/patterns.js';
import { t } from './i18n.js';

const MEANING = {
  scam_likely: 'Matches a known Indian scam script. Do not pay, click, call back or share any OTP/PIN.',
  suspicious: 'Warning signs found, but no full scam script. Do not act until someone you trust has checked it.',
  no_known_pattern: 'No known scam pattern found. This is NOT a sign that the message is safe: new tricks appear every week.',
};

export const HELP = {
  helpline: '1930 (National Cyber Crime Helpline, for money already lost: call within the first hours)',
  report_online: 'https://cybercrime.gov.in/',
  report_number: 'https://sancharsaathi.gov.in/sfc/ (Chakshu, to report the number that sent it)',
  fact_check: 'https://factcheck.pib.gov.in/ (PIB Fact Check, for messages that claim to be from the government)',
};

export const firstSentence = (s) => s.split(/(?<=[.।!?])\s+/)[0];
export const pickLang = (lang) => (lang === 'hi' ? 'hi' : 'en');

/**
 * Check a message with the rules engine and describe the result.
 *
 * :param text: The message to check.
 * :param lang: "en" or "hi", for the pattern names, reasons and advice.
 * :return: {ok: true, ...result} or {ok: false, reason, field} for an empty message.
 */
export function checkText(text, lang) {
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, reason: 'The message is empty. Ask the visitor to paste the full message they received.', field: 'text' };
  }
  return { ok: true, ...summarize(analyze(text), lang) };
}

/**
 * Describe one engine result: verdict, the scam patterns with their matched words and
 * official sources, other warning signs, and what to do now.
 */
export function summarize(r, lang) {
  const l = pickLang(lang);
  return {
    verdict: r.verdict,
    verdict_meaning: MEANING[r.verdict],
    message_language: r.language,
    patterns: r.patterns.map((p) => ({
      name: p.name[l],
      why_it_is_a_scam: p.why[l],
      matched_words: [...new Set(p.evidence.map((e) => e.text))].slice(0, 6),
      official_warnings: p.sources.map((s) => ({ publisher: s.publisher, title: s.title, url: s.url })),
    })),
    other_warning_signs: r.signals.map((s) => ({ sign: s.label[l], words: s.evidence.slice(0, 3).map((e) => e.text), ...(s.count ? { count: s.count } : {}) })),
    what_to_do_now: r.advice.map((a) => a[l]),
    help: HELP,
    engine_version: ENGINE_VERSION,
  };
}

/**
 * The WhatsApp warning for a message, the same text the page's "Warn family" button sends.
 *
 * :return: {ok: true, scam, text, link} or {ok: false, reason, field} when no scam pattern matched.
 */
export function warningFor(text, lang, pageUrl) {
  const l = pickLang(lang);
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, reason: 'The message is empty, so there is nothing to warn about.', field: 'text' };
  }
  const top = analyze(text).patterns[0];
  if (!top) {
    return { ok: false, reason: 'No known scam pattern matched this message, so there is no ready warning to share. The visitor can still tell family in their own words.', field: 'text' };
  }
  const name = top.name[l].replace(/^"|"$/g, '');
  const body = t(l, 'shareText', { name, why: firstSentence(top.why[l]), url: pageUrl });
  return { ok: true, scam: name, text: body, link: 'https://wa.me/?text=' + encodeURIComponent(body) };
}

/** The scam types the engine knows, by name, in one language. */
export function knownScams(lang) {
  const l = pickLang(lang);
  return PATTERNS.map((p) => p.name[l]);
}
