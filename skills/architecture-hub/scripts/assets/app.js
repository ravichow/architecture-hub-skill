(() => {
const D = JSON.parse(document.getElementById('data').textContent);
const svcByName = Object.fromEntries(D.services.map((s) => [s.repo, s]));
const nm = (s) => (s.label ? `${s.label} (${s.repo})` : s.repo);
const REAL = D.services.filter((s) => !s.external);
const topicByName = Object.fromEntries(D.topics.map((t) => [t.name, t]));
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const svcLink = (r) => (svcByName[r] ? `<a class="chip" href="#/svc/${enc(r)}">${esc(r)}</a>` : `<span class="chip">${esc(r)}</span>`);
const scopeBadge = (sc) => (sc.kind === 'inbound' ? `<span class="scope in">${esc(sc.ext)} → ${esc(D.product)}</span>` : sc.kind === 'outbound' ? `<span class="scope out">${esc(D.product)} → ${esc(sc.ext)}</span>` : '<span class="scope int">Internal</span>');
const consoleLinks = (t) => (t.console || []).map((c) => `<a class="cl" href="${esc(c.url)}" target="_blank" rel="noopener" title="Open this topic in Google Cloud console (${esc(c.label)})">${esc(c.label)} ↗</a>`).join(' ') || '—';
const activity = (s) => {
  const a = s.activity;
  if (!a) return '<p class="empty">Activity was not fetched yet. Run a sync.</p>';
  const ago = (d) => { const days = Math.floor((Date.now() - new Date(d)) / 864e5); return days < 1 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago` : `${Math.round(days / 30)} months ago`; };
  const commits = a.commits.map((c) => `<li><a href="${esc(c.url)}" target="_blank" rel="noopener"><code>${esc(c.sha)}</code></a> ${esc(c.msg)} <span class="muted">· ${esc(c.author)} · ${ago(c.date)}</span></li>`).join('');
  const prs = a.prs.map((p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">#${p.n}</a> ${esc(p.title)} ${p.draft ? '<span class="badge mute">draft</span>' : '<span class="badge">in review</span>'} <span class="muted">· ${esc(p.author)} · updated ${ago(p.updated)}</span></li>`).join('');
  return `<h4 class="muted">Last ${a.commits.length} commits on ${esc(s.branch || 'main')}</h4><ul class="act">${commits || '<li class="muted">None</li>'}</ul><h4 class="muted">Open pull requests (${a.prs.length}${a.prs.length === 3 ? '+' : ''})</h4><ul class="act">${prs || '<li class="muted">No open pull requests</li>'}</ul><p class="muted">Snapshot from ${esc(a.fetchedAt.slice(0, 16).replace('T', ' '))} UTC. <a href="${esc(s.url)}/pulls" target="_blank" rel="noopener">All pull requests ↗</a></p>`;
};
const rolesSec = (s) => `<p class="muted">Permission groups this app checks on the signed-in user. ${D.roleNote ? esc(D.roleNote) : ''}</p><div class="chips">${s.roles.map((r) => `<code class="chip">${esc(r)}</code>`).join(' ')}</div>`;
const wfSec = (s) => `<p class="muted">GitHub Actions in <code>.github/workflows</code>.</p><ul class="act">${s.workflows.map((w) => `<li><a href="${esc(s.url)}/blob/${esc(s.branch || 'main')}/.github/workflows/${esc(w.file)}" target="_blank" rel="noopener"><code>${esc(w.file)}</code></a> ${w.name !== w.file.replace(/\.ya?ml$/, '') ? `· ${esc(w.name)}` : ''}${w.calls.length ? ` <span class="muted">· calls ${w.calls.map((c) => `<code>${esc(c.replace(/^[^/]+\/[^/]+\/\.github\/workflows\//, ''))}</code>`).join(', ')}</span>` : ''}</li>`).join('')}</ul>`;
const allWf = () => [...new Set(D.services.flatMap((s) => (s.workflows || []).map((w) => w.file)))].sort();
const wfSelect = () => `<select data-f="wf" aria-label="CI workflow"><option value="">Any CI workflow</option>${allWf().map((f) => `<option>${esc(f)}</option>`).join('')}</select>`;
let linkRe;
const linkify = (text) => {
  if (!linkRe) {
    const names = [...D.services.map((x) => x.repo), ...D.topics.map((t) => t.name)].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    linkRe = new RegExp(`(?<![\\w-])(${names.join('|')})(?![\\w-])`, 'g');
  }
  const topicSet = new Set(D.topics.map((t) => t.name));
  return esc(text).replace(linkRe, (n) => (svcByName[n] ? svcLink(n) : topicSet.has(n) ? topicLink(n) : n));
};
const seqSec = (s) => s.sequences.map((q) => `<div class="seq"><div class="sh"><b>${esc(q.title)}</b>${q.trigger ? ` <span class="muted">· starts with ${linkify(q.trigger)}</span>` : ''}</div><ol class="steps">${(q.steps || []).map((x) => `<li>${linkify(x)}</li>`).join('')}</ol></div>`).join('');
const relList = (rels, dir) => {
  if (!rels?.length) return '<p class="empty">None detected.</p>';
  // Pipeline order: confirmed calls/topics first, then by stage (earliest first), then name; mention-only links last.
  const laneRank = Object.fromEntries(D.lanes.map((l, i) => [l.name, i]));
  const otherOf = (r) => (dir === 'out' ? r.repo : r.self);
  rels = [...rels].sort((x, y) => Number(x.mention) - Number(y.mention) || (laneRank[svcByName[otherOf(x)]?.lane] ?? 99) - (laneRank[svcByName[otherOf(y)]?.lane] ?? 99) || otherOf(x).localeCompare(otherOf(y)));
  return `<ul class="rels">${rels.map((r, i) => {
    const src = svcByName[r.self];
    const other = dir === 'out' ? r.repo : r.self;
    const blob = (f) => (src?.url ? `<a href="${esc(src.url)}/blob/${esc(src.branch || 'main')}/${esc(f)}" target="_blank" rel="noopener"><code>${esc(f)}</code></a>` : `<code>${esc(f)}</code>`);
    const parts = [];
    if (r.http) {
      const eps = r.http.endpoints.map((e) => `<code>${esc(e.m)} ${esc(e.p)}</code>`).join(' ');
      parts.push(`<div class="rv"><b>HTTP</b>${r.http.via ? ` · URL from <code>${esc(r.http.via)}</code>` : ''}${r.http.client.length ? ` · client ${r.http.client.map(blob).join(', ')}` : ''}${eps ? `<div class="rep">Endpoints: ${eps}</div>` : ''}</div>`);
    }
    if (r.topics.length) parts.push(`<div class="rv"><b>Pub/Sub</b> · ${r.topics.map(topicLink).join(' ')}</div>`);
    if (r.mention) parts.push('<div class="rv muted">Mentioned in the repo (docs or config). No direct call or shared topic detected.</div>');
    return `<li class="rel"><div class="rh"><span class="rn">${i + 1}</span>${svcLink(other)}${svcByName[other]?.lane ? ` <span class="muted">· ${esc(svcByName[other].lane)}</span>` : ''}</div>${r.why ? `<p class="why">${esc(r.why)}</p>` : ''}${parts.join('')}</li>`;
  }).join('')}</ul>`;
};
const relSection = (s) => `<p class="muted">Ordered along the pipeline: direct calls and topics first, earliest stage first.</p><h4 class="muted">Sends to / calls</h4>${relList(s.relsOut, 'out')}<h4 class="muted">Receives from / called by</h4>${relList(s.relsIn, 'in')}`;
const ghLink = (s) => (s.url ? `<a class="btn vh-diag" href="${esc(s.url)}" target="_blank" rel="noopener">GitHub ↗</a>` : '');
const topicLink = (t) => {
  const d = topicByName[t], k = d?.scope?.kind || 'internal', cls = k === 'inbound' ? ' sc-in' : k === 'outbound' ? ' sc-out' : '';
  const tip = k === 'inbound' ? `From ${d.scope.ext} into ${D.product}` : k === 'outbound' ? `From ${D.product} to ${d.scope.ext}` : `Internal ${D.product} topic`;
  return d?.proto ? `<a class="chip ext-link${cls}" href="${esc(d.proto)}" target="_blank" rel="noopener" title="${esc(tip)} · open the .proto on GitHub">${esc(t)} ↗</a>` : `<a class="chip${cls}" href="#/topic/${enc(t)}" title="${esc(tip)}">${esc(t)}</a>`;
};
const topicLegend = `<p class="muted tleg"><span class="sc-dot in"></span>from an external system into ${esc(D.product)} <span class="sc-dot out"></span>from ${esc(D.product)} to an external system <span class="sc-dot"></span>internal</p>`;
const chips = (items, fn) => (items.length ? `<div class="chips">${items.map(fn).join('')}</div>` : '<p class="empty">None detected.</p>');
const section = (title, count, body, open) =>
  `<details class="sec"${open ? ' open' : ''}><summary>${esc(title)}${count == null ? '' : `<span class="count">${esc(count)}</span>`}</summary><div class="in">${body}</div></details>`;

const esc2 = (s) => s.replace(/"/g, '%22');
const curlFor = (e) => {
  const url = esc2(e.p.replace(/\{(\w+)\}/g, '<$1>').replace(/:(\w+)/g, '<$1>'));
  const parts = [`curl -X ${e.m} "${D.curl.baseUrl}${url}"`];
  if (D.curl.auth && !/health|ready|live|ping/.test(e.p)) parts.push(`-H "${D.curl.auth}"`);
  if (['POST', 'PUT', 'PATCH'].includes(e.m)) parts.push('-H "Content-Type: application/json"', "-d '{}'");
  return parts.join(' \\\n  ');
};
const epTable = (s) => {
  const methods = [...new Set(s.endpoints.map((e) => e.m))].sort();
  const bar = s.endpoints.length > 8 ? `<div class="tools" data-table="#ept"><input data-f="q" type="search" placeholder="Filter by path…"><select data-f="method"><option value="">All methods</option>${methods.map((m) => `<option>${esc(m)}</option>`).join('')}</select><span class="muted" data-f="count"></span></div>` : '';
  return `<p class="muted">Sample requests are templates: set <code>BASE_URL</code> and <code>TOKEN</code>, replace <code>&lt;params&gt;</code> and the body. Request schemas are not extracted.</p>${bar}
  <table id="ept"><thead><tr><th>Method</th><th>Path</th><th>Sample</th></tr></thead><tbody>${s.endpoints
    .map((e) => { const c = curlFor(e); return `<tr data-name="${esc(e.p.toLowerCase())}" data-m="${esc(e.m)}"><td><span class="m">${esc(e.m)}</span></td><td><code>${esc(e.p)}</code></td><td><details class="curl"><summary>curl</summary><pre>${esc(c)}</pre><button class="btn copy" data-copy="${esc(c)}">Copy</button></details></td></tr>`; })
    .join('')}</tbody></table>`;
};

// ---------- sidebar ----------
function renderNav(filter) {
  const q = (filter || '').trim().toLowerCase();
  const hit = (s) => !q || s.search.includes(q);
  let html = `<a class="item" data-route="/" href="#/">Overview</a>
    <a class="item" data-route="/topics" href="#/topics">Pub/Sub topics<span class="count">${D.topics.length}</span></a>
    <a class="item" data-route="/stores" href="#/stores">Data stores<span class="count">${D.stores.length}</span></a>
    <a class="item" data-route="/help" href="#/help">How to refresh</a>`;
  for (const lane of D.lanes) {
    const list = D.services.filter((s) => s.lane === lane.name && hit(s));
    if (!list.length) continue;
    html += `<details${q ? ' open' : ''}><summary>${esc(lane.name)}<span class="count">${list.length}</span></summary><div class="sub">${list
      .map((s) => `<a class="item" data-route="/svc/${esc(s.repo)}" href="#/svc/${enc(s.repo)}">${esc(s.repo)}</a>`)
      .join('')}</div></details>`;
  }
  $('#nav').innerHTML = html;
  markActive();
}
function markActive() {
  const cur = decodeURIComponent(location.hash.slice(1) || '/');
  document.querySelectorAll('#nav a.item').forEach((a) => {
    const on = a.dataset.route === cur;
    a.classList.toggle('active', on);
    if (on) a.closest('details')?.setAttribute('open', '');
  });
}

// ---------- views ----------
function chipsFor(s) {
  const out = [];
  if (s.endpoints.length) out.push(plural(s.endpoints.length, 'endpoint'));
  const t = s.topicsOut.length + s.topicsIn.length;
  if (t) out.push(plural(t, 'topic'));
  if (s.stores.length) out.push(plural(s.stores.length, 'data store'));
  return out.map((c) => `<span class="chip">${esc(c)}</span>`).join('');
}
function flowBoard() {
  const lanes = D.lanes.filter((l) => l.flow && D.services.some((s) => s.lane === l.name));
  const cols = lanes.map((l) => {
    const items = D.services.filter((s) => s.lane === l.name);
    const n = items.length > 6 ? Math.min(3, Math.ceil(items.length / 6)) : 1;
    return `<div class="stage${n > 1 ? ' wide' : ''}" style="--n:${n}"><h4>${esc(l.name)}</h4>${l.desc ? `<p class="muted">${esc(l.desc)}</p>` : ''}<div class="fgrid">${items.map((s) => `<a class="fchip${s.external ? ' ext' : ''}" data-repo="${esc(s.repo)}" href="#/svc/${enc(s.repo)}">${esc(nm(s))}</a>`).join('')}</div></div>`;
  });
  const board = `<div class="board">${cols.join('<div class="arrow">→</div>')}</div>`;
  const rank = Object.fromEntries(D.lanes.map((l, i) => [l.name, i]));
  const pairs = {};
  for (const s of D.services) for (const d of s.downstream) {
    const t = svcByName[d];
    if (!t || t.lane === s.lane) continue;
    (pairs[`${s.lane}|${t.lane}`] ||= new Set()).add(`${s.repo}|${d}`);
  }
  const keys = Object.keys(pairs).sort((a, b) => {
    const [a1, a2] = a.split('|'), [b1, b2] = b.split('|');
    return rank[a1] - rank[b1] || rank[a2] - rank[b2];
  });
  const links = keys.map((k) => {
    const [from, to] = k.split('|');
    const items = [...pairs[k]].map((x) => x.split('|'));
    return section(`${from} → ${to}`, plural(items.length, 'link'), `<ul>${items.map(([a, b]) => `<li>${svcLink(a)} → ${svcLink(b)}${relNote(a, b)}</li>`).join('')}</ul>`, false);
  }).join('');
  return `<h3 class="h3">End-to-end flow</h3><p class="muted">Read left to right. Hover a service to highlight what feeds it (amber) and what it feeds (blue); click to open its details.</p>${board}
    ${links ? `<h3 class="h3">How the stages connect</h3><p class="muted">Detected from Pub/Sub topics and references between repos. Open a group to see the exact service-to-service links.</p>${links}` : ''}`;
}
const relNote = (a, b) => {
  const r = svcByName[a]?.relsOut.find((x) => x.repo === b);
  if (!r) return '';
  const bits = [r.why, r.http?.endpoints.length ? r.http.endpoints.slice(0, 3).map((e) => `${e.m} ${e.p}`).join(', ') : '', r.topics.length ? plural(r.topics.length, 'topic') : ''].filter(Boolean);
  return bits.length ? `<div class="muted">${esc(bits.join(' · '))}</div>` : '';
};
function overview(q) {
  const lc = (q || '').toLowerCase();
  const stats = `<div class="stats">
    <div class="stat"><b>${REAL.length}</b><span>services</span></div>
    <a class="stat" href="#/topics"><b>${D.topics.length}</b><span>Pub/Sub topics →</span></a>
    <a class="stat" href="#/stores"><b>${D.stores.length}</b><span>data stores →</span></a>
    <div class="stat"><b>${REAL.reduce((n, s) => n + s.endpoints.length, 0)}</b><span>API endpoints</span></div></div>`;
  let lanes = '';
  for (const lane of D.lanes) {
    const list = D.services.filter((s) => s.lane === lane.name && (!lc || s.search.includes(lc)));
    if (!list.length) continue;
    lanes += `<section class="lane" data-lane="${esc(lane.name)}"><h3>${esc(lane.name)}</h3>${lane.desc ? `<p class="desc">${esc(lane.desc)}</p>` : ''}<div class="cards">${list
      .map((s) => `<a class="card${s.external ? " ext" : ""}" data-name="${esc(s.repo.toLowerCase())}" data-ep="${s.endpoints.length}" data-tp="${s.topicsOut.length + s.topicsIn.length}" data-st="${s.stores.length}" data-wf="${esc(s.wfKey || '')}" href="#/svc/${enc(s.repo)}"><div class="n">${esc(nm(s))}</div><div class="p">${esc(s.purpose || 'No description available.')}</div><div class="chips">${chipsFor(s)}</div></a>`)
      .join('')}</div></section>`;
  }
  const bar = `<div class="tools" data-cards>
    <input data-f="q" type="search" placeholder="Filter components by name…" aria-label="Filter components">
    <select data-f="lane" aria-label="Stage"><option value="">All stages</option>${D.lanes.map((l) => `<option>${esc(l.name)}</option>`).join('')}</select>
    <select data-f="has" aria-label="Has"><option value="">Any content</option><option value="ep">Has API endpoints</option><option value="tp">Uses Pub/Sub topics</option><option value="st">Has data stores</option></select>
    ${wfSelect()}
    <select data-f="sort" aria-label="Sort"><option value="name:asc">Sort: name A–Z</option><option value="name:desc">Sort: name Z–A</option><option value="ep:desc">Most endpoints</option><option value="tp:desc">Most topics</option></select>
    <span class="muted" data-f="count"></span></div>`;
  return `<h2>${esc(D.title)}</h2><p class="lead">Click a service to see what it does and how it connects.</p>${stats}${lc ? '' : flowBoard()}<h3 class="h3">All components</h3>${bar}${lanes || '<p class="empty">No components match your search.</p>'}`;
}
function topicsBody(s) {
  const n = s.topicsOut.length + s.topicsIn.length;
  const filter = n > 12 ? '<div class="tools"><input data-chipfilter="#tp" type="search" placeholder="Filter this service\'s topics…"></div>' : '';
  return `${filter}${topicLegend}<div id="tp"><h4 class="muted">Publishes / owns (${s.topicsOut.length})</h4>${chips(s.topicsOut, topicLink)}<h4 class="muted">Consumes (${s.topicsIn.length})</h4>${chips(s.topicsIn, topicLink)}</div>`;
}
function service(name) {
  const s = svcByName[name];
  if (!s) return notFound();
  const badges = [
    s.descState === 'outdated' ? `<span class="badge warn" title="main changed after the description was written">Stale since ${esc(s.commitDate)}</span>` : '',
    s.descState === 'missing' ? '<span class="badge mute" title="No AI-written description yet; using catalog/README text">auto summary</span>' : '',
    s.owner ? `<span class="badge mute">${esc(s.owner)}</span>` : '',
  ].join(' ');
  const box = (title, items) => `<div class="box"><h4>${title}</h4>${items.length ? chips(items, svcLink) : '<span class="empty">—</span>'}</div>`;
  const flow = `<div class="flow">${box('Receives from / used by', s.upstream)}<div class="arrow">→</div><div class="box me">${esc(s.repo)}</div><div class="arrow">→</div>${box('Sends to / calls', s.downstream)}</div>`;
  const resp = s.resp.length ? `<ul>${s.resp.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
  const what = resp || s.notes ? `${resp}${s.notes ? `<p>${esc(s.notes)}</p>` : ''}` : '<p class="empty">No detailed description yet. Ask Copilot to refresh descriptions for this hub.</p>';
  const eps = s.endpoints.length ? epTable(s) : '<p class="empty">None detected.</p>';
  const grpc = s.grpc.length ? section('gRPC services', s.grpc.length, s.grpc.map((g) => `<p><b>${esc(g.name)}</b><br><span class="muted">${g.rpcs.map(esc).join(', ')}</span></p>`).join(''), false) : '';
  const stores = s.stores.length
    ? `<ul>${s.stores.map((x) => `<li>${esc(x.name)} <span class="muted">· ${esc(x.type)}${x.note ? ` · <code>${esc(x.note)}</code>` : ''}</span>${x.via ? ` <span class="muted">· indexed via</span> ${svcLink(x.via)}` : x.provider ? ` <span class="muted">· cluster provisioned by</span> ${svcLink(x.provider)}` : ''}${x.inferred ? ' <span class="badge mute" title="Inferred because the service description mentions Elasticsearch">inferred</span>' : ''}</li>`).join('')}</ul>`
    : '<p class="empty">None detected.</p>';
  const elastic = s.elastic.length
    ? section('Elastic Cloud environments', plural(s.elastic.length, 'environment'),
      `<table><thead><tr><th>Environment</th><th>Cluster</th><th>GCP project</th><th>URL</th></tr></thead><tbody>${s.elastic
        .map((e) => `<tr><td><span class="m">${esc(e.env)}</span></td><td><code>${esc(e.cluster)}</code></td><td><code>${esc(e.project)}</code></td><td>${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener"><code>${esc(e.url)}</code></a>` : '—'}</td></tr>`).join('')}</tbody></table>
       <p class="muted">URLs are derived from the Terraform <code>cluster_name</code> (the deployment alias) and <code>region</code>. The live endpoint is a Terraform output, so confirm it in the Elastic Cloud console. Only dev and prod deployments exist in this repo.</p>`, true)
    : '';
  const tech = `<dl class="kv"><dt>Language / stack</dt><dd>${s.stack.length ? s.stack.map(esc).join(', ') : '—'}</dd>
    <dt>Deployment</dt><dd>${s.deploy.length ? s.deploy.map((c) => `${esc(c.name)} <span class="muted">(${esc(c.type)})</span>`).join(', ') : '—'}</dd>
    <dt>Container</dt><dd>${s.hasDockerfile ? 'Dockerfile present' : '—'}</dd>
    <dt>Source</dt><dd><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.fullName)}</a> · <code>${esc(s.branch)}@${esc(s.sha)}</code> · ${esc(s.commitDate)}</dd></dl>`;
  return `<div class="crumb"><a href="#/">← Overview</a> / ${esc(s.lane)}</div>
    <div class="head"><h2>${esc(nm(s))}</h2>${badges}<button class="btn vh-diag" data-diagram="${esc(s.repo)}">◈ View architecture diagram</button>${s.external ? '' : ghLink(s)}</div>
    <p class="lead">${esc(s.purpose || 'No description available.')}</p>
    ${flow}
    ${section('What it does', null, what, true)}
    ${section('Pub/Sub topics', plural(s.topicsOut.length + s.topicsIn.length, 'topic'), topicsBody(s), s.topicsOut.length + s.topicsIn.length > 0 && s.topicsOut.length + s.topicsIn.length <= 12)}
    ${section('Data stores', s.stores.length, stores, s.stores.length > 0)}
    ${elastic}
    ${section('API endpoints', s.endpoints.length, eps, s.endpoints.length > 0 && s.endpoints.length <= 8)}
    ${grpc}
    ${s.sequences?.length ? section('Main sequences', plural(s.sequences.length, 'flow'), seqSec(s), true) : ''}
    ${section('How it connects', `${s.relsOut.length} out · ${s.relsIn.length} in`, relSection(s), true)}
    ${s.workflows?.length ? section('CI workflows', plural(s.workflows.length, 'workflow'), wfSec(s), false) : ''}
    ${s.roles?.length ? section('Access roles', null, rolesSec(s), true) : ''}
    ${s.external ? '' : section('Repository activity', null, activity(s), true)}
    ${section('Tech, deployment & source', null, tech, false)}`;
}
function topic(name) {
  const t = topicByName[name];
  if (!t) return notFound();
  return `<div class="crumb"><a href="#/topics">← Pub/Sub topics</a></div><div class="head"><h2>${esc(t.name)}</h2> ${scopeBadge(t.scope)}</div>
    <p class="lead">Pub/Sub topic detected from Terraform and code.</p>
    <p>Open in Google Cloud console: ${consoleLinks(t)}</p>
    ${section('Publishers / owners', t.pubs.length, chips(t.pubs, svcLink), true)}
    ${section('Consumers', t.subs.length, chips(t.subs, svcLink), true)}`;
}
function topics() {
  const uniqSorted = (a) => [...new Set(a)].sort();
  const opt = (arr, label) => `<option value="">${label}</option>${arr.map((x) => `<option>${esc(x)}</option>`).join('')}`;
  const pipe = (a) => `|${a.join('|')}|`;
  return `<h2>Pub/Sub topics</h2><p class="lead">Which service publishes each topic and who consumes it. Use the filters to narrow ${D.topics.length} topics.</p>
    <div class="tools" data-table="#tt">
      <input data-f="q" type="search" placeholder="Filter by topic name…" aria-label="Filter topics">
      <select data-f="pub" aria-label="Publisher">${opt(uniqSorted(D.topics.flatMap((t) => t.pubs)), 'Any publisher / owner')}</select>
      <select data-f="sub" aria-label="Consumer">${opt(uniqSorted(D.topics.flatMap((t) => t.subs)), 'Any consumer')}</select>
      <select data-f="scope" aria-label="Topic type"><option value="">Internal &amp; external</option><option value="internal">Internal only</option><option value="inbound">From external (inbound)</option><option value="outbound">To external (outbound)</option></select>
    <select data-f="has" aria-label="Coverage"><option value="">All topics</option><option value="nosub">No consumer detected</option><option value="nopub">No publisher detected</option><option value="both">Has publisher and consumer</option></select>
      <select data-f="sort" aria-label="Sort"><option value="name:asc">Sort: name A–Z</option><option value="name:desc">Sort: name Z–A</option><option value="ns:desc">Most consumers</option><option value="np:desc">Most publishers</option></select>
      <span class="muted" data-f="count"></span></div>
    <table id="tt"><thead><tr><th>Topic</th><th>Type</th><th>Cloud console</th><th>Publisher / owner</th><th>Consumers</th></tr></thead><tbody>${D.topics
      .map((t) => `<tr data-name="${esc(t.name.toLowerCase())}" data-pubs="${esc(pipe(t.pubs))}" data-subs="${esc(pipe(t.subs))}" data-np="${t.pubs.length}" data-ns="${t.subs.length}" data-scope="${t.scope.kind}"><td>${t.proto ? `<a href="${esc(t.proto)}" target="_blank" rel="noopener" title="Open the .proto definition on GitHub"><code>${esc(t.name)}</code> ↗</a>` : `<a href="#/topic/${enc(t.name)}"><code>${esc(t.name)}</code></a>`}</td><td>${scopeBadge(t.scope)}</td><td>${consoleLinks(t)}</td><td>${t.pubs.map(svcLink).join(' ') || '—'}</td><td>${t.subs.map(svcLink).join(' ') || '—'}</td></tr>`)
      .join('')}</tbody></table>`;
}
function stores() {
  const types = [...new Set(D.stores.map((s) => s.type))].sort();
  const users = [...new Set(D.stores.flatMap((s) => s.owners))].sort();
  return `<h2>Data stores</h2><p class="lead">Databases, buckets and indexes detected from Terraform (and Elasticsearch where a service describes using it).</p>
    <div class="tools" data-table="#st">
      <input data-f="q" type="search" placeholder="Filter by name…" aria-label="Filter data stores">
      <select data-f="type" aria-label="Type"><option value="">Any type</option>${types.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
      <select data-f="by" aria-label="Used by"><option value="">Used by anyone</option>${users.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
      <select data-f="sort" aria-label="Sort"><option value="name:asc">Sort: name A–Z</option><option value="type:asc">Type</option><option value="ns:desc">Most users</option></select>
      <span class="muted" data-f="count"></span></div>
    <table id="st"><thead><tr><th>Name</th><th>Type</th><th>Used by</th></tr></thead><tbody>${D.stores
      .map((s) => `<tr data-name="${esc(s.name.toLowerCase())}" data-type="${esc(s.type)}" data-owners="${esc(`|${s.owners.join('|')}|`)}" data-ns="${s.owners.length}"><td>${esc(s.name)}${s.note ? ` <code>${esc(s.note)}</code>` : ''}${s.inferred ? ' <span class="badge mute">inferred</span>' : ''}</td><td>${esc(s.type)}</td><td>${s.owners.map(svcLink).join(' ')}${s.via ? `<br><span class="muted">indexed via</span> ${svcLink(s.via)}` : s.provider ? `<br><span class="muted">cluster provisioned by</span> ${svcLink(s.provider)}` : ''}</td></tr>`)
      .join('')}</tbody></table>`;
}
// Live filtering and sorting for any .tools bar: tables (data-table) and component cards (data-cards).
function bindTools() {
  document.querySelectorAll('.tools').forEach((bar) => {
    if (!bar.dataset.table && bar.dataset.cards === undefined) return;
    const val = (k) => bar.querySelector(`[data-f="${k}"]`)?.value || '';
    const tbl = bar.dataset.table ? document.querySelector(bar.dataset.table) : null;
    const cmp = (k, a, b) => { const x = a.dataset[k] ?? '', y = b.dataset[k] ?? ''; return Number.isNaN(Number(x)) || Number.isNaN(Number(y)) ? String(x).localeCompare(y) : Number(x) - Number(y); };
    const order = (rows, parent) => {
      const [k, dir] = (val('sort') || '').split(':');
      if (!k) return;
      rows.sort((a, b) => cmp(k, a, b));
      if (dir === 'desc') rows.reverse();
      rows.forEach((r) => parent.appendChild(r));
    };
    const run = () => {
      const q = val('q').trim().toLowerCase();
      let shown = 0, total = 0;
      if (tbl) {
        const body = tbl.tBodies[0];
        const rows = [...body.rows];
        const has = val('has');
        for (const r of rows) {
          const d = r.dataset;
          const ok = (!q || d.name.includes(q)) && (!val('pub') || (d.pubs || '').includes(`|${val('pub')}|`)) && (!val('sub') || (d.subs || '').includes(`|${val('sub')}|`))
            && (!val('scope') || d.scope === val('scope')) && (!val('type') || d.type === val('type')) && (!val('by') || (d.owners || '').includes(`|${val('by')}|`)) && (!val('method') || d.m === val('method'))
            && (!has || (has === 'nosub' ? d.ns === '0' : has === 'nopub' ? d.np === '0' : d.ns !== '0' && d.np !== '0'));
          r.hidden = !ok; total++; if (ok) shown++;
        }
        order(rows, body);
      } else {
        const lane = val('lane'), has = val('has');
        document.querySelectorAll('section.lane').forEach((sec) => {
          const cards = [...sec.querySelectorAll('.card')];
          let any = false;
          for (const c of cards) {
            const ok = (!lane || sec.dataset.lane === lane) && (!has || c.dataset[has] !== '0') && (!val('wf') || (c.dataset.wf || '').includes(`|${val('wf')}|`)) && (!q || c.dataset.name.includes(q));
            c.hidden = !ok; total++; if (ok) { any = true; shown++; }
          }
          sec.hidden = !any;
          order(cards, sec.querySelector('.cards'));
        });
      }
      const c = bar.querySelector('[data-f="count"]');
      if (c) c.textContent = `${shown} of ${total}`;
    };
    bar.addEventListener('input', run);
    bar.addEventListener('change', run);
    run();
  });
  document.querySelectorAll('input[data-chipfilter]').forEach((inp) => inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    document.querySelectorAll(`${inp.dataset.chipfilter} .chip`).forEach((c) => { c.hidden = !!q && !c.textContent.toLowerCase().includes(q); });
  }));
}
const skillInfo = (H, cmd) => {
  const st = (title, inner) => `<li><b>${title}</b>${inner}</li>`;
  return `<ol class="steps-help">
    ${st('Check prerequisites', '<p>Node.js 20+, <code>git</code>, <code>tar</code>, GitHub CLI (<code>gh</code> 2.90+) logged in with read access to the repos you want documented.</p>' + cmd('node --version\ngh auth login\ngh auth status'))}
    ${st('Install the skill (once)', '<p>No copying of files. Installs for GitHub Copilot, and works for other agents via <code>--agent</code>:</p>' + cmd('gh skill install ravichow/architecture-hub-skill architecture-hub'))}
    ${st('Generate the hub', '<p>Create an empty folder, start Copilot CLI in it and say (replace the org and the repo-name term):</p>' + cmd('Set up an architecture hub for GitHub org <org> with repos containing <term>') + '<p>Copilot creates the config, extracts the latest default branch of every non-archived matching repo and renders <code>output/index.html</code> and <code>output/v2.html</code>.</p>')}
    ${st('Let Copilot write the texts', '<p>It then writes purpose, "why A calls B" and main sequences from the extracted facts. If it did not, say:</p>' + cmd('Regenerate architecture hub'))}
    ${st('Tune the config (optional)', '<p>Edit <code>architecture-hub.config.json</code> in your folder: <code>include</code>/<code>exclude</code>, <code>lanes</code> (pipeline stages), <code>labels</code>, <code>product</code>, <code>externals</code>, <code>gcp.projects</code>, <code>curl</code>. Ask Copilot to re-render afterwards.</p>')}
    ${st('Refresh, update and share', '<p>Say "Regenerate architecture hub" whenever code changes. Update the skill itself with <code>gh skill update</code>. Host the <code>output</code> folder on any static server or GitHub Pages; it works offline.</p>')}
  </ol>`;
};
function help() {
  const H = D.help;
  const cmd = (c) => `<pre class="code"><button class="btn copy" data-copy="${esc(c)}">Copy</button><code>${esc(c)}</code></pre>`;
  const base = `cd ${H.configDir}\nnode ${H.run}`;
  const body = (txt, c) => `<p>${txt}</p>${cmd(c)}`;
  return `<h2>How to refresh this page</h2>
    <p class="lead">This page is a snapshot (generated ${esc(H.generated)}). It is rebuilt from the latest <code>main</code> of every non-archived repo in <b>${esc(H.org)}</b> that matches the config. Archived repos are always skipped.</p>
    ${section('Easiest: ask Copilot', null, `<p>In a Copilot CLI session with the <code>architecture-hub</code> skill installed, say:</p>${cmd('Regenerate the architecture hub')}<p>It refreshes changed repos, rewrites descriptions that are stale, and re-renders this page.</p>`, true)}
    ${section('Commands (terminal)', null, body('Normal refresh: only repos whose main changed are re-extracted.', `${base}`) + body('Full refresh: re-extract every repo (about 25 seconds).', `${base} --full`) + body('Only some repos:', `${base} --repos repo-a,repo-b`) + body('Check what is stale without changing anything:', `${base} --check`) + body('Re-render from existing data (no GitHub calls):', `${base} --render-only`), true)}
    ${section('Requirements', null, '<ul><li>Node.js 20 or newer. No npm install.</li><li>GitHub CLI (<code>gh</code>) logged in with access to the org: <code>gh auth status</code>.</li></ul>', false)}
    ${section('What "Stale since" means', null, '<p>The repo\'s <code>main</code> changed after its description was written. Facts (endpoints, topics, stores) are always fresh; only the short text is old. Ask Copilot to "refresh the pending descriptions" to clear it.</p>', false)}
    ${section('Set up for another team: step by step', null, skillInfo(H, cmd), true)}`;
}
const notFound = () => '<p class="empty">Not found. <a href="#/">Back to overview</a></p>';

// ---------- router ----------
function route() {
  const q = $('#q').value;
  const parts = decodeURIComponent(location.hash.slice(1) || '/').split('/');
  const view = parts[1] || '';
  const arg = parts.slice(2).join('/');
  const el = $('#main');
  el.innerHTML = view === 'svc' ? service(arg) : view === 'topic' ? topic(arg) : view === 'topics' ? topics() : view === 'stores' ? stores() : view === 'help' ? help() : overview(q);
  markActive();
  bindTools();
  if (!el.dataset.keep) window.scrollTo(0, 0);
}
$('#q').addEventListener('input', () => {
  renderNav($('#q').value);
  const h = location.hash;
  if (!h || h === '#/') { const y = scrollY; route(); scrollTo(0, y); }
  else if ($('#q').value && h !== '#/topics' && h !== '#/stores') location.hash = '#/';
});
addEventListener('hashchange', route);
$('#home').addEventListener('click', () => { $('#q').value = ''; renderNav(''); if (location.hash === '' || location.hash === '#/') route(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('.copy');
  if (b) { navigator.clipboard?.writeText(b.dataset.copy); b.textContent = 'Copied'; setTimeout(() => (b.textContent = 'Copy'), 1200); }
});
const hl = (repo) => {
  const s = repo && svcByName[repo];
  const rel = s ? new Set([repo, ...s.upstream, ...s.downstream]) : null;
  document.querySelectorAll('.fchip').forEach((c) => {
    c.classList.toggle('dim', !!rel && !rel.has(c.dataset.repo));
    c.classList.toggle('up', !!s && s.upstream.includes(c.dataset.repo));
    c.classList.toggle('down', !!s && s.downstream.includes(c.dataset.repo));
  });
};
document.addEventListener('mouseover', (e) => { const c = e.target.closest('.fchip'); if (c) hl(c.dataset.repo); });
document.addEventListener('mouseout', (e) => { if (e.target.closest('.fchip')) hl(null); });
$('#theme').onclick = () => {
  const r = document.documentElement;
  r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('hub-theme', r.dataset.theme); } catch {}
};
$('#dl-mmd').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([D.mermaid]));
  a.download = 'architecture.mmd';
  a.click();
};
try { const th = localStorage.getItem('hub-theme'); if (th) document.documentElement.dataset.theme = th; else if (matchMedia('(prefers-color-scheme:dark)').matches) document.documentElement.dataset.theme = 'dark'; } catch {}
renderNav('');
route();
})();
