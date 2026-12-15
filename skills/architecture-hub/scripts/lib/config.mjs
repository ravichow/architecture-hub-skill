import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const DEFAULTS = {
  title: 'Architecture Hub',
  org: '',
  match: { nameContains: [], topics: [] },
  include: [],
  exclude: [],
  branch: '',
  ghUser: '',
  outputDir: './output',
  dataDir: './data',
  mermaidSrc: 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js',
  maxCodeFilesPerRepo: 150,
  maxFileBytes: 200000,
  concurrency: 6,
};

export function loadConfig(configPath) {
  const abs = resolve(configPath);
  if (!existsSync(abs)) throw new Error(`Config not found: ${abs}`);
  const user = JSON.parse(readFileSync(abs, 'utf8'));
  const cfg = { ...DEFAULTS, ...user, match: { ...DEFAULTS.match, ...(user.match || {}) } };
  if (!cfg.org) throw new Error('Config needs "org" (GitHub organisation).');
  if (!cfg.match.nameContains.length && !cfg.match.topics.length && !cfg.include.length) {
    throw new Error('Config needs match.nameContains, match.topics or include.');
  }
  const base = dirname(abs);
  cfg.configPath = abs;
  cfg.outputDir = resolve(base, cfg.outputDir);
  cfg.dataDir = resolve(base, cfg.dataDir);
  return cfg;
}

export function parseArgs(argv) {
  const args = { config: 'architecture-hub.config.json', flags: new Set(), repos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--config') args.config = argv[++i];
    else if (a === '--repos') args.repos = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--')) args.flags.add(a.slice(2));
  }
  return args;
}
