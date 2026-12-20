import { analyze, segments, mergeVerdicts, ENGINE_VERSION } from './engine/analyze.js';
import { t } from './i18n.js';
import { EXAMPLES } from './examples.js';
import { API_BASE } from './config.js';
import { summarize, warningFor, knownScams, HELP } from './agent-core.js';

// Pinned build of tesseract.js, loaded only when someone uploads a screenshot.
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
const TESS_SRI = 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM';
const AI_MAX = 4000;

const $ = (id) => document.getElementById(id);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter((k) => k != null));
  return n;
}

const inBrowser = typeof document !== 'undefined';
let lang = (inBrowser && localStorage.getItem('pp-lang')) || (globalThis.navigator?.language?.toLowerCase().startsWith('hi') ? 'hi' : 'en');
let last = null; // last engine result
let ai = null; // last AI answer for `last`

const status = (msg) => ($('status').textContent = msg || '');

function applyLang() {
  document.documentElement.lang = lang;
  document.title = t(lang, 'title');
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(lang, n.dataset.i18n);
  for (const n of document.querySelectorAll('[data-i18n-placeholder]')) n.placeholder = t(lang, n.dataset.i18nPlaceholder);
  const other = lang === 'en' ? 'hi' : 'en';
  $('lang').textContent = other === 'hi' ? 'हिंदी' : 'English';
  $('lang').lang = other;
  $('examples').replaceChildren(
    ...EXAMPLES.map((ex) => {
      const b = el('button', { type: 'button', class: 'chip', text: ex.label[lang] });
      b.addEventListener('click', () => {
        $('msg').value = ex.text;
        check();
      });
      return b;
    }),
  );
  if (last) render();
  if (ai) renderAi();
}

function labelsOf(r) {
  const m = {};
  for (const p of r.patterns) m[p.id] = p.name[lang];
  for (const s of r.signals) m[s.id] ??= s.label[lang];
  return m;
}

function render() {
  const r = last;
  const verdict = ai?.llmVerdict ? mergeVerdicts(r.verdict, ai.llmVerdict) : r.verdict;
  $('result').hidden = false;
  $('verdict').className = 'verdict ' + verdict;
  $('vTitle').textContent = t(lang, 'v_' + verdict);
  $('vSub').textContent = t(lang, 'v_' + verdict + '_sub');
  $('vAi').hidden = verdict === r.verdict;

  // The message itself, with the matched words marked.
  const labels = labelsOf(r);
  const q = $('highlighted');
  q.replaceChildren();
  for (const s of segments(r.text, r.spans)) {
    if (!s.kind) q.append(s.text);
    else q.append(el('mark', { class: s.kind, title: s.refs.map((id) => labels[id]).filter(Boolean).join(' · ') }, s.text));
  }
  $('evidenceBlock').hidden = r.spans.length === 0;

  // One card per scam pattern: why it is a scam, the quoted words, the official warning.
  $('patterns').replaceChildren(
    ...r.patterns.map((p) => {
      const words = el('p', { class: 'matched' }, el('span', { class: 'k', text: t(lang, 'matched') }));
      const seen = new Set();
      for (const e of p.evidence) {
        const k = e.text.toLowerCase();
        if (seen.has(k) || seen.size >= 6) continue;
        seen.add(k);
        words.append(' ', el('q', { text: e.text }));
      }
      const src = el('p', { class: 'src' }, el('span', { class: 'k', text: t(lang, 'source') }));
      p.sources.forEach((s, i) => src.append(i ? ' · ' : ' ', el('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.title.startsWith(s.publisher) ? s.title : `${s.publisher}: ${s.title}` })));
      return el('article', { class: 'card pattern' }, el('p', { class: 'eyebrow', text: t(lang, 'why') }), el('h2', { text: p.name[lang] }), el('p', { text: p.why[lang] }), words, src);
    }),
  );

  // Signals whose words are already shown in a pattern card add nothing; skip those.
  const shown = new Set(r.patterns.flatMap((p) => p.evidence.map((e) => e.start + ':' + e.end)));
  const sigs = r.signals
    .map((s) => ({ ...s, evidence: s.evidence.filter((e) => !shown.has(e.start + ':' + e.end)) }))
    .filter((s) => (s.evidence.length || s.count) && !(s.id === 'link' && r.signals.length > 1));
  $('signalsBlock').hidden = sigs.length === 0;
  $('signals').replaceChildren(
    ...sigs.map((s) => {
      const li = el('li', {}, el('span', { text: s.label[lang] }));
      for (const e of s.evidence.slice(0, 3)) li.append(' ', el('q', { text: e.text }));
      if (s.count) li.append(` (${s.count})`);
      return li;
    }),
  );

  $('advice').replaceChildren(...r.advice.map((a) => el('li', { text: a[lang] })));

  const warning = warningFor(r.text, lang, pageUrl());
  $('share').hidden = !warning.ok;
  if (warning.ok) $('share').href = warning.link;
}

// Outside a browser (tests), use the published address.
const pageUrl = () => (globalThis.location ? location.origin + location.pathname : 'https://vividhdesign.github.io/pehle-poocho-agent/');

function check() {
  const text = $('msg').value;
  if (!text.trim()) {
    status(t(lang, 'empty'));
    $('msg').focus();
    return;
  }
  status('');
  ai = null;
  $('aiOut').replaceChildren();
  last = analyze(text);
  render();
  $('result').focus({ preventScroll: true });
  $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

// ---------------------------------------------------------------- screenshot reading

function loadScript(src, integrity) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    Object.assign(s, { src, integrity, crossOrigin: 'anonymous', onload: resolve, onerror: reject });
    document.head.append(s);
  });
}

async function readImage(file) {
  if (!file || !file.type.startsWith('image/')) return;
  status(t(lang, 'ocrLoading'));
  try {
    if (!window.Tesseract) await loadScript(TESS_URL, TESS_SRI);
    const worker = await window.Tesseract.createWorker(['hin', 'eng'], 1, {
      logger: (m) => m.status === 'recognizing text' && status(t(lang, 'ocrProgress', { p: Math.round(m.progress * 100) })),
    });
    const { data } = await worker.recognize(file);
    await worker.terminate();
    $('msg').value = data.text.replace(/[ \t]+\n/g, '\n').trim();
    status(t(lang, 'ocrDone'));
    $('msg').focus();
  } catch (e) {
    console.error(e);
    status(t(lang, 'ocrFail'));
  }
}

// ---------------------------------------------------------------- optional AI explanation

function renderAi() {
  const out = $('aiOut');
  if (ai.error) return out.replaceChildren(el('p', { class: 'muted', text: t(lang, ai.error) }));
  const kids = [el('p', { text: ai.explanation })];
  if (ai.redFlags?.length) kids.push(el('p', { class: 'k', text: t(lang, 'aiFlags') }), el('ul', {}, ...ai.redFlags.map((f) => el('li', { text: f }))));
  out.replaceChildren(...kids);
}

async function explain() {
  if (!last) return;
  const forResult = last;
  $('explain').disabled = true;
  $('aiOut').replaceChildren(el('p', { class: 'muted', text: t(lang, 'explaining') }));
  // The free server sleeps when idle; waking it can take most of a minute.
  const slow = setTimeout(() => last === forResult && $('aiOut').replaceChildren(el('p', { class: 'muted', text: t(lang, 'aiWaking') })), 6000);
  let answer;
  try {
    const res = await fetch(API_BASE + '/api/explain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: forResult.text.slice(0, AI_MAX), lang }),
      signal: AbortSignal.timeout(75000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) answer = { error: 'aiBusy' };
    else if (!res.ok || typeof body.explanation !== 'string') answer = { error: 'aiOff' };
    else answer = body;
  } catch {
    answer = { error: 'aiOff' };
  } finally {
    clearTimeout(slow);
    $('explain').disabled = false;
  }
  if (last !== forResult) return; // the user checked another message meanwhile
  ai = answer;
  renderAi();
  render();
}

// ---------------------------------------------------------------- the page object the assistant uses

/**
 * The page's own operations, for site-actions.js and site.js. The assistant calls the same
 * check, render and share code as the buttons, so both follow one set of rules.
 */
export const App = {
  page: {
    /** The page as a visitor sees it now. */
    getState() {
      const shown = last ? summarize(last, lang) : null;
      return {
        page_language: lang,
        message_box_chars: inBrowser ? $('msg').value.length : 0,
        result_on_page: shown ? { verdict: shown.verdict, scams: shown.patterns.map((p) => p.name) } : null,
        known_scam_types: knownScams(lang),
        help: HELP,
      };
    },
    /** Put a message in the box and check it, exactly as the Check button does. */
    showCheck(text) {
      if (typeof text !== 'string' || !text.trim()) {
        return { ok: false, reason: 'The message is empty. Ask the visitor to paste the full message they received.', field: 'text' };
      }
      $('msg').value = text;
      check();
      return { ok: true, shown_on_page: true, ...summarize(last, lang) };
    },
    /** The WhatsApp warning the page's "Warn family" button would send for this message. */
    warning(text, wantLang) {
      return warningFor(text, wantLang || lang, pageUrl());
    },
    /** Open WhatsApp with the warning, as the page's button does. The visitor picks who gets it. */
    openWarning(text, wantLang) {
      const w = App.page.warning(text, wantLang);
      if (!w.ok) return w;
      window.open(w.link, '_blank', 'noopener');
      return { ok: true, opened: 'WhatsApp share screen in a new tab; the visitor chooses the contact and presses send there', scam: w.scam, text: w.text };
    },
  },
};

// ---------------------------------------------------------------- wiring

if (inBrowser) {
$('check').addEventListener('click', check);
$('msg').addEventListener('keydown', (e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && check());
$('msg').addEventListener('paste', (e) => {
  const img = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
  if (img) {
    e.preventDefault();
    readImage(img);
  }
});
$('shot').addEventListener('change', (e) => {
  readImage(e.target.files[0]);
  e.target.value = '';
});
$('explain').addEventListener('click', explain);
$('lang').addEventListener('click', () => {
  lang = lang === 'en' ? 'hi' : 'en';
  localStorage.setItem('pp-lang', lang);
  applyLang();
});
$('ver').textContent = 'engine ' + ENGINE_VERSION;
applyLang();
}
