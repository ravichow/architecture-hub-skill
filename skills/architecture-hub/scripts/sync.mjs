import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ghJson, ghPaginate, checkout, mapLimit } from './lib/gh.mjs';
import {
  classify, extractTerraform, extractTfvars, extractCatalog, extractOpenApi, extractProto,
  extractManifest, extractCode, extractReadmeSummary, dedupeEndpoints, findReferences, extractElasticEnv,
  extractServiceLinks, elasticEnvKeys, resolveKinds, extractGcsUris, detectClients, extractFirestoreCollections, firestoreCollectionRefs, extractRoles, parseWorkflow, extractPathLiterals,
} from './lib/extractors.mjs';

const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);
const writeJson = (p, v) => writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`);

export async function discoverRepos(cfg) {
  const byName = new Map();
  const keep = (r) => byName.set(r.name, r);

  async function search(q) {
    const pages = await ghPaginate(`search/repositories?q=${encodeURIComponent(q)}&per_page=100`);
    return pages.flatMap((p) => p.items || []);
  }
  for (const term of cfg.match.nameContains) {
    for (const r of await search(`org:${cfg.org} ${term} in:name archived:false`)) {
      if (r.name.toLowerCase().includes(term.toLowerCase())) keep(r);
    }
  }
  for (const topic of cfg.match.topics) for (const r of await search(`org:${cfg.org} topic:${topic} archived:false`)) keep(r);
  for (const name of cfg.include) {
    if (!byName.has(name)) keep(await ghJson([`repos/${cfg.org}/${name}`]));
  }

  const excluded = new Set(cfg.exclude);
  const repos = [...byName.values()]
    .filter((r) => !excluded.has(r.name))
    .filter((r) => !r.archived)
    .map((r) => ({
      name: r.name,
      fullName: r.full_name,
      url: r.html_url,
      description: r.description || null,
      topics: r.topics || [],
      archived: r.archived,
      language: r.language || null,
      branch: cfg.branch || r.default_branch,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return repos;
}

async function headOf(repo) {
  const b = await ghJson([`repos/${repo.fullName}/branches/${repo.branch}`]);
  return { sha: b.commit.sha, date: b.commit.commit.committer.date };
}

function pickFiles(tree, cfg) {
  const buckets = { terraform: [], tfvars: [], catalog: [], openapi: [], proto: [], readme: [], manifest: [], dockerfile: [], config: [], code: [] };
  for (const f of tree) {
    if (f.type !== 'blob' || f.size > cfg.maxFileBytes) continue;
    const kind = classify(f.path);
    if (kind) buckets[kind].push(f.path);
  }
  const priority = /(handler|controller|router|route|api|http|server|main|pubsub|subscri|consum|publish|listener)/i;
  buckets.code.sort((a, b) => Number(priority.test(b)) - Number(priority.test(a)) || a.length - b.length);
  // Topic names come from one environment (prod preferred); every tfvars is read for Elastic deployments.
  const envRank = (p) => (/prod/i.test(p) ? 0 : /stag/i.test(p) ? 1 : 2);
  buckets.tfvars.sort((a, b) => envRank(a) - envRank(b));
  const caps = { terraform: 60, tfvars: 4, catalog: 3, openapi: 5, proto: 40, readme: 1, manifest: 6, dockerfile: 2, config: 40, code: cfg.maxCodeFilesPerRepo };
  const truncated = buckets.code.length > caps.code;
  const selected = Object.entries(buckets).flatMap(([kind, paths]) => paths.slice(0, caps[kind]).map((p) => ({ kind, path: p })));
  return { selected, truncated, codeTotal: buckets.code.length };
}

async function extractRepo(repo, head, allNames, cfg) {
  const facts = {
    repo: repo.name, fullName: repo.fullName, url: repo.url, branch: repo.branch,
    githubDescription: repo.description, topics: repo.topics, language: repo.language, archived: repo.archived,
    sha: head.sha, commitDate: head.date, extractedAt: new Date().toISOString(),
    stack: [], catalog: null, readmeSummary: null, endpoints: [], grpc: [], protoMessages: 0,
    infra: { topics: [], subscriptions: [], stores: [], compute: [], elastic: [] },
    code: { publishes: [], consumes: [] }, references: [], links: [], uses: { elasticsearch: [], clients: [] }, hasDockerfile: false,
    scan: { files: 0, codeTotal: 0, truncated: false },
  };

  let src;
  try {
    src = await checkout(repo.fullName, head.sha);
  } catch (err) {
    facts.error = `Could not download repo: ${err.message.split('\n')[0]}`;
    return facts;
  }

  facts.workflows = src.files
    .filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f.path) && f.size < 200000)
    .map((f) => { try { return parseWorkflow(f.path.split('/').pop(), readFileSync(join(src.dir, f.path), 'utf8')); } catch { return null; } })
    .filter(Boolean).sort((a, b) => a.file.localeCompare(b.file));
  const { selected, truncated, codeTotal } = pickFiles(src.files, cfg);
  facts.scan = { files: selected.length, codeTotal, truncated };
  const others = allNames.filter((n) => n !== repo.name && n.length >= 5);
  const refs = new Set();
  const endpoints = [];
  const links = [];
  const kindParts = [];
  const elasticVia = new Set();
  const gcs = [];
  const clients = new Set();
  const fsCollections = new Set();
  const fsIdents = new Set();
  const fsConsts = {};
  const roles = new Set();
  const scanFs = (text) => {
    for (const r of extractRoles(text)) roles.add(r);
    for (const n of extractFirestoreCollections(text)) fsCollections.add(n);
    const r = firestoreCollectionRefs(text);
    r.idents.forEach((i) => fsIdents.add(i));
    Object.assign(fsConsts, r.consts);
  };

  const primaryTfvars = selected.find((f) => f.kind === 'tfvars')?.path;
  await mapLimit(selected, cfg.concurrency, async ({ kind, path }) => {
    let text;
    try { text = readFileSync(join(src.dir, path), 'utf8'); } catch { return; }
    if (kind !== 'code') for (const r of findReferences(text, others)) refs.add(r);
    else if (/(config|env|client|url|endpoint|application)/i.test(path)) for (const r of findReferences(text, others)) refs.add(r);
    if (kind !== 'readme') {
      for (const g of extractGcsUris(text)) gcs.push({ ...g, source: path });
      if (kind === 'manifest') for (const c of detectClients(text)) clients.add(c);
      if (kind === 'code') scanFs(text);
      for (const l of extractServiceLinks(text, others)) links.push({ ...l, source: path });
      if (kind !== 'code' || /(config|env|client|url|endpoint|application)/i.test(path)) for (const k of elasticEnvKeys(text)) elasticVia.add(k);
    }

    if (kind === 'terraform') {
      const t = extractTerraform(text);
      facts.infra.topics.push(...t.topics);
      facts.infra.subscriptions.push(...t.subscriptions);
      facts.infra.stores.push(...t.stores);
      facts.infra.compute.push(...t.compute);
    } else if (kind === 'tfvars') {
      if (path === primaryTfvars) {
        const t = extractTfvars(text);
        facts.infra.topics.push(...t.topics);
        facts.infra.subscriptions.push(...t.subscriptions);
      }
      const el = extractElasticEnv(text, path);
      if (el) facts.infra.elastic.push(el);
    } else if (kind === 'catalog') {
      facts.catalog ||= extractCatalog(text);
    } else if (kind === 'openapi') {
      for (const e of extractOpenApi(text)) endpoints.push({ ...e, source: path });
    } else if (kind === 'proto') {
      const p = extractProto(text);
      facts.grpc.push(...p.services.map((s) => ({ ...s, source: path })));
      facts.protoMessages += p.messages.length;
    } else if (kind === 'readme') {
      facts.readmeSummary = extractReadmeSummary(text);
    } else if (kind === 'manifest') {
      const m = extractManifest(path, text);
      if (m) facts.stack.push([m.stack, m.detail].filter(Boolean).join(' · '));
    } else if (kind === 'dockerfile') {
      facts.hasDockerfile = true;
    } else if (kind === 'code') {
      const c = extractCode(path, text);
      for (const e of c.endpoints) endpoints.push({ ...e, source: path });
      facts.code.publishes.push(...c.topicsPublished);
      facts.code.consumes.push(...c.topicsConsumed);
      kindParts.push(c.datastore);
      if (c.elasticClient) elasticVia.add('Elasticsearch client library');
    }
  });

  // Client libraries are looked for in every non-test source file, not only the capped sample.
  const readOk = (p) => { try { return readFileSync(join(src.dir, p), 'utf8'); } catch { return null; } };
  const sampled = new Set(selected.map((f) => f.path));
  const allCode = src.files.filter((f) => f.type === 'blob' && f.size <= cfg.maxFileBytes && classify(f.path) === 'code').slice(0, 3000);
  for (const f of allCode) {
    const text = readOk(f.path);
    if (!text) continue;
    for (const c of detectClients(text)) clients.add(c);
    scanFs(text);
    if (!sampled.has(f.path)) for (const g of extractGcsUris(text)) gcs.push({ ...g, source: f.path });
  }
  const uniq = (a) => [...new Set(a)].sort();
  const uniqBy = (a, key) => [...new Map(a.map((x) => [key(x), x])).values()];
  facts.endpoints = dedupeEndpoints(endpoints).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  facts.stack = uniq(facts.stack);
  facts.infra.topics = uniq(facts.infra.topics);
  facts.infra.subscriptions = uniqBy(facts.infra.subscriptions, (s) => `${s.name}>${s.topic}`);
  facts.infra.stores = uniqBy(facts.infra.stores, (s) => `${s.type}:${s.name}`);
  facts.infra.compute = uniqBy(facts.infra.compute, (s) => `${s.type}:${s.name}`);
  facts.infra.elastic = uniqBy(facts.infra.elastic, (e) => `${e.env}:${e.cluster}`).sort((a, b) => a.env.localeCompare(b.env));
  facts.code.publishes = uniq(facts.code.publishes);
  facts.code.consumes = uniq(facts.code.consumes);
  for (const kindName of resolveKinds(kindParts)) facts.infra.stores.push({ type: 'datastore kind', name: kindName });
  facts.infra.stores = uniqBy(facts.infra.stores, (s) => `${s.type}:${s.name}`);
  // For each env var that holds another service's URL, find the code that reads it and the request paths built next to it.
  const viaKeys = [...new Set(links.map((l) => l.via).filter((v) => v && v.length >= 6))];
  const clientFiles = {};
  const codeFiles = selected.filter((f) => f.kind === 'code');
  const codeText = {};
  const textOf = (p) => (codeText[p] ??= (() => { try { return readFileSync(join(src.dir, p), 'utf8'); } catch { return ''; } })());
  for (const key of viaKeys) {
    const re = new RegExp(`(?<![A-Za-z0-9_])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`);
    const hits = codeFiles.filter((f) => re.test(textOf(f.path))).map((f) => f.path).slice(0, 5);
    if (!hits.length) continue;
    const dirs = new Set(hits.map((p) => p.split('/').slice(0, -1).join('/')));
    const paths = new Map();
    for (const f of codeFiles) if (dirs.has(f.path.split('/').slice(0, -1).join('/')) && !/_test\.|\.test\.|\.spec\./.test(f.path)) for (const p of extractPathLiterals(textOf(f.path))) paths.set(p.path, paths.get(p.path) || p.method);
    clientFiles[key] = { files: hits, paths: [...paths].slice(0, 60).map(([path, method]) => ({ path, method })) };
  }
  for (const l of links) if (l.via && clientFiles[l.via]) { l.client = clientFiles[l.via].files; l.paths = clientFiles[l.via].paths; }
  src.cleanup();
  facts.links = uniqBy(links.filter((l) => l.repo !== repo.name), (l) => `${l.repo}|${l.via}|${l.path}`)
    .sort((a, b) => a.repo.localeCompare(b.repo) || String(a.via).localeCompare(String(b.via)));
  facts.uses.elasticsearch = uniq([...elasticVia]).sort();
  facts.uses.clients = uniq([...clients]);
  for (const i of fsIdents) if (/^[a-z0-9][\w.-]{1,79}$/i.test(fsConsts[i] || '') && !/[\s/:]/.test(fsConsts[i])) fsCollections.add(fsConsts[i]);
  facts.roles = [...roles].sort();
  if (clients.has('firestore')) for (const n of fsCollections) facts.infra.stores.push({ type: 'firestore_collection', name: n, detected: 'code' });
  // Bucket names differ per environment; prefer production files and fall back to whatever exists.
  const prodGcs = gcs.filter((g) => /prod/i.test(g.source));
  const pickedGcs = (prodGcs.length ? prodGcs : gcs);
  const byBucket = new Map();
  for (const g of pickedGcs) {
    const e = byBucket.get(g.bucket) || { prefixes: new Set(), sources: new Set() };
    if (g.prefix) e.prefixes.add(g.prefix);
    e.sources.add(g.source);
    byBucket.set(g.bucket, e);
  }
  for (const [bucket, e] of byBucket) {
    if (facts.infra.stores.some((s) => s.type === 'storage_bucket' && s.name === bucket)) continue;
    facts.infra.stores.push({ type: 'storage_bucket', name: bucket, ...(e.prefixes.size ? { note: [...e.prefixes].sort().slice(0, 3).join(', ') } : {}), detected: 'gs:// reference' });
  }
  facts.references = uniq([...refs, ...facts.links.map((l) => l.repo), ...(facts.catalog?.dependsOn || []).map((d) => d.split('/').pop()).filter((d) => allNames.includes(d))]);
  return facts;
}

export async function sync(cfg, { full = false, only = [], log = console.log } = {}) {
  const factsDir = join(cfg.dataDir, 'facts');
  mkdirSync(factsDir, { recursive: true });
  const statePath = join(cfg.dataDir, 'state.json');
  const state = readJson(statePath, {});

  const repos = await discoverRepos(cfg);
  log(`Found ${repos.length} repos in ${cfg.org} matching the config.`);
  writeJson(join(cfg.dataDir, 'repos.json'), repos);
  const allNames = repos.map((r) => r.name);

  // Proto definitions of external systems (e.g. a partner's event messages) so topic names can link to their .proto file.
  const protoIndex = {};
  for (const x of cfg.externals || []) {
    const pr = x.topicProto;
    if (!pr?.repo) continue;
    try {
      const br = pr.branch || (await ghJson([`repos/${pr.repo}`])).default_branch || 'main';
      const tree = await ghJson([`repos/${pr.repo}/git/trees/${br}?recursive=1`]);
      protoIndex[x.name] = { repo: pr.repo, branch: br, files: tree.tree.filter((f) => f.type === 'blob' && f.path.endsWith('.proto')).map((f) => f.path) };
      log(`Indexed ${protoIndex[x.name].files.length} .proto files in ${pr.repo}.`);
    } catch (err) { log(`Could not index protos in ${pr.repo}: ${String(err.message).split('\n')[0]}`); }
  }
  if (Object.keys(protoIndex).length) writeJson(join(cfg.dataDir, 'protos.json'), protoIndex);
  const targets = only.length ? repos.filter((r) => only.includes(r.name)) : repos;

  const heads = await mapLimit(targets, cfg.concurrency, async (repo) => {
    try { return await headOf(repo); } catch (err) { return { error: err.message.split('\n')[0] }; }
  });

  const changed = [];
  const failed = [];
  targets.forEach((repo, i) => {
    const head = heads[i];
    if (head.error) { failed.push(`${repo.name}: skipped, ${/not found/i.test(head.error) ? `branch "${repo.branch}" not found (empty repo?)` : head.error}`); return; }
    const unchanged = state[repo.name]?.sha === head.sha && existsSync(join(factsDir, `${repo.name}.json`));
    if (full || !unchanged) changed.push({ repo, head });
  });

  log(`${changed.length} repo(s) need extraction, ${targets.length - changed.length - failed.length} unchanged${failed.length ? `, ${failed.length} failed` : ''}.`);
  let done = 0;
  await mapLimit(changed, Math.max(1, Math.floor(cfg.concurrency / 2)), async ({ repo, head }) => {
    const facts = await extractRepo(repo, head, allNames, cfg);
    writeJson(join(factsDir, `${repo.name}.json`), facts);
    state[repo.name] = { sha: head.sha, commitDate: head.date, extractedAt: facts.extractedAt };
    log(`  [${++done}/${changed.length}] ${repo.name}${facts.error ? ` (${facts.error})` : ''}`);
  });

  // Recent activity is a snapshot taken on every run (PRs change without main changing).
  const actPath = join(cfg.dataDir, 'activity.json');
  const activity = readJson(actPath, {});
  await mapLimit(targets, cfg.concurrency, async (repo) => {
    try {
      const [commits, prs] = await Promise.all([
        ghJson([`repos/${repo.fullName}/commits?sha=${encodeURIComponent(repo.branch)}&per_page=3`]),
        ghJson([`repos/${repo.fullName}/pulls?state=open&sort=updated&direction=desc&per_page=3`]),
      ]);
      activity[repo.name] = {
        fetchedAt: new Date().toISOString(),
        commits: commits.map((c) => ({ sha: c.sha.slice(0, 7), msg: String(c.commit.message).split('\n')[0].slice(0, 120), author: c.author?.login || c.commit.author?.name || '', date: c.commit.author?.date || '', url: c.html_url })),
        prs: prs.map((p) => ({ n: p.number, title: p.title.slice(0, 120), author: p.user?.login || '', draft: !!p.draft, updated: p.updated_at, url: p.html_url })),
      };
    } catch (err) { log(`  activity skipped for ${repo.name}: ${String(err.message).split('\n')[0]}`); }
  });
  writeJson(actPath, activity);
  writeJson(statePath, state);
  return { repos, changed: changed.map((c) => c.repo.name), failed };
}

// Cheap freshness check: one API call per repo, no extraction.
export async function check(cfg) {
  const repos = await discoverRepos(cfg);
  const state = readJson(join(cfg.dataDir, 'state.json'), {});
  const heads = await mapLimit(repos, cfg.concurrency, async (repo) => {
    try { return await headOf(repo); } catch { return null; }
  });
  return repos.flatMap((repo, i) => {
    const head = heads[i];
    if (!head) return [];
    if (!state[repo.name]) return [{ repo: repo.name, reason: 'new (never extracted)', since: head.date }];
    return state[repo.name].sha === head.sha ? [] : [{ repo: repo.name, reason: 'main has new commits', since: head.date }];
  });
}
