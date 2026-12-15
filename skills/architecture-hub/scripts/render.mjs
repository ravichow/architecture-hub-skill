import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const tilde = (p) => (p === homedir() || p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), 'assets');
const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id = (s) => `n_${String(s).replace(/[^\w]/g, '_')}`;
const day = (iso) => (iso ? iso.slice(0, 10) : '');
const uniq = (a) => [...new Set(a)];

export function loadModel(cfg) {
  // Only currently discovered (non-archived) repos are rendered; stale facts files are ignored.
  const repos = readJson(join(cfg.dataDir, 'repos.json'), []);
  const factsDir = join(cfg.dataDir, 'facts');
  const descDir = join(cfg.dataDir, 'descriptions');
  const have = new Set(existsSync(factsDir) ? readdirSync(factsDir) : []);
  const services = repos.filter((r) => have.has(`${r.name}.json`)).map((r) => {
    const facts = readJson(join(factsDir, `${r.name}.json`));
    const desc = readJson(join(descDir, `${r.name}.json`), null);
    const outdated = !desc || desc.sha !== facts.sha;
    const purpose = desc?.purpose || facts.catalog?.description || facts.readmeSummary || facts.githubDescription || null;
    return { ...facts, desc, descState: !desc ? 'missing' : outdated ? 'outdated' : 'fresh', purpose };
  });
  return { services, missingFacts: repos.filter((r) => !have.has(`${r.name}.json`)).map((r) => r.name) };
}

export function buildGraph(services) {
  const names = new Set(services.map((s) => s.repo));
  const topics = new Map();
  const topic = (t) => { if (!topics.has(t)) topics.set(t, { name: t, owners: new Set(), publishers: new Set(), consumers: new Set() }); return topics.get(t); };
  const stores = new Map();

  for (const s of services) {
    for (const t of s.infra.topics) topic(t).owners.add(s.repo);
    for (const t of s.code.publishes) topic(t).publishers.add(s.repo);
    for (const t of s.code.consumes) topic(t).consumers.add(s.repo);
    for (const sub of s.infra.subscriptions) if (sub.topic) topic(sub.topic).consumers.add(s.repo);
    for (const st of s.infra.stores) {
      const key = `${st.type}:${st.name}`;
      if (!stores.has(key)) stores.set(key, { ...st, owners: new Set() });
      stores.get(key).owners.add(s.repo);
    }
  }
  const links = [];
  for (const s of services) for (const r of s.references) if (names.has(r)) links.push([s.repo, r]);
  return { topics: [...topics.values()].sort((a, b) => a.name.localeCompare(b.name)), stores: [...stores.values()], links };
}

// Mermaid is exported for people who want a wired diagram elsewhere; it is not shown on the page.
export function toMermaid(services, graph) {
  const lines = ['flowchart LR'];
  const connected = new Set();
  const edges = [];
  for (const [a, b] of graph.links) { edges.push(`${id(a)} --> ${id(b)}`); connected.add(a); connected.add(b); }
  const topicNodes = [];
  for (const t of graph.topics) {
    const pubs = new Set([...t.owners, ...t.publishers]);
    if (!pubs.size && !t.consumers.size) continue;
    topicNodes.push(`${id(`t_${t.name}`)}([${JSON.stringify(t.name)}])`);
    for (const p of pubs) { edges.push(`${id(p)} -.-> ${id(`t_${t.name}`)}`); connected.add(p); }
    for (const c of t.consumers) { edges.push(`${id(`t_${t.name}`)} -.-> ${id(c)}`); connected.add(c); }
  }
  for (const s of services) if (connected.has(s.repo)) lines.push(`  ${id(s.repo)}[${JSON.stringify(s.repo)}]`);
  for (const n of topicNodes) lines.push(`  ${n}`);
  for (const e of new Set(edges)) lines.push(`  ${e}`);
  return lines.join('\n');
}

// Generic lane rules; teams can override with `lanes` in the config (first match wins, substring on repo name).
const DEFAULT_LANES = [
  { name: 'Apps & user interfaces', desc: 'What people use directly.', re: /(^|-)(ui|admin|web|frontend|portal|app|spa)(-|$)/ },
  { name: 'Platform & tooling', desc: 'Infrastructure, shared libraries and developer tooling.', re: /terraform|infra|base-image|utils|lib|readme|docs|tooling|radar|helm|pipeline/ },
  { name: 'Data ingestion', desc: 'Bring data into the platform.', re: /import|ingest|loader|collector|sync|crawler|etl/ },
  { name: 'APIs & search', desc: 'Serve data to apps and other systems.', re: /(^|-)(api|search|gateway|bff|graphql|mcp)(-|$)|elastic/ },
  { name: 'Export & integration', desc: 'Send data out or connect to other systems.', re: /export|publish|integration|connector|scheduler|confluence/ },
];

function assignLane(s, cfgLanes) {
  const name = s.repo.toLowerCase();
  if (cfgLanes?.length) {
    const hit = cfgLanes.find((l) => (l.match || []).some((m) => name.includes(m.toLowerCase())));
    return hit ? hit.name : 'Other';
  }
  const hit = DEFAULT_LANES.find((l) => l.re.test(name));
  if (hit) return hit.name;
  if (s.infra.subscriptions.length || s.code.consumes.length || s.endpoints.length) return 'Processing & enrichment';
  return 'Other';
}

function laneList(services, cfgLanes) {
  const base = cfgLanes?.length
    ? cfgLanes.map((l) => ({ name: l.name, desc: l.desc || '', flow: l.flow !== false }))
    : [DEFAULT_LANES[2], { name: 'Processing & enrichment', desc: 'Services that transform, enrich and react to events.' }, DEFAULT_LANES[3], DEFAULT_LANES[0], DEFAULT_LANES[4], DEFAULT_LANES[1]].map(({ name, desc }) => ({ name, desc, flow: name !== 'Platform & tooling' }));
  const used = new Set(services.map((s) => s.lane));
  if (used.has('Other')) base.push({ name: 'Other', desc: '', flow: false });
  return base.filter((l) => used.has(l.name));
}

const CLIENT_STORE = {
  storage: ['storage_bucket', 'Cloud Storage bucket'], firestore: ['firestore_database', 'Firestore database'], bigquery: ['bigquery_dataset', 'BigQuery'],
  spanner: ['spanner_instance', 'Spanner'], datastore: ['datastore kind', 'Datastore'], redis: ['redis_instance', 'Redis'], sql: ['sql_database_instance', 'SQL database'],
};

export function render(cfg) {
  const { services, missingFacts } = loadModel(cfg);
  const activity = readJson(join(cfg.dataDir, 'activity.json'), {});
  // A service that mentions Elasticsearch in its own description uses it as a data store, even when its repo has no Terraform for it.
  const elasticProvider = services.find((s) => (s.infra.elastic || []).length)?.repo;
  for (const s of services) {
    s.links = s.links || [];
    // Calls to an indexing endpoint (/index/<name>) mean the service writes into that Elastic index.
    const indexed = new Set();
    for (const l of s.links) {
      const m = /\/index\/([\w./-]+)/.exec(l.path || '');
      if (m && !indexed.has(m[1])) {
        indexed.add(m[1]);
        s.infra.stores.push({ type: 'elasticsearch', name: `Index: ${m[1].replace(/\/+$/, '')}`, provider: elasticProvider || l.repo, via: l.repo });
      }
    }
    // A client library or dependency for a data service with no named store still means the service uses one.
    for (const c of s.uses?.clients || []) {
      const [type, label] = CLIENT_STORE[c] || [];
      if (type && !s.infra.stores.some((x) => x.type === type || (c === 'firestore' && x.type === 'firestore_collection') || (c === 'datastore' && x.type === 'datastore_index'))) {
        s.infra.stores.push({ type, name: `${label} (name not detected)`, inferred: true });
      }
    }
    const text = [s.catalog?.description, s.readmeSummary, s.githubDescription, ...(s.topics || [])].join(' ');
    const usesElastic = (s.uses?.elasticsearch || []).length || /elastic/i.test(text);
    if (elasticProvider && s.repo !== elasticProvider && usesElastic && !s.infra.stores.some((x) => x.type === 'elasticsearch')) {
      s.infra.stores.push({ type: 'elasticsearch', name: 'Elasticsearch index', provider: elasticProvider, inferred: true });
    }
  }
  const graph = buildGraph(services);
  // External systems (e.g. a source-of-truth platform) are not repos. Topics matching sourceTopics are published by
  // the external system and consumed by the repo that declares them; topics matching sinkTopics are consumed by it.
  const lanesCfg = cfg.lanes || [];
  const firstLane = lanesCfg[0]?.name || "Sources";
  const lastFlowLane = [...lanesCfg].reverse().find((l) => l.flow !== false)?.name || "Consumers";
  const extSvcs = [];
  for (const x of cfg.externals || []) {
    const re = (list) => (list || []).map((p) => new RegExp(p, "i"));
    const src = re(x.sourceTopics), snk = re(x.sinkTopics);
    const srcName = `${x.name} (source)`, snkName = `${x.name} (consumer)`;
    let hasSrc = false, hasSnk = false;
    for (const t of graph.topics) {
      if (src.some((r) => r.test(t.name))) {
        for (const o of t.owners) t.consumers.add(o);
        t.owners.clear();
        t.publishers.add(srcName);
        hasSrc = true;
      } else if (snk.some((r) => r.test(t.name))) {
        t.consumers.add(snkName);
        hasSnk = true;
      }
    }
    const mk = (repo, lane, purpose) => ({ repo, external: true, lane, purpose, fullName: "", url: x.url || "", branch: "", sha: "", commitDate: "", desc: null, descState: "fresh", catalog: null, stack: ["External system"], infra: { topics: [], subscriptions: [], stores: [], compute: [], elastic: [] }, code: { publishes: [], consumes: [] }, references: [], links: [], endpoints: [], grpc: [] });
    if (hasSrc) extSvcs.push(mk(srcName, x.sourceLane || firstLane, x.descSource || `${x.name} publishes the data ${cfg.product || cfg.title} imports.`));
    if (hasSnk) extSvcs.push(mk(snkName, x.sinkLane || lastFlowLane, x.descSink || `${x.name} receives data published by ${cfg.product || cfg.title}.`));
  }
  // External topics link to the .proto that defines their message (found by CamelCase -> snake_case file name).
  const protos = readJson(join(cfg.dataDir, 'protos.json'), {});
  const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').toLowerCase();
  const protoFor = (x, topicName) => {
    const idx = protos[x.name];
    if (!idx || !x.topicProto?.nameRegex) return '';
    const m = new RegExp(x.topicProto.nameRegex, 'i').exec(topicName);
    if (!m) return '';
    const file = `${snake(m[1])}.proto`;
    const path = idx.files.find((p) => p.endsWith(`/${file}`) || p === file);
    return path ? `https://github.com/${idx.repo}/blob/${idx.branch}/${path}` : '';
  };
  const protoByTopic = {};
  for (const x of cfg.externals || []) {
    const src = (x.sourceTopics || []).map((p) => new RegExp(p, 'i'));
    for (const t of graph.topics) if (src.some((r) => r.test(t.name))) { const u = protoFor(x, t.name); if (u) protoByTopic[t.name] = u; }
  }
  // Scope of each topic relative to external systems: inbound (they publish), outbound (this product publishes for them) or internal.
  const scopeOf = (name) => {
    for (const x of cfg.externals || []) {
      if ((x.sourceTopics || []).some((p) => new RegExp(p, 'i').test(name))) return { kind: 'inbound', ext: x.name };
      if ((x.sinkTopics || []).some((p) => new RegExp(p, 'i').test(name))) return { kind: 'outbound', ext: x.name };
    }
    return { kind: 'internal', ext: '' };
  };
  // Google Cloud console links per topic: the product's topics in each configured project, external topics in the owner's project.
  const consoleUrl = (project, topic) => `https://console.cloud.google.com/cloudpubsub/topic/detail/${encodeURIComponent(topic)}?project=${encodeURIComponent(project)}`;
  const consoleFor = (name, scope) => {
    const x = (cfg.externals || []).find((e) => e.name === scope.ext);
    if (scope.kind === 'inbound' && x?.topicConsole?.project) return [{ label: x.name, url: consoleUrl(x.topicConsole.project, name + (x.topicConsole.suffix || '')) }];
    return (cfg.gcp?.projects || []).map((p) => ({ label: p.label, url: consoleUrl(p.id, name + (p.suffix || '')) }));
  };
  const mermaid = toMermaid(services, graph);
  const names = new Set(services.map((s) => s.repo));
  const pubsOf = (t) => uniq([...t.owners, ...t.publishers]);
  const topicMap = Object.fromEntries(graph.topics.map((t) => [t.name, t]));

  // Why does A talk to B? Evidence from config/code (env var, client file, request paths matched to B's endpoints), shared topics, and the AI-written reason.
  const svcBy = Object.fromEntries(services.map((x) => [x.repo, x]));
  const segs = (p) => p.split('/').filter(Boolean).map((x) => (/^(\{.*\}|:.+|\*|.*%[a-z].*|.*\$\{.*)$/.test(x) ? '*' : x));
  const pathMatch = (lit, ep) => {
    const a = segs(lit), b = segs(ep);
    if (a.length < 2 && a.length !== b.length) return false;
    if (a.length > b.length) return false;
    const tail = b.slice(b.length - a.length);
    return a.every((x, i) => x === '*' || tail[i] === '*' || x === tail[i]);
  };
  const relBetween = (a, b) => {
    const A = svcBy[a], B = svcBy[b];
    if (!A) return null;
    const out = { self: a, repo: b, why: A.desc?.relations?.[b] || '', http: null, topics: [], mention: false };
    const link = (A.links || []).find((l) => l.repo === b && l.client);
    const anyLink = (A.links || []).filter((l) => l.repo === b);
    if (anyLink.length) {
      const l = link || anyLink[0];
      const eps = [];
      for (const lit of l.paths || []) for (const e of B?.endpoints || []) {
        if (pathMatch(lit.path, e.path) && (!lit.method || lit.method === e.method || e.method === 'ANY')) eps.push({ m: e.method, p: e.path });
      }
      out.http = { via: anyLink.map((x) => x.via).filter(Boolean)[0] || '', client: l.client || [], endpoints: uniq(eps.map((e) => `${e.m} ${e.p}`)).map((x) => { const i = x.indexOf(' '); return { m: x.slice(0, i), p: x.slice(i + 1) }; }) };
    }
    for (const t of graph.topics) if ((t.owners.has(a) || t.publishers.has(a)) && t.consumers.has(b)) out.topics.push(t.name);
    out.mention = !out.http && !out.topics.length;
    return out;
  };

  const view = [...services, ...extSvcs].map((s) => {
    const topicsOut = graph.topics.filter((t) => t.owners.has(s.repo) || t.publishers.has(s.repo)).map((t) => t.name);
    const topicsIn = graph.topics.filter((t) => t.consumers.has(s.repo)).map((t) => t.name);
    const calls = uniq(s.references).filter((r) => names.has(r) && r !== s.repo);
    const usedBy = services.filter((o) => o.repo !== s.repo && o.references.includes(s.repo)).map((o) => o.repo);
    const upstream = uniq([...topicsIn.flatMap((t) => pubsOf(topicMap[t] || { owners: [], publishers: [] })), ...usedBy]).filter((r) => r !== s.repo);
    const downstream = uniq([...topicsOut.flatMap((t) => [...(topicMap[t]?.consumers || [])]), ...calls]).filter((r) => r !== s.repo);
    const v = {
      activity: activity[s.repo] || null, sequences: s.desc?.sequences || [], roles: s.roles || [], workflows: s.workflows || [],
      repo: s.repo, fullName: s.fullName, url: s.url, branch: s.branch, sha: s.sha.slice(0, 7), commitDate: day(s.commitDate),
      lane: s.lane || assignLane(s, cfg.lanes), label: cfg.labels?.[s.repo] || "", external: !!s.external, purpose: s.purpose, resp: s.desc?.responsibilities || [], notes: s.desc?.notes || '',
      descState: s.descState, owner: s.catalog?.owner || '', stack: s.stack, hasDockerfile: !!s.hasDockerfile,
      deploy: s.infra.compute, stores: s.infra.stores, elastic: s.infra.elastic || [], grpc: s.grpc, endpoints: s.endpoints.map((e) => ({ m: e.method, p: e.path })),
      topicsOut, topicsIn, upstream, downstream, calls,
      relsOut: downstream.map((d) => relBetween(s.repo, d)).filter(Boolean),
      relsIn: upstream.map((u) => relBetween(u, s.repo)).filter(Boolean),
      usedBy,
      links: s.links.filter((l) => names.has(l.repo)).map((l) => ({ repo: l.repo, via: l.via, path: l.path || '' })),
      linkedBy: services.filter((o) => o.repo !== s.repo).flatMap((o) => (o.links || []).filter((l) => l.repo === s.repo).map((l) => ({ repo: o.repo, via: l.via }))),
    };
    v.wfKey = v.workflows.map((w) => `|${w.file}|`).join('');
    v.search = [v.repo, v.purpose, v.lane, ...v.stack, ...v.endpoints.map((e) => e.p), ...topicsOut, ...topicsIn, ...v.stores.map((x) => x.name), ...v.resp, ...v.workflows.map((w) => w.file)].join(' ').toLowerCase();
    return v;
  });

  const data = {
    title: cfg.title,
    product: cfg.product || cfg.title,
    roleNote: cfg.roleNote || '',
    help: {
      org: cfg.org,
      generated: new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
      configDir: tilde(dirname(cfg.dataDir)),
      run: tilde(join(dirname(fileURLToPath(import.meta.url)), 'run.mjs')),
    },
    curl: { baseUrl: cfg.curl?.baseUrl || '$BASE_URL', auth: cfg.curl?.authHeader ?? 'Authorization: Bearer $TOKEN' },
    services: view,
    lanes: laneList(view, cfg.lanes),
    topics: graph.topics.map((t) => ({ name: t.name, pubs: pubsOf(t), subs: [...t.consumers], proto: protoByTopic[t.name] || '', scope: scopeOf(t.name), console: consoleFor(t.name, scopeOf(t.name)) })),
    stores: graph.stores.map((s) => ({ name: s.name, type: s.type, owners: [...s.owners], provider: s.provider || '', inferred: !!s.inferred, via: s.via || '', note: s.note || '' })),
    mermaid,
  };
  const generated = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const staleCount = services.filter((s) => s.descState === 'outdated').length;
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(cfg.title)}</title>
<style>${readFileSync(join(ASSETS, 'app.css'), 'utf8')}\n${readFileSync(join(ASSETS, 'diagram.css'), 'utf8')}</style></head><body>
<header class="top"><h1><a class="home" href="#/" id="home" title="Back to the landing page">${esc(cfg.title)}</a></h1><span class="meta">Generated ${generated} · ${services.length} services${staleCount ? ` · ${staleCount} stale` : ''}</span><button class="btn" id="dl-mmd" title="Download a Mermaid diagram source">Export .mmd</button><button class="btn" id="theme">Light / Dark</button></header>
<div class="app"><aside class="side"><input id="q" type="search" placeholder="Search services, topics, endpoints…" aria-label="Search"><nav class="nav" id="nav"></nav></aside><main class="main" id="main"></main></div>
<script type="application/json" id="data">${json}</script>
<script>${readFileSync(join(ASSETS, 'diagram.js'), 'utf8')}</script>
<script>${readFileSync(join(ASSETS, 'app.js'), 'utf8')}</script>
</body></html>`;

  const html2 = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(cfg.title)} (v2)</title>
<style>${readFileSync(join(ASSETS, 'app.css'), 'utf8')}\n${readFileSync(join(ASSETS, 'app2.css'), 'utf8')}\n${readFileSync(join(ASSETS, 'diagram.css'), 'utf8')}</style></head><body>
<header class="top"><h1><a class="home" href="#/" id="home" title="Back to the landing page">${esc(cfg.title)}</a></h1><span class="meta">Generated ${generated} · ${services.length} services${staleCount ? ` · ${staleCount} stale` : ''}</span><a class="btn" href="index.html" title="Sidebar layout">Classic view</a><button class="btn" id="dl-mmd" title="Download a Mermaid diagram source">Export .mmd</button><button class="btn" id="theme">Light / Dark</button></header>
<main class="wrap" id="main"></main><aside id="panel" aria-label="Service details"></aside>
<script type="application/json" id="data">${json}</script>
<script>${readFileSync(join(ASSETS, 'diagram.js'), 'utf8')}</script>
<script>${readFileSync(join(ASSETS, 'app2.js'), 'utf8')}</script>
</body></html>`;

  mkdirSync(cfg.outputDir, { recursive: true });
  writeFileSync(join(cfg.outputDir, 'index.html'), html);
  writeFileSync(join(cfg.outputDir, 'v2.html'), html2);
  writeFileSync(join(cfg.outputDir, 'architecture.mmd'), `${mermaid}\n`);
  mkdirSync(cfg.dataDir, { recursive: true });
  const pendingList = services.filter((s) => s.descState !== 'fresh').map((s) => ({ repo: s.repo, state: s.descState, factsFile: `facts/${s.repo}.json` }));
  writeFileSync(join(cfg.dataDir, 'pending-descriptions.json'), `${JSON.stringify(pendingList, null, 2)}\n`);
  return { services: services.length, pending: pendingList.length, output: join(cfg.outputDir, 'index.html'), missingFacts };
}
