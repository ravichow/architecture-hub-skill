#!/usr/bin/env node
// Usage: node run.mjs [--config file] [--full] [--check] [--render-only] [--repos a,b]
import { loadConfig, parseArgs } from './lib/config.mjs';
import { configureAuth } from './lib/gh.mjs';
import { sync, check } from './sync.mjs';
import { render } from './render.mjs';

const args = parseArgs(process.argv.slice(2));
const cfg = loadConfig(args.config);

try {
  if (args.flags.has('render-only')) {
    console.log(JSON.stringify(render(cfg)));
  } else {
    configureAuth(cfg.ghUser);
    if (args.flags.has('check')) {
      const stale = await check(cfg);
      console.log(stale.length ? stale.map((s) => `${s.repo}: ${s.reason} (${s.since.slice(0, 10)})`).join('\n') : 'Everything is up to date.');
    } else {
      const result = await sync(cfg, { full: args.flags.has('full'), only: args.repos });
      const out = render(cfg);
      console.log(`\nWrote ${out.output}`);
      console.log(`${out.pending} service description(s) pending AI refresh: see ${cfg.dataDir}/pending-descriptions.json`);
      if (result.failed.length) console.log(`Failed:\n  ${result.failed.join('\n  ')}`);
    }
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
