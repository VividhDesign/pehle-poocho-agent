// Registers Pehle Poocho's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Every action wraps code the page already uses (app.js, agent-core.js), so the assistant
// and the buttons follow one set of rules. Refusals return {ok: false, reason, field}.
import { App } from './app.js';
import { checkText, Visitor } from './agent-core.js';

const TEXT = {
  type: 'string',
  minLength: 1,
  maxLength: 10000,
  description: 'The full message exactly as the visitor received it (SMS, WhatsApp, email or call script). Do not shorten or translate it.',
};
const LANG = {
  type: 'string',
  enum: ['en', 'hi'],
  description: 'Language for the WhatsApp warning or, when the page cannot tell the visitor\'s language, for the results: "hi" for Hindi, else "en".',
};

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.checkMessageAction());
    actions.register(SiteActions.siteInfoAction());
    actions.register(SiteActions.showCheckAction());
    actions.register(SiteActions.warnFamilyAction());
  }

  static checkMessageAction() {
    return {
      name: 'check_message',
      description: 'Check a suspicious message with Pehle Poocho\'s rules engine (24 known Indian scam scripts in Hindi, English and Hinglish). Returns reply_in, the language to answer in, then the verdict (scam_likely, suspicious or no_known_pattern), each matched scam with why it is a scam, the exact words that matched and official government warnings, other warning signs, and what to do now. Changes nothing on the page. Call it for every message the visitor wants checked; never judge a message without it.',
      effect: 'read',
      inputSchema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: TEXT, lang: LANG } },
      execute: (args) => checkText(args.text, args.lang, Visitor.lang),
    };
  }

  static siteInfoAction() {
    return {
      name: 'get_site_info',
      description: 'Read what this site offers: the scam types the engine knows, the helplines and reporting links, and the page now (its language and the result it shows, if any). Call it when the visitor asks what the site can check, where to report, or about the result on the page.',
      effect: 'read',
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      execute: () => App.page.getState(),
    };
  }

  static showCheckAction() {
    return {
      name: 'show_check_on_page',
      description: 'Put the message in the page\'s message box and run the page\'s own check, so the visitor sees the verdict with the matched words highlighted, the official warnings and the call-1930 and report buttons. Returns the same result as website_check_message. Call it when the visitor wants to see the check on the page, or after website_check_message finds a scam so they can act on it.',
      effect: 'write',
      inputSchema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: TEXT } },
      execute: (args) => App.page.showCheck(args.text),
    };
  }

  static warnFamilyAction() {
    return {
      name: 'warn_family_on_whatsapp',
      description: 'Open WhatsApp with a ready warning about this scam, the same text as the page\'s "Warn family on WhatsApp" button. The visitor then picks the contact and sends it themselves. Works only for a message that matches a known scam. Call it only when the visitor asks to warn family or friends.',
      effect: 'irreversible',
      inputSchema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: TEXT, lang: LANG } },
      execute: (args) => App.page.openWarning(args.text, args.lang),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
