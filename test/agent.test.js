// Tests for the agentic layer: site actions, the shared bridge read, the confirm dialog
// and the network file. The site is staged as it is deployed (web/ plus engine/).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('..', import.meta.url).pathname;
const SITE = mkdtempSync(join(tmpdir(), 'pp-agent-'));
cpSync(join(ROOT, 'web'), SITE, { recursive: true });
cpSync(join(ROOT, 'engine'), join(SITE, 'engine'), { recursive: true });
const load = (p) => import(pathToFileURL(join(SITE, p)).href);
const json = (p) => JSON.parse(readFileSync(join(SITE, p), 'utf8'));

const ARREST = 'मैं सीबीआई से बोल रहा हूँ। आपके आधार कार्ड से मनी लॉन्ड्रिंग हुई है। आप डिजिटल अरेस्ट में हैं, वीडियो कॉल पर रहिए और किसी को मत बताइए।';
const HARMLESS = 'Mummy, I will reach home by 7. Please keep dinner ready.';

let actions;
const manifest = json('agent-manifest.json');
before(async () => {
  actions = {};
  (await load('site-actions.js')).registerActions({ register: (d) => (actions[d.name] = d) });
});

test('the page offers exactly the actions the manifest lists', () => {
  assert.deepEqual(Object.keys(actions).sort(), [...manifest.actions.agentTools].sort());
  assert.equal(actions.check_message.effect, 'read');
  assert.equal(actions.get_site_info.effect, 'read');
  assert.equal(actions.show_check_on_page.effect, 'write');
  assert.equal(actions.warn_family_on_whatsapp.effect, 'irreversible');
  for (const a of Object.values(actions)) {
    assert.equal(a.inputSchema.additionalProperties, false, a.name);
    assert.ok(!JSON.stringify(a.inputSchema).includes('"pattern"'), a.name);
  }
});

test('check_message finds a digital-arrest scam with words and official sources', async () => {
  const r = await actions.check_message.execute({ text: ARREST, lang: 'en' });
  assert.equal(r.ok, true);
  assert.equal(r.verdict, 'scam_likely');
  assert.match(r.patterns[0].name, /digital arrest/i);
  assert.ok(r.patterns[0].matched_words.length > 0);
  assert.ok(r.patterns[0].official_warnings.every((s) => s.url.startsWith('https://')));
  assert.match(r.help.helpline, /^1930/);
});

test('check_message answers in Hindi when asked, and never calls a message safe', async () => {
  const hi = await actions.check_message.execute({ text: ARREST, lang: 'hi' });
  assert.match(hi.patterns[0].name, /डिजिटल अरेस्ट/);
  const plain = await actions.check_message.execute({ text: HARMLESS });
  assert.equal(plain.verdict, 'no_known_pattern');
  assert.match(plain.verdict_meaning, /NOT a sign that the message is safe/);
});

test('an empty message is refused with a reason, not thrown', async () => {
  const r = await actions.check_message.execute({ text: '   ' });
  assert.deepEqual([r.ok, r.field], [false, 'text']);
});

test('the WhatsApp warning matches the page and is refused when no scam matched', async () => {
  const { warningFor } = await load('agent-core.js');
  const w = warningFor(ARREST, 'en', 'https://example.test/');
  assert.equal(w.ok, true);
  assert.ok(w.link.startsWith('https://wa.me/?text='));
  assert.match(w.text, /1930/);
  assert.equal(warningFor(HARMLESS, 'en', 'https://example.test/').ok, false);
});

test('the confirm dialog has its words, shows the warning, and refuses a harmless message', async () => {
  const { AssistantMount } = await load('site.js');
  const words = AssistantMount.DIALOGS.warn_family_on_whatsapp;
  assert.ok(words.title && words.sentence && words.confirm && words.decline);
  assert.ok(!JSON.stringify(AssistantMount.DIALOGS).includes('TODO'));
  const details = AssistantMount.reviewDetails('warn_family_on_whatsapp', { text: ARREST, lang: 'en' });
  assert.match(details['Warning text'], /Scam warning/);
  assert.ok(AssistantMount.reviewDetails('warn_family_on_whatsapp', { text: HARMLESS }).refusal);
});

test('the bridge shares only the read-only check, with every site', async () => {
  const shared = {};
  (await load('bridge/bridge-actions.js')).registerActions({ register: (d) => (shared[d.name] = d) });
  assert.deepEqual(Object.keys(shared), ['check_message']);
  const a = shared.check_message;
  assert.deepEqual([a.effect, a.availability, a.callerOrigins], ['read', 'bridge', ['*']]);
  assert.equal((await a.execute({ text: ARREST })).verdict, 'scam_likely');
});

test('the network fits the spec limits and names only the site actions', () => {
  const net = json('pehle_poocho_assistant.network.json');
  const front = net.tools.find((t) => t.name === manifest.networks[0].front_man);
  assert.ok(front, 'front agent exists');
  assert.deepEqual([...front.tools].sort(), manifest.actions.agentTools.map((a) => 'website_' + a).sort());
  for (const tool of front.tools) {
    assert.deepEqual(net.tools.find((t) => t.name === tool), { name: tool, toolbox: tool }, `toolbox entry for ${tool}`);
  }
  let text = front.instructions;
  for (const [k, v] of Object.entries(net.commondefs.replacement_strings)) text = text.replaceAll(`{${k}}`, v);
  assert.ok(text.length < 5000, `instructions are ${text.length} chars`);
  assert.equal(/\{[a-z_]+\}/.test(text), false, 'no placeholder left');
  assert.ok(!JSON.stringify(net).includes('TODO'));
  assert.deepEqual(net.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.ok(net.metadata.sample_queries.length >= 4 && net.metadata.sample_queries.length <= 6);
});

test('a Hinglish visitor gets English results and an instruction to reply in Latin letters', async () => {
  const core = await load('agent-core.js');
  const q = 'Mujhe CBI officer ka call aaya, bol raha hai mere Aadhaar se money laundering hua hai aur video call pe rehna hai. Kya karun?';
  assert.equal(core.visitorLanguage(q), 'hinglish');
  assert.equal(core.visitorLanguage(ARREST), 'hi');
  assert.equal(core.visitorLanguage('Is this message a scam or not?'), 'en');
  assert.equal(core.visitorLanguage('ok'), null);

  const { AssistantMount } = await load('site.js');
  const seen = [];
  const engine = { runTurn: async (text, options) => seen.push([text, options]) };
  AssistantMount.listenForLanguage(engine);
  await engine.runTurn(q);
  await engine.runTurn('Confirm', { interaction: { action: 'confirm' } });
  await engine.runTurn('ok');
  assert.equal(seen.length, 3);
  assert.equal(core.Visitor.lang, 'hinglish');
  assert.match(seen[0][0], /^Mujhe CBI.*Kya karun\?\n\n\[Note from the page.*Hinglish in Latin letters/s);
  assert.equal(seen[1][0], 'Confirm', 'button presses pass through unchanged');

  const r = await actions.check_message.execute({ text: q, lang: 'hi' });
  assert.match(r.reply_in, /Hinglish in Latin letters/);
  assert.equal(r.verdict, 'scam_likely');
  assert.ok(!/[\u0900-\u097F]/.test(JSON.stringify(r.patterns) + r.what_to_do_now.join(' ')), 'no Devanagari to copy');

  core.Visitor.note(ARREST);
  const h = await actions.check_message.execute({ text: q, lang: 'en' });
  assert.match(h.reply_in, /Devanagari/);
  assert.match(h.patterns[0].name, /[\u0900-\u097F]/);
  core.Visitor.lang = null;
});
