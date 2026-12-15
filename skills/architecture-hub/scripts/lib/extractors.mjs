// Deterministic, dependency-free fact extractors. Each returns plain data and
// never throws on odd input: heuristics must degrade to "nothing found".

const uniq = (arr) => [...new Set(arr)];

export const FILE_RULES = [
  { kind: 'terraform', test: (p) => /\.tf$/.test(p) },
  { kind: 'tfvars', test: (p) => /\.tfvars$/.test(p) },
  { kind: 'catalog', test: (p) => /(^|\/)catalog-info\.ya?ml$/.test(p) },
  { kind: 'openapi', test: (p) => /(^|\/)(openapi|swagger)[^/]*\.(ya?ml|json)$/i.test(p) },
  { kind: 'proto', test: (p) => /\.proto$/.test(p) },
  { kind: 'readme', test: (p) => /^readme(\.md)?$/i.test(p) },
  { kind: 'manifest', test: (p) => /(^|\/)(go\.mod|pom\.xml|package\.json|build\.gradle(\.kts)?|requirements\.txt|pyproject\.toml)$/.test(p) },
  { kind: 'dockerfile', test: (p) => /(^|\/)Dockerfile[^/]*$/.test(p) },
  { kind: 'config', test: (p) => /(^|\/)(\.env[\w.-]*|[\w.-]+\.(ya?ml|properties))$/.test(p) && !/(node_modules|(^|\/)charts?\/|lock\.ya?ml|renovate|dependabot|(^|\/)\.golangci|docker-compose|stacs\.)/i.test(p) },
  { kind: 'code', test: (p) => /\.(go|java|kt|ts|js|mjs|py)$/.test(p) && !/(^|\/)(test|tests|__tests__|node_modules|vendor|dist|build|generated|mock)s?(\/|$)/i.test(p) && !/(_test\.go|\.test\.[jt]s|\.spec\.[jt]s|Test\.java)$/.test(p) },
];

export function classify(path) {
  for (const r of FILE_RULES) if (r.test(path)) return r.kind;
  return null;
}

export function extractTerraform(text) {
  const topics = [];
  const subscriptions = [];
  const stores = [];
  const compute = [];
  const resolved = (s) => s && !s.includes('${') && !/^[\w.]+\.[\w.]+$/.test(s) ? s : null;
  const re = /resource\s+"(\w+)"\s+"([\w-]+)"\s*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const [, type, name] = m;
    const body = text.slice(m.index, m.index + 2500);
    const nameAttr = /\bname\s*=\s*"([^"]+)"/.exec(body)?.[1];
    const label = nameAttr || name;
    if (type === 'google_pubsub_topic') { const t = resolved(nameAttr); if (t) topics.push(t); }
    else if (type === 'google_pubsub_subscription') {
      const topic = /\btopic\s*=\s*"([^"]+)"/.exec(body)?.[1];
      const sub = resolved(nameAttr);
      if (sub) subscriptions.push({ name: sub, topic: resolved(topic) || null });
    } else if (/^google_(sql_database_instance|spanner_instance|firestore_database|bigtable_instance|redis_instance|bigquery_dataset|storage_bucket|alloydb_cluster|datastore_index)$/.test(type)) {
      stores.push({ type: type.replace('google_', ''), name: label });
    } else if (/^google_cloud_run(_v2)?_(service|job)$/.test(type) || type === 'google_cloudfunctions2_function' || type === 'google_cloudfunctions_function') {
      compute.push({ type: type.replace('google_', ''), name: label });
    } else if (/^(elasticstack_|ec_deployment)/.test(type)) {
      stores.push({ type: 'elasticsearch', name: label });
    }
  }
  return { topics: uniq(topics), subscriptions, stores, compute };
}

// Only reads topic/subscription names; never other values (tfvars may hold sensitive settings).
export function extractTfvars(text) {
  const bare = (s) => s.replace(/^projects\/[^/]+\/topics\//, '').replace(/-(production|prod|staging|stage|feature|dev)$/i, '');
  const key = (k) => new RegExp(`["']?\\b${k}["']?\\s*[:=]\\s*["']([^"'$]+)["']`, 'g');
  const topics = [...text.matchAll(key('topic_name'))].map((m) => bare(m[1]));
  const subscriptions = [];
  for (const m of text.matchAll(key('subscription_name'))) {
    const near = text.slice(m.index, m.index + 700);
    const topic = key('subscription_topic').exec(near)?.[1];
    subscriptions.push({ name: bare(m[1]), topic: topic ? bare(topic) : null });
  }
  return { topics: uniq(topics), subscriptions };
}

// Elastic Cloud deployments: only cluster_name / region / project_id are read. The endpoint host is derived
// (alias = cluster_name), because the real URL is a Terraform output that is not stored in the repo.
export function extractElasticEnv(text, path = '') {
  const val = (k) => new RegExp(`^\\s*${k}\\s*=\\s*"([^"$]+)"`, 'm').exec(text)?.[1];
  const cluster = val('cluster_name');
  if (!cluster || !val('elastic_version')) return null;
  const region = val('region');
  const project = val('project_id') || '';
  const hint = `${project} ${path} ${cluster}`;
  const env = /prod/i.test(hint) ? 'prod' : /stag/i.test(hint) ? 'staging' : /dev/i.test(hint) ? 'dev' : 'other';
  return { env, cluster, project, region: region || null, url: region ? `https://${cluster}.es.${region}.gcp.cloud.es.io` : null, derived: true };
}

export function extractCatalog(text) {
  const grab = (key) => new RegExp(`^\\s*${key}:\\s*["']?(.+?)["']?\\s*$`, 'm').exec(text)?.[1] ?? null;
  const dependsOn = [...text.matchAll(/^\s*-\s*(?:component|resource):([\w./-]+)/gm)].map((x) => x[1]);
  return {
    name: grab('name'),
    description: grab('description'),
    owner: grab('owner')?.replace(/^(group|user):/, ''),
    system: grab('system'),
    lifecycle: grab('lifecycle'),
    type: grab('type'),
    dependsOn: uniq(dependsOn),
  };
}

export function extractOpenApi(text) {
  const endpoints = [];
  if (text.trimStart().startsWith('{')) {
    try {
      const doc = JSON.parse(text);
      for (const [p, ops] of Object.entries(doc.paths || {})) {
        for (const method of Object.keys(ops)) if (/^(get|post|put|patch|delete)$/.test(method)) endpoints.push({ method: method.toUpperCase(), path: p });
      }
      return endpoints;
    } catch { return endpoints; }
  }
  const pathsAt = text.search(/^paths:\s*$/m);
  if (pathsAt < 0) return endpoints;
  let current = null;
  for (const line of text.slice(pathsAt).split('\n').slice(1)) {
    if (/^\S/.test(line)) break;
    const p = /^ {1,4}["']?(\/[^"':\s]*)["']?:\s*$/.exec(line);
    if (p) { current = p[1]; continue; }
    const mt = /^ {3,8}(get|post|put|patch|delete):\s*$/.exec(line);
    if (mt && current) endpoints.push({ method: mt[1].toUpperCase(), path: current });
  }
  return endpoints;
}

export function extractProto(text) {
  const services = [];
  for (const s of text.matchAll(/service\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
    services.push({ name: s[1], rpcs: [...s[2].matchAll(/rpc\s+(\w+)\s*\(/g)].map((r) => r[1]) });
  }
  const messages = [...text.matchAll(/^message\s+(\w+)/gm)].map((m) => m[1]);
  return { services, messages };
}

export function extractManifest(path, text) {
  const file = path.split('/').pop();
  if (file === 'go.mod') return { stack: 'Go', detail: /^go\s+([\d.]+)/m.exec(text)?.[1] };
  if (file === 'pom.xml') return { stack: 'Java (Maven)', detail: /<java\.version>([^<]+)</.exec(text)?.[1] || /<artifactId>spring-boot[^<]*</.exec(text) && 'Spring Boot' };
  if (/^build\.gradle/.test(file)) return { stack: /kotlin/i.test(text) ? 'Kotlin (Gradle)' : 'Java (Gradle)', detail: /spring-boot/.test(text) ? 'Spring Boot' : undefined };
  if (file === 'package.json') {
    let pkg = {};
    try { pkg = JSON.parse(text); } catch { /* ignore */ }
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const framework = ['next', 'react', 'vue', '@angular/core', 'express', 'fastify', '@nestjs/core', 'vite'].find((d) => deps[d]);
    return { stack: 'Node.js', detail: framework };
  }
  if (file === 'requirements.txt' || file === 'pyproject.toml') return { stack: 'Python' };
  return null;
}

const METHOD_RE = '(GET|POST|PUT|PATCH|DELETE)';

// Cloud Datastore kinds. Literals are collected per file; identifiers (e.g. itemServiceKind) are resolved
// against string constants collected from every file by resolveKinds().
function datastoreKinds(path, text) {
  const out = { kinds: [], idents: [], consts: {} };
  if (!/datastore/i.test(text)) return out;
  const arg = (lit, id) => (lit ? out.kinds.push(lit) : id && out.idents.push(id));
  if (path.endsWith('.go')) {
    for (const m of text.matchAll(/(?:NewQuery|NameKey|IDKey|IncompleteKey)\(\s*(?:"([\w.-]+)"|(?:[A-Za-z_]\w*\.)?([A-Za-z_]\w*))/g)) arg(m[1], m[2]);
    for (const m of text.matchAll(/\b(\w*[Kk]ind\w*)\s*(?::=|=)\s*"([\w.-]+)"/g)) out.consts[m[1]] = m[2];
  } else if (/\.(java|kt)$/.test(path)) {
    for (const m of text.matchAll(/(?:setKind|newKey|newQueryBuilder\(\)\.setKind)\(\s*(?:"([\w.-]+)"|([A-Za-z_]\w*))/g)) arg(m[1], m[2]);
    for (const m of text.matchAll(/\b(\w*KIND\w*)\s*=\s*"([\w.-]+)"/gi)) out.consts[m[1]] = m[2];
  } else if (path.endsWith('.py')) {
    for (const m of text.matchAll(/\.(?:query|key)\(\s*(?:kind\s*=\s*)?['"]([\w.-]+)['"]/g)) out.kinds.push(m[1]);
  } else if (/\.(ts|js|mjs)$/.test(path)) {
    for (const m of text.matchAll(/\.(?:createQuery|key)\(\s*\[?\s*(?:[^'"\]]*,\s*)?['"]([\w.-]+)['"]/g)) out.kinds.push(m[1]);
  }
  return out;
}

export function resolveKinds(parts) {
  const consts = Object.assign({}, ...parts.map((p) => p.consts));
  const kinds = parts.flatMap((p) => [...p.kinds, ...p.idents.map((i) => consts[i]).filter(Boolean)]);
  return uniq(kinds).filter((k) => k.length > 2 && !/^(test|kind|__)/i.test(k)).sort();
}

// Calls to other repos found as service URLs (Cloud Run hosts, internal hosts) in config, tfvars and code.
// Only the matched repo, the setting name and the URL path are kept; hosts and credentials are never stored.
export function extractServiceLinks(text, names) {
  const out = [];
  for (const name of names) {
    const re = new RegExp(`https?://(?:(?:staging|stage|stg|dev|prod|production|feature)-)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:-(?:backend|be|fe|frontend))?(?:-[a-z0-9]{8,12}-[a-z0-9]{2,4}|-\\d{8,14})?(?![\\w-])(?:\\.[a-z0-9.-]+)?(?::\\d+)?(\\/[\\w/.{}-]*)?`, 'gi');
    for (const m of text.matchAll(re)) {
      const line = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
      const via = /["']?([A-Za-z_][\w.-]*)["']?\s*[:=]\s*["']?\s*$/.exec(line)?.[1] || null;
      out.push({ repo: name, via, path: m[1] || null });
    }
  }
  return out;
}

export const usesElasticClient = (text) => /(go-elasticsearch|olivere\/elastic|co\.elastic\.clients|org\.elasticsearch|@elastic\/elasticsearch|from elasticsearch|import elasticsearch|spring-data-elasticsearch)/i.test(text);
export const elasticEnvKeys = (text) => uniq([...text.matchAll(/["']?\b(ELASTIC(?:SEARCH)?_[A-Z_]*(?:URL|HOST|ENDPOINT|CLOUD_ID|INDEX)[A-Z_]*)\b/g)].map((m) => m[1]));

export function extractCode(path, text) {
  const endpoints = [];
  const topicsPublished = [];
  const topicsConsumed = [];
  const add = (method, p) => { if (p && p.startsWith('/') && p.length < 120) endpoints.push({ method, path: p }); };

  if (path.endsWith('.go')) {
    for (const m of text.matchAll(/http\.Method(Get|Post|Put|Patch|Delete)\s*,\s*"(\/[^"]*)"/g)) add(m[1].toUpperCase(), m[2]);
    for (const m of text.matchAll(new RegExp(`\\.${METHOD_RE}\\(\\s*"(/[^"]*)"`, 'g'))) add(m[1], m[2]);
    for (const m of text.matchAll(/\.(Get|Post|Put|Patch|Delete)\(\s*"(\/[^"]*)"/g)) add(m[1].toUpperCase(), m[2]);
    for (const m of text.matchAll(/HandleFunc\(\s*"(?:(GET|POST|PUT|PATCH|DELETE)\s+)?(\/[^"]*)"/g)) add(m[1] || 'ANY', m[2]);
  }
  // Route tables: Route{"Name", "GET", "/path", handler} and mux .Methods("GET").Path("/x")
  for (const m of text.matchAll(new RegExp(`"${METHOD_RE}"\\s*,\\s*"(/[^"]*)"`, 'g'))) add(m[1], m[2]);
  for (const m of text.matchAll(new RegExp(`Methods\\(\\s*"${METHOD_RE}"\\s*\\)\\s*\\.\\s*Path(?:Prefix)?\\(\\s*"(/[^"]*)"`, 'g'))) add(m[1], m[2]);
  if (/\.(java|kt)$/.test(path)) {
    const base = /@RequestMapping\(\s*(?:value\s*=\s*)?\{?\s*"([^"]*)"/.exec(text)?.[1] || '';
    for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping(?:\(\s*(?:value\s*=\s*|path\s*=\s*)?\{?\s*"([^"]*)")?/g)) add(m[1].toUpperCase(), `${base}${m[2] || ''}` || '/');
  } else if (/\.(ts|js|mjs)$/.test(path)) {
    for (const m of text.matchAll(/\b(?:app|router|server|fastify)\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)['"`]/g)) add(m[1].toUpperCase(), m[2]);
    for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete)\(\s*['"`]([^'"`]*)['"`]/g)) add(m[1].toUpperCase(), m[2].startsWith('/') ? m[2] : `/${m[2]}`);
  } else if (path.endsWith('.py')) {
    for (const m of text.matchAll(/@\w+\.(get|post|put|patch|delete)\(\s*['"](\/[^'"]*)['"]/g)) add(m[1].toUpperCase(), m[2]);
  }

  const pubsubish = /pubsub|pub\/sub|PubSub/i.test(text);
  if (pubsubish) {
    for (const m of text.matchAll(/\.Topic\(\s*"([\w.-]+)"\s*\)/g)) topicsPublished.push(m[1]);
    for (const m of text.matchAll(/(?:\.Subscription|SubscriptionName(?:\.of)?)\(\s*(?:"[\w.-]+"\s*,\s*)?"([\w.-]+)"\s*\)/g)) topicsConsumed.push(m[1]);
    for (const m of text.matchAll(/@(?:PubSubListener|ServiceActivator)[^)]*(?:subscription|inputChannel)\s*=\s*"([\w.-]+)"/g)) topicsConsumed.push(m[1]);
    for (const m of text.matchAll(/(?:pubsub\.topic|publishToTopic|topic(?:Name)?)\s*[=:(]\s*['"]([\w.-]{3,})['"]/gi)) topicsPublished.push(m[1]);
  }
  return { endpoints, topicsPublished: uniq(topicsPublished), topicsConsumed: uniq(topicsConsumed), datastore: datastoreKinds(path, text), elasticClient: usesElasticClient(text) };
}

export function extractReadmeSummary(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const para = [];
  for (const line of lines) {
    const t = line.trim().replace(/^>\s*/, '');
    if (!t) { if (para.length) break; continue; }
    if (/^(#|!\[|\[!\[|<|---|\|)/.test(t)) { if (para.length) break; continue; }
    para.push(t);
  }
  return para.join(' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').slice(0, 400) || null;
}

export function dedupeEndpoints(list) {
  const seen = new Set();
  return list.filter((e) => {
    const k = `${e.method} ${e.path}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function findReferences(text, otherRepoNames) {
  return otherRepoNames.filter((name) => new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text));
}

// Cloud Storage references written as gs://bucket/prefix (tfvars, env files, code). Placeholders are ignored.
export function extractGcsUris(text) {
  const out = [];
  for (const m of text.matchAll(/gs:\/\/([a-z0-9][a-z0-9._-]{2,62})((?:\/[\w.\-@=%]*)*)/gi)) {
    const bucket = m[1];
    if (/^(bucket|my-?bucket|your-?bucket|example|test|foo|bar)([-_].*)?$/i.test(bucket)) continue;
    out.push({ bucket, prefix: (m[2] || '').replace(/^\/+|\/+$/g, '') });
  }
  return out;
}

const CLIENTS = {
  storage: /google\.cloud import storage|google\.cloud\.storage|cloud\.google\.com\/go\/storage|com\.google\.cloud\.storage|@google-cloud\/storage|google-cloud-storage|google-cloud-storage-control/,
  firestore: /google\.cloud import firestore|google\.cloud\.firestore|cloud\.google\.com\/go\/firestore|com\.google\.cloud\.firestore|@google-cloud\/firestore|google-cloud-firestore|firebase_admin/,
  bigquery: /google\.cloud import bigquery|google\.cloud\.bigquery|cloud\.google\.com\/go\/bigquery|com\.google\.cloud\.bigquery|@google-cloud\/bigquery|google-cloud-bigquery/,
  spanner: /google\.cloud import spanner|cloud\.google\.com\/go\/spanner|com\.google\.cloud\.spanner|@google-cloud\/spanner|google-cloud-spanner/,
  datastore: /google\.cloud import datastore|cloud\.google\.com\/go\/datastore|com\.google\.cloud\.datastore|@google-cloud\/datastore|google-cloud-datastore/,
  redis: /github\.com\/(go-redis|redis)\/|redis\.clients|ioredis|["'\s]redis["'\s>=]|spring-boot-starter-data-redis/i,
  sql: /database\/sql|jdbc:(postgresql|mysql)|psycopg2?|pg8000|asyncpg|sqlalchemy|cloud-sql-python-connector|lib\/pq|pgx|cloudsql|mysql-connector|spring-boot-starter-data-jpa/i,
};

// Which managed data services a file's imports / dependencies point at.
export function detectClients(rawText) {
  const text = rawText.replace(/^.*\/\/\s*indirect\s*$/gm, '');
  return Object.entries(CLIENTS).filter(([, re]) => re.test(text)).map(([k]) => k);
}

// Firestore collection names: Spring @Document(collectionName = "x"), .collection("x") calls and *_COLLECTION constants.
export function extractFirestoreCollections(text) {
  const out = new Set();
  const ok = (n) => /^[A-Za-z][\w.-]{1,79}$/.test(n);
  const res = [
    /collectionName\s*=\s*"([^"]+)"/g,
    /\.collection\(\s*["'`]([^"'`$\/]+)["'`]/g,
    /\b[A-Za-z_]*COLLECTION[A-Za-z_]*\s*(?::\s*\w+\s*)?[:=]+\s*["']([^"']+)["']/g,
  ];
  for (const re of res) for (const m of text.matchAll(re)) if (ok(m[1])) out.add(m[1]);
  return [...out];
}

// .Collection(SomeConst) calls whose argument is an identifier, plus every string constant in the file so the caller can resolve it across files.
export function firestoreCollectionRefs(text) {
  const idents = [...text.matchAll(/(?:\.\s*[Cc]ollection|\bCollection)\(\s*(?:[\w.]+\.)?([A-Za-z_]\w*)\s*[,)]/g)].map((m) => m[1]);
  const consts = {};
  for (const m of text.matchAll(/\b([A-Za-z_]\w*)\s*(?::\s*[\w.]+\s*)?:?=\s*"([^"\n]{2,80})"/g)) consts[m[1]] = m[2];
  return { idents, consts };
}

// Access roles: string values of a TS enum named *Roles, plus `*_ROLE = '...'` constants.
export function extractRoles(text) {
  const out = [];
  for (const m of text.matchAll(/enum\s+\w*Roles?\s*\{([^}]*)\}/g)) {
    for (const v of m[1].matchAll(/\w+\s*=\s*['"]([A-Za-z0-9_.:-]{3,80})['"]/g)) out.push(v[1]);
  }
  for (const m of text.matchAll(/\b[A-Z][A-Z0-9_]*_ROLE\s*=\s*['"]([A-Za-z0-9_.:-]{3,80})['"]/g)) out.push(m[1]);
  return [...new Set(out)].filter((r) => /^[A-Z][A-Z0-9_-]+$/.test(r));
}

// GitHub Actions workflow: display name and the reusable workflows it calls (owner/repo/.github/workflows/x.yml@ref).
export function parseWorkflow(file, text) {
  const name = /^name:\s*['"]?(.+?)['"]?\s*$/m.exec(text)?.[1] || file.replace(/\.ya?ml$/, '');
  const calls = [...text.matchAll(/^\s*uses:\s*['"]?([\w.-]+\/[\w.-]+\/\.github\/workflows\/[\w.-]+)@(\S+?)['"]?\s*$/gm)].map((m) => `${m[1]}@${m[2]}`);
  return { file, name, calls: [...new Set(calls)] };
}

// URL path literals ("/search/%s/items?x", "/v1/items/{id}") a client file builds requests from, with the nearest HTTP method.
export function extractPathLiterals(text) {
  const out = new Map();
  for (const m of text.matchAll(/["'`](\/[A-Za-z0-9_{}$%.:/-]*[A-Za-z0-9_}])(?:\?[^"'`]*)?["'`]/g)) {
    const p = m[1];
    if (p.length < 2 || p.length > 120 || p.startsWith('//') || /\.(go|ts|js|json|ya?ml|html|css|png|svg|md)$/i.test(p)) continue;
    const near = text.slice(Math.max(0, m.index - 200), m.index + 400);
    const mm = /http\.Method(Get|Post|Put|Patch|Delete)|["'](GET|POST|PUT|PATCH|DELETE)["']|\.(get|post|put|patch|delete)\(/.exec(near);
    const method = (mm?.[1] || mm?.[2] || mm?.[3] || '').toUpperCase() || null;
    if (!out.has(p) || (!out.get(p) && method)) out.set(p, method);
  }
  return [...out].map(([path, method]) => ({ path, method }));
}
