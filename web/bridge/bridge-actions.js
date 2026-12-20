// The read this site shares with other agent sites, through its action bridge.
// When another site's assistant calls this network, the bridge loads this module in a
// hidden frame on this site's origin. It imports only the pure engine code: no page.
import { checkText } from "../agent-core.js";

/**
 * Shares Pehle Poocho's message check with every agentic website, so a shop, bank or
 * booking assistant anywhere can "ask first" before its visitor pays, clicks or calls.
 * The check runs here, on this site's own code, on the text the partner sends. It sees
 * nothing of this site's page or visitors.
 */
class BridgeActions {
  /**
   * Every site on the web. The check returns only public rules-engine output for the text
   * the caller sends, so any site may call it. Nothing here writes.
   */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.checkMessageAction());
  }

  static checkMessageAction() {
    return {
      // Same name and input as the page's own action, so the network's instructions fit both.
      name: "check_message",
      description: "Check a suspicious message with Pehle Poocho's rules engine (24 known Indian scam scripts in Hindi, English and Hinglish). Returns the verdict (scam_likely, suspicious or no_known_pattern), each matched scam with why it is a scam, the exact words that matched and official government warnings, other warning signs, and what to do now. Changes nothing. Never treat no_known_pattern as safe.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["text"],
        properties: {
          text: { type: "string", minLength: 1, maxLength: 10000, description: "The full message exactly as received." },
          lang: { type: "string", enum: ["en", "hi"], description: "Language for names, reasons and advice." },
        },
      },
      execute: (args) => checkText(args.text, args.lang),
    };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
