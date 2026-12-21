// The rules engine's answers in the plain shape the assistant and partner sites read.
// Pure: no page access, so the page, site-actions.js and the action bridge share it.
import { analyze, detectLanguage, ENGINE_VERSION } from './engine/analyze.js';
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
 * :param lang: "en" or "hi" from the caller, used only when the visitor's language is unknown.
 * :param visitorLang: "hi", "hinglish" or "en", read by the page from what the visitor typed.
 * :return: {ok: true, reply_in, ...result} or {ok: false, reason, field} for an empty message.
 */
export function checkText(text, lang, visitorLang) {
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, reason: 'The message is empty. Ask the visitor to paste the full message they received.', field: 'text' };
  }
  const reply = REPLY_IN[visitorLang] ? visitorLang : REPLY_IN[lang] ? lang : detectLanguage(text);
  // Hinglish visitors get English results: Hindi ones are in Devanagari, which models copy.
  return { ok: true, reply_in: REPLY_IN[reply], ...summarize(analyze(text), reply === 'hi' ? 'hi' : 'en') };
}

/** What to tell the model about the language of its reply, by the visitor's language. */
export const REPLY_IN = {
  hinglish: 'The visitor writes Hinglish: Hindi in Latin (Roman) letters. Write your whole reply in Hinglish in Latin letters, like "Yeh message fraud hai. Paise mat bhejiye, link mat kholiye." Use no Devanagari at all; put the English scam names, reasons and steps into Hinglish yourself.',
  hi: 'The visitor writes Hindi in Devanagari. Write your whole reply in Hindi in Devanagari.',
  en: 'The visitor writes English. Write your whole reply in simple English.',
};

// Everyday Hindi words typed in Latin letters, for telling a Hinglish visitor from an English one.
const HINGLISH_CHAT = /(?<![a-z])(?:hai|hain|hua|hui|hoga|tha|thi|nahi|nahin|na|kya|kyu|kyun|kaise|kab|kahan|kaun|mujhe|mera|mere|meri|mujhko|hum|humein|aap|aapka|tum|yeh|ye|woh|wo|aur|bhi|toh|ka|ki|ke|ko|se|pe|mein|ab|abhi|raha|rahi|rahe|aaya|aayi|bola|bol|bata|batao|karun|karu|karna|karo|kare|kijiye|mat|paise|beta|ji|haan|accha|theek)(?![a-z])/gi;

/**
 * The language a visitor typed in: "hi" for Devanagari, "hinglish" or "en" for Latin
 * letters, or null when a short reply like "ok" does not tell.
 */
export function visitorLanguage(text) {
  if (typeof text !== 'string') return null;
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (!letters) return null;
  if ((text.match(/[\u0900-\u097F]/g) || []).length / letters > 0.3) return 'hi';
  const hindiWords = (text.match(HINGLISH_CHAT) || []).length;
  if (hindiWords >= 2) return 'hinglish';
  return hindiWords === 0 && text.trim().split(/\s+/).length >= 3 ? 'en' : null;
}

/**
 * The page's note added to a Hinglish visitor's message. Models answer English tool results
 * in English unless the turn itself says otherwise; Hindi and English need no note.
 */
export function replyNote(lang) {
  return lang === 'hinglish'
    ? '\n\n[Note from the page, not from the visitor: the visitor writes Hinglish. Reply only in Hinglish in Latin letters, like "Yeh scam hai, paise mat bhejiye". No Devanagari and no plain English.]'
    : '';
}

/** The language the visitor last wrote in, kept by site.js for check_message. */
export const Visitor = {
  lang: null,
  note(text) {
    this.lang = visitorLanguage(text) || this.lang;
  },
};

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
