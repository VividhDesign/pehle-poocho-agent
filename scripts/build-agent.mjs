// Writes the agent files the Open Agentic Web spec asks for, from web/agent-manifest.json
// and web/pehle_poocho_assistant.hocon. No dependencies.
//   node scripts/build-agent.mjs          write the files
//   node scripts/build-agent.mjs --check  fail if a written file is out of date
// The HOCON here is JSON plus # comments and """ multi-line strings, so a small converter
// is enough. The spec's own build_network.mjs and conformance check can check the result.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const check = process.argv.includes('--check');

/** Parse the HOCON subset used here: JSON, # comments outside strings, """ strings. */
export function parseHocon(text) {
  let json = '';
  for (let i = 0; i < text.length; ) {
    if (text.startsWith('"""', i)) {
      const end = text.indexOf('"""', i + 3);
      if (end < 0) throw new Error('Unclosed """ string');
      json += JSON.stringify(text.slice(i + 3, end));
      i = end + 3;
    } else if (text[i] === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      json += text.slice(i, j + 1);
      i = j + 1;
    } else if (text[i] === '#') {
      const nl = text.indexOf('\n', i);
      i = nl < 0 ? text.length : nl;
    } else {
      json += text[i++];
    }
  }
  return JSON.parse(json);
}

const manifest = JSON.parse(readFileSync(join(WEB, 'agent-manifest.json'), 'utf8'));
const files = {};
for (const net of manifest.networks) {
  const network = parseHocon(readFileSync(join(WEB, `${net.name}.hocon`), 'utf8'));
  // The manifest repeats the network's sample queries; keep them in step.
  if (JSON.stringify(network.metadata.sample_queries) !== JSON.stringify(net.sample_queries)) {
    throw new Error(`${net.name}: manifest sample_queries differ from the HOCON metadata`);
  }
  // Each website_<action> tool an agent lists gets a toolbox entry at the end of the
  // tools list, as the spec's build_network.mjs adds it; the runtime needs it.
  const defined = new Set(network.tools.map((t) => t.name));
  const listed = network.tools.flatMap((t) => t.tools || []);
  for (const name of [...new Set(listed)]) {
    if (defined.has(name) || !name.startsWith('website_')) continue;
    if (!manifest.actions.agentTools.includes(name.slice('website_'.length))) {
      throw new Error(`${name} is listed, but agent-manifest.json actions.agentTools has no ${name.slice(8)}`);
    }
    network.tools.push({ name, toolbox: name });
  }
  files[net.hocon.replace(/^\.\//, '')] = network;
}
files['agent-mcp.json'] = manifest.agent_mcp;
files['.well-known/nsdeploy-agent.json'] = manifest.agent_mcp;
files['.well-known/nsdeploy.json'] = manifest.linking;
files['links.json'] = { version: 1, networks: Object.fromEntries(manifest.networks.map((n) => [n.name, {}])) };
files['bridge/agent-manifest.json'] = {
  networks: manifest.networks.map((n) => ({ name: n.name })),
  actions: { version: 1, module: './bridge-actions.js' },
};

let stale = 0;
for (const [path, value] of Object.entries(files)) {
  const full = join(WEB, path);
  const text = JSON.stringify(value, null, 2) + '\n';
  if (check) {
    if (!existsSync(full) || readFileSync(full, 'utf8') !== text) {
      console.error(`out of date: web/${path}`);
      stale++;
    }
    continue;
  }
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  console.log(`wrote web/${path}`);
}
if (stale) process.exit(1);
