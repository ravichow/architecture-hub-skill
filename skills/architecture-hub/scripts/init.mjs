#!/usr/bin/env node
// Usage: node init.mjs --org <github-org> --match <term[,term]> [--title "My Team"] [--dir ./architecture-hub] [--topics t1,t2]
// Creates <dir>/architecture-hub.config.json from the template and checks that `gh` can see the org.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const get = (flag) => { const i = process.argv.indexOf(flag); return i > -1 ? process.argv[i + 1] : ''; };
const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);

const org = get('--org');
const terms = list(get('--match'));
const topics = list(get('--topics'));
if (!org || (!terms.length && !topics.length)) {
  console.error('Usage: node init.mjs --org <github-org> --match <name-term[,term]> [--topics t1,t2] [--title "My Team"] [--dir ./architecture-hub]');
  process.exit(1);
}

const dir = resolve(get('--dir') || './architecture-hub');
const file = join(dir, 'architecture-hub.config.json');
if (existsSync(file)) { console.error(`Already exists: ${file}`); process.exit(1); }

const cfg = JSON.parse(readFileSync(join(here, '..', 'config.template.json'), 'utf8'));
Object.assign(cfg, { title: get('--title') || `${org} architecture`, org, match: { nameContains: terms, topics } });
mkdirSync(dir, { recursive: true });
writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
console.log(`Created ${file}`);

const gh = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8' });
if (gh.error || gh.status !== 0) console.log('Warning: `gh` is missing or not logged in. Run `gh auth login` first.');
console.log(`\nNext: node ${join(here, 'run.mjs')} --config ${file}\nThen ask Copilot: "Regenerate architecture hub" so it writes the descriptions, relations and sequences.`);
