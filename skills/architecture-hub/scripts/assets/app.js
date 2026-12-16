(() => {
const D = JSON.parse(document.getElementById('data').textContent);
const svcByName = Object.fromEntries(D.services.map((s) => [s.repo, s]));
const nm = (s) => (s.label ? `${s.label} (${s.repo})` : s.repo);
const REAL = D.services.filter((s) => !s.external);
const topicByName = Object.fromEntries(D.topics.map((t) => [t.name, t]));
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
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
const short = (t, n = 82) => {
  const first = String(t || '').split(/(?<=\.)\s/)[0];
  return first.length > n ? `${first.slice(0, n - 1).trimEnd()}…` : first;
};
const flowLanes = D.lanes.filter((l) => l.flow && D.services.some((s) => s.lane === l.name));
const otherLanes = D.lanes.filter((l) => !l.flow && D.services.some((s) => s.lane === l.name));
const laneIdx = Object.fromEntries(D.lanes.map((l, i) => [l.name, i % 6]));

const curlFor = (e) => {
  const url = e.p.replace(/\{(\w+)\}/g, '<$1>').replace(/:(\w+)/g, '<$1>').replace(/"/g, '%22');
  const parts = [`curl -X ${e.m} "${D.curl.baseUrl}${url}"`];
  if (D.curl.auth && !/health|ready|live|ping/.test(e.p)) parts.push(`-H "${D.curl.auth}"`);
  if (['POST', 'PUT', 'PATCH'].includes(e.m)) parts.push('-H "Content-Type: application/json"', "-d '{}'");
  return parts.join(' \\\n  ');
};
const flowSec = (f) => `<details class="flow"><summary>How it works</summary><p>${linkify(f.what || '')}</p>${(f.steps || []).length ? `<ol>${f.steps.map((x) => `<li>${linkify(x)}</li>`).join('')}</ol>` : ''}</details>`;
const epTable = (s) => {
  const methods = [...new Set(s.endpoints.map((e) => e.m))].sort();
  const bar = s.endpoints.length > 8 ? `<div class="tools" data-table="#ept"><input data-f="q" type="search" placeholder="Filter by path…"><select data-f="method"><option value="">All methods</option>${methods.map((m) => `<option>${esc(m)}</option>`).join('')}</select><span class="muted" data-f="count"></span></div>` : '';
  return `<p class="muted">Sample requests are templates: set <code>BASE_URL</code> and <code>TOKEN</code>, replace <code>&lt;params&gt;</code> and the body. Request schemas are not extracted.</p>${bar}
  <table id="ept"><thead><tr><th>Method</th><th>Path</th></tr></thead><tbody>${s.endpoints
    .map((e) => { const c = curlFor(e); return `<tr data-name="${esc(e.p.toLowerCase())}" data-m="${esc(e.m)}"><td><span class="m">${esc(e.m)}</span></td><td><code>${esc(e.p)}</code>${e.flow ? flowSec(e.flow) : ''}<details class="curl"><summary>curl</summary><pre>${esc(c)}</pre><button class="btn copy" data-copy="${esc(c)}">Copy</button></details></td></tr>`; })
    .join('')}</tbody></table>`;
};

// ---------- blueprint ----------
const badgesFor = (s) => {
  const t = s.topicsOut.length + s.topicsIn.length;
  return [s.endpoints.length && `${s.endpoints.length} API`, t && `${t} topics`, s.stores.length && `${s.stores.length} DB`]
    .filter(Boolean).map((b) => `<span class="mini">${b}</span>`).join('');
};
const card = (s) => `<button class="vc${s.external ? " ext" : ""}" data-repo="${esc(s.repo)}" data-lane="${esc(s.lane)}"><span class="vn">${esc(nm(s))}${s.descState === 'outdated' ? '<i class="dot" title="Description stale"></i>' : ''}</span><span class="vp">${esc(short(s.purpose) || 'No description yet')}</span><span class="vb">${badgesFor(s)}</span></button>`;
const MAPLIM = 6;
function blueprint() {
  const cols = flowLanes.map((l) => {
    const items = D.services.filter((s) => s.lane === l.name);
    const n = items.length > 6 ? Math.min(3, Math.ceil(items.length / 6)) : 1;
    const lim = n > 1 ? MAPLIM : 4;
    return `<div class="col c${laneIdx[l.name]}${n > 1 ? ' wide' : ''}" data-lane="${esc(l.name)}"${n > 1 ? ` style="--n:${n}"` : ''}><h4>${esc(l.name)}</h4>${l.desc ? `<p>${esc(l.desc)}</p>` : ''}<div class="stack">${items.map((s, k) => (k < lim ? card(s) : card(s).replace('class="vc', 'hidden class="vc xtra'))).join('')}${items.length > lim ? `<button class="pmore" data-more="${items.length - lim}">+ ${items.length - lim} more</button>` : ''}</div></div>`;
  });
  const extra = otherLanes.map((l) => `<div class="extra c${laneIdx[l.name]}" data-lane="${esc(l.name)}"><h4>${esc(l.name)}${l.desc ? ` <span>${esc(l.desc)}</span>` : ''}</h4><div class="row">${D.services.filter((s) => s.lane === l.name).map(card).join('')}</div></div>`).join('');
  return `<section class="frame"><div class="banner"><b>${esc(D.title)}</b><span>End-to-end flow, left to right</span></div>
    <div class="frame-in"><div class="cols">${cols.join('<div class="arr">➜</div>')}</div>${extra}</div>
    <div class="legend"><span class="lg up"></span>feeds the selected service <span class="lg down"></span>fed by the selected service · hover or click a service</div></section>`;
}


// ---------- pipeline board (alternative home view) ----------
function pipeline() {
  const weight = (s) => s.endpoints.length + s.topicsOut.length + s.topicsIn.length + s.stores.length;
  const row = (s, hidden) => `<button class="vc prow${s.external ? ' ext' : ''}${hidden ? ' xtra' : ''}" data-repo="${esc(s.repo)}" data-lane="${esc(s.lane)}"${hidden ? ' hidden' : ''}><span class="vn">${esc(nm(s))}${s.descState === 'outdated' ? '<i class="dot" title="Description stale"></i>' : ''}</span><span class="pn">${s.endpoints.length ? `${s.endpoints.length} API` : s.stores.length ? `${s.stores.length} DB` : s.external ? 'ext' : '—'}</span></button>`;
  const LIM = 5;
  const col = (l, i) => {
    const items = D.services.filter((s) => s.lane === l.name).sort((a, b) => weight(b) - weight(a));
    const more = items.length - LIM;
    return `<div class="pstage c${laneIdx[l.name]}" data-lane="${esc(l.name)}"><div class="ph"><b>${i + 1} · ${esc(l.name)}</b><small>${items.length} service${items.length === 1 ? '' : 's'}</small></div><div class="pb2">${items.map((s, k) => row(s, k >= LIM)).join('')}${more > 0 ? `<button class="pmore" data-more="${more}">+ ${more} more</button>` : ''}</div></div>`;
  };
  const flow = flowLanes.map(col).join('<div class="parr">➜</div>');
  const extra = otherLanes.map((l, i) => `<div class="extra c${laneIdx[l.name]}" data-lane="${esc(l.name)}"><h4>${esc(l.name)}${l.desc ? ` <span>${esc(l.desc)}</span>` : ''}</h4><div class="row">${D.services.filter((s) => s.lane === l.name).map(card).join('')}</div></div>`).join('');
  const recent = REAL.filter((s) => s.commitDate).sort((a, b) => String(b.commitDate).localeCompare(String(a.commitDate))).slice(0, 6);
  const stale = REAL.filter((s) => s.descState === 'outdated');
  const noEp = REAL.filter((s) => !s.endpoints.length && !s.external).length;
  const quiet = D.topics.filter((t) => !(t.consumers || []).length && !(t.publishers || []).length).length;
  const top = [...REAL].sort((a, b) => weight(b) - weight(a))[0];
  const li = (dot, html, go) => `<div class="pli">${dot ? '<i class="dot"></i>' : '<i class="dot ok"></i>'}${html}${go ? `<a class="go" href="${go}">Open</a>` : ''}</div>`;
  return `<section class="pipeview"><div class="pipe">${flow}</div>${extra}<div class="ptwo"><div class="pcard"><h5>Recently changed</h5>${recent.map((s) => `<a class="pli" href="#/svc/${enc(s.repo)}"><b>${esc(nm(s))}</b><small>${esc(s.commitDate)}</small></a>`).join('') || '<p class="empty">No commit dates.</p>'}</div>
    <div class="pcard"><h5>Worth a look</h5>${stale.length ? li(1, `${stale.length} description${stale.length > 1 ? 's' : ''} out of date: ${stale.map((s) => esc(nm(s))).join(', ')}`) : li(0, 'All descriptions are up to date')}${noEp ? li(1, `${noEp} services expose no endpoints`) : ''}${top ? li(0, `Most connected: <b>${esc(nm(top))}</b> (${weight(top)})`, `#/svc/${enc(top.repo)}`) : ''}</div></div></section>`;
}

// ---------- bottom tabs ----------
function directory() {
  return `<div class="tools" data-table="#dir"><input data-f="q" type="search" placeholder="Filter services…">
    <select data-f="lane"><option value="">All stages</option>${D.lanes.map((l) => `<option>${esc(l.name)}</option>`).join('')}</select>
    <select data-f="has"><option value="">Any content</option><option value="ep">Has API endpoints</option><option value="tp">Uses Pub/Sub topics</option><option value="st">Has data stores</option></select>
    ${wfSelect()}
    <select data-f="sort"><option value="name:asc">Sort: name A–Z</option><option value="name:desc">Name Z–A</option><option value="ep:desc">Most endpoints</option><option value="tp:desc">Most topics</option></select>
    <span class="muted" data-f="count"></span></div>
    <table id="dir"><thead><tr><th>Service</th><th>Stage</th><th>What it does</th><th>API</th><th>Topics</th><th>DB</th></tr></thead><tbody>${D.services
      .map((s) => `<tr data-name="${esc(s.search)}" data-lane="${esc(s.lane)}" data-ep="${s.endpoints.length}" data-tp="${s.topicsOut.length + s.topicsIn.length}" data-st="${s.stores.length}" data-wf="${esc(s.wfKey || '')}"><td><a href="#/svc/${enc(s.repo)}">${esc(s.repo)}</a></td><td>${esc(s.lane)}</td><td>${esc(short(s.purpose, 110))}</td><td>${s.endpoints.length}</td><td>${s.topicsOut.length + s.topicsIn.length}</td><td>${s.stores.length}</td></tr>`)
      .join('')}</tbody></table>`;
}
function topics() {
  const uniq = (a) => [...new Set(a)].sort();
  const opt = (arr, label) => `<option value="">${label}</option>${arr.map((x) => `<option>${esc(x)}</option>`).join('')}`;
  const pipe = (a) => `|${a.join('|')}|`;
  return `<div class="tools" data-table="#tt"><input data-f="q" type="search" placeholder="Filter by topic name…">
    <select data-f="pub">${opt(uniq(D.topics.flatMap((t) => t.pubs)), 'Any publisher / owner')}</select>
    <select data-f="sub">${opt(uniq(D.topics.flatMap((t) => t.subs)), 'Any consumer')}</select>
    <select data-f="scope" aria-label="Topic type"><option value="">Internal &amp; external</option><option value="internal">Internal only</option><option value="inbound">From external (inbound)</option><option value="outbound">To external (outbound)</option></select>
    <select data-f="has"><option value="">All topics</option><option value="nosub">No consumer detected</option><option value="nopub">No publisher detected</option><option value="both">Has publisher and consumer</option></select>
    <select data-f="sort"><option value="name:asc">Sort: name A–Z</option><option value="name:desc">Name Z–A</option><option value="ns:desc">Most consumers</option><option value="np:desc">Most publishers</option></select>
    <span class="muted" data-f="count"></span></div>
    <table id="tt"><thead><tr><th>Topic</th><th>Type</th><th>Cloud console</th><th>Publisher / owner</th><th>Consumers</th></tr></thead><tbody>${D.topics
      .map((t) => `<tr data-name="${esc(t.name.toLowerCase())}" data-pubs="${esc(pipe(t.pubs))}" data-subs="${esc(pipe(t.subs))}" data-np="${t.pubs.length}" data-ns="${t.subs.length}" data-scope="${t.scope.kind}"><td>${t.proto ? `<a href="${esc(t.proto)}" target="_blank" rel="noopener" title="Open the .proto definition on GitHub"><code>${esc(t.name)}</code> ↗</a>` : `<a href="#/topic/${enc(t.name)}"><code>${esc(t.name)}</code></a>`}</td><td>${scopeBadge(t.scope)}</td><td>${consoleLinks(t)}</td><td>${t.pubs.map(svcLink).join(' ') || '—'}</td><td>${t.subs.map(svcLink).join(' ') || '—'}</td></tr>`)
      .join('')}</tbody></table>`;
}
function stores() {
  const types = [...new Set(D.stores.map((s) => s.type))].sort();
  const users = [...new Set(D.stores.flatMap((s) => s.owners))].sort();
  return `<div class="tools" data-table="#st"><input data-f="q" type="search" placeholder="Filter by name…">
    <select data-f="type"><option value="">Any type</option>${types.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
    <select data-f="by"><option value="">Used by anyone</option>${users.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
    <select data-f="sort"><option value="name:asc">Sort: name A–Z</option><option value="type:asc">Type</option><option value="ns:desc">Most users</option></select>
    <span class="muted" data-f="count"></span></div>
    <table id="st"><thead><tr><th>Name</th><th>Type</th><th>Used by</th></tr></thead><tbody>${D.stores
      .map((s) => `<tr data-name="${esc(s.name.toLowerCase())}" data-type="${esc(s.type)}" data-owners="${esc(`|${s.owners.join('|')}|`)}" data-ns="${s.owners.length}"><td>${esc(s.name)}${s.note ? ` <code>${esc(s.note)}</code>` : ''}${s.inferred ? ' <span class="badge mute">inferred</span>' : ''}</td><td>${esc(s.type)}</td><td>${s.owners.map(svcLink).join(' ')}${s.via ? `<br><span class="muted">indexed via</span> ${svcLink(s.via)}` : s.provider ? `<br><span class="muted">cluster provisioned by</span> ${svcLink(s.provider)}` : ''}</td></tr>`)
      .join('')}</tbody></table>`;
}
const skillInfo = (H, cmd) => {
  const st = (title, inner) => `<li><b>${title}</b>${inner}</li>`;
  return `<ol class="steps-help">
    ${st('Check prerequisites', '<p>Node.js 20+, <code>git</code>, <code>tar</code>, GitHub CLI (<code>gh</code> 2.90+) logged in with read access to the repos you want documented.</p>' + cmd('node --version\ngh auth login\ngh auth status'))}
    ${st('Install the skill (once)', '<p>No copying of files. Installs for GitHub Copilot, and works for other agents via <code>--agent</code>:</p>' + cmd('gh skill install ravichow/architecture-hub-skill architecture-hub'))}
    ${st('Generate the hub', '<p>Create an empty folder, start Copilot CLI in it and say (replace the org and the repo-name term):</p>' + cmd('Set up an architecture hub for GitHub org <org> with repos containing <term>') + '<p>Copilot creates the config, extracts the latest default branch of every non-archived matching repo and renders <code>output/index.html</code>.</p>')}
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
  return `<p class="lead">This page is a snapshot (generated ${esc(H.generated)}), rebuilt from the latest <code>main</code> of every non-archived repo in <b>${esc(H.org)}</b> that matches the config.</p>
    ${section('Easiest: ask Copilot', null, `<p>In a Copilot CLI session with the <code>architecture-hub</code> skill installed, say:</p>${cmd('Regenerate the architecture hub')}`, true)}
    ${section('Commands (terminal)', null, body('Normal refresh: only repos whose main changed are re-extracted.', base) + body('Full refresh: re-extract every repo (about 25 seconds).', `${base} --full`) + body('Only some repos:', `${base} --repos repo-a,repo-b`) + body('Check what is stale without changing anything:', `${base} --check`) + body('Re-render from existing data (no GitHub calls):', `${base} --render-only`), true)}
    ${section('Requirements', null, '<ul><li>Node.js 20 or newer. No npm install.</li><li>GitHub CLI (<code>gh</code>) logged in with access to the org: <code>gh auth status</code>.</li></ul>', false)}
    ${section('What "Stale since" means', null, '<p>The repo\'s <code>main</code> changed after its description was written. Facts (endpoints, topics, stores) are always fresh; only the short text is old. Ask Copilot to "refresh the pending descriptions" to clear it.</p>', false)}
    ${section('Set up for another team: step by step', null, skillInfo(H, cmd), true)}`;
}
const TABS = [['dir', `Service directory`, REAL.length, directory], ['topics', 'Pub/Sub topics', D.topics.length, topics], ['stores', 'Data stores', D.stores.length, stores], ['help', 'How to refresh', null, help]];

// ---------- side panel ----------
const kv = (s) => `<dl class="kv"><dt>Stack</dt><dd>${s.stack.length ? s.stack.map(esc).join(', ') : '—'}</dd>
  <dt>Deployment</dt><dd>${s.deploy.length ? s.deploy.map((c) => `${esc(c.name)} <span class="muted">(${esc(c.type)})</span>`).join(', ') : '—'}</dd>
  <dt>Container</dt><dd>${s.hasDockerfile ? 'Dockerfile present' : '—'}</dd>
  <dt>Owner</dt><dd>${s.owner ? esc(s.owner) : '—'}</dd>
  <dt>Source</dt><dd><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.fullName)}</a><br><code>${esc(s.branch)}@${esc(s.sha)}</code> · ${esc(s.commitDate)}</dd></dl>`;
function pane(s, tab) {
  if (tab === 'overview') {
    const resp = s.resp.length ? `<ul>${s.resp.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
    const what = resp || s.notes ? `${resp}${s.notes ? `<p class="muted">${esc(s.notes)}</p>` : ''}` : '<p class="empty">No detailed description yet. Ask Copilot to refresh descriptions for this hub.</p>';
    return `${section('What it does', null, what, true)}${s.sequences?.length ? section('Main sequences', plural(s.sequences.length, 'flow'), seqSec(s), true) : ''}${s.workflows?.length ? section('CI workflows', null, wfSec(s), false) : ''}${s.roles?.length ? section('Access roles', null, rolesSec(s), true) : ''}${s.external ? '' : section('Repository activity', null, activity(s), true)}${section('Tech, deployment & source', null, kv(s), false)}`;
  }
  if (tab === 'flow') {
    const n = s.topicsOut.length + s.topicsIn.length;
    const filter = n > 12 ? '<div class="tools"><input data-chipfilter="#tp" type="search" placeholder="Filter this service\'s topics…"></div>' : '';
    return `${section('Architecture diagram', null, `<p class="muted">Click a service to open it. Scroll sideways or down for more. <span class="hd-legend"><i class="http"></i>HTTP call<i class="topic"></i>Pub/Sub topic</span> <button class="btn vh-diag enl" data-diagram="${esc(s.repo)}" title="Open the diagram large with zoom">⤢ Enlarge diagram</button></p><div class="inl-dg">${window.HubDiagram.build(D, s.repo)}</div>`, true)}${section('Receives from', s.upstream.length, chips(s.upstream, svcLink), false)}${section('Sends to', s.downstream.length, chips(s.downstream, svcLink), false)}
      ${section('Pub/Sub topics', plural(n, 'topic'), `${filter}${topicLegend}<div id="tp"><h4 class="muted">Publishes / owns (${s.topicsOut.length})</h4>${chips(s.topicsOut, topicLink)}<h4 class="muted">Consumes (${s.topicsIn.length})</h4>${chips(s.topicsIn, topicLink)}</div>`, n > 0 && n <= 12)}
      ${section('How it connects', `${s.relsOut.length} out · ${s.relsIn.length} in`, relSection(s), true)}`;
  }
  if (tab === 'data') {
    const list = s.stores.length
      ? `<ul>${s.stores.map((x) => `<li>${esc(x.name)} <span class="muted">· ${esc(x.type)}${x.note ? ` · <code>${esc(x.note)}</code>` : ''}</span>${x.via ? ` <span class="muted">· indexed via</span> ${svcLink(x.via)}` : x.provider ? ` <span class="muted">· cluster provisioned by</span> ${svcLink(x.provider)}` : ''}${x.inferred ? ' <span class="badge mute" title="Inferred because the service description mentions Elasticsearch">inferred</span>' : ''}</li>`).join('')}</ul>`
      : '<p class="empty">None detected.</p>';
    const el = s.elastic.length
      ? section('Elastic Cloud environments', plural(s.elastic.length, 'environment'),
        `${s.elastic.map((e) => `<div class="env"><span class="m">${esc(e.env)}</span> ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener"><code>${esc(e.url)}</code></a>` : '—'}<br><span class="muted">cluster <code>${esc(e.cluster)}</code> · project <code>${esc(e.project)}</code></span></div>`).join('')}
         <p class="muted">URLs are derived from the Terraform <code>cluster_name</code> and <code>region</code>. The live endpoint is a Terraform output, so confirm it in the Elastic Cloud console. Only dev and prod exist in this repo.</p>`, true)
      : '';
    return `${section('Data stores', s.stores.length, list, true)}${el}`;
  }
  const grpc = s.grpc.length ? section('gRPC services', s.grpc.length, s.grpc.map((g) => `<p><b>${esc(g.name)}</b><br><span class="muted">${g.rpcs.map(esc).join(', ')}</span></p>`).join(''), false) : '';
  return `${section('REST endpoints', s.endpoints.length, s.endpoints.length ? epTable(s) : '<p class="empty">None detected.</p>', s.endpoints.length > 0 && s.endpoints.length <= 8)}${grpc}`;
}
let cur = null;
const SOLO = /[?&]solo=1/.test(location.search);
if (SOLO) document.body.classList.add('solo');
const winBtns = (id, kind = 'svc') => `<div class="wbtns">${SOLO ? '' : `<a class="wb" href="${esc(location.pathname)}?solo=1#/${kind}/${encodeURIComponent(id)}" target="_blank" rel="noopener" title="Open in a new tab" aria-label="Open in new tab">↗</a><button class="wb" data-close title="Back to the map" aria-label="Close">×</button>`}</div>`;
const lockScroll = (on) => document.documentElement.classList.toggle('lock', on && !SOLO);
function openService(name, tab = 'overview', focus = '') {
  const s = svcByName[name];
  if (!s) return;
  const cur0 = cur;
  cur = { name, tab };
  const nt = s.topicsOut.length + s.topicsIn.length;
  const tabs = [['overview', 'Overview', null], ['flow', 'Flow', s.upstream.length + s.downstream.length + nt], ['data', 'Data', s.stores.length + s.elastic.length], ['api', 'API', s.endpoints.length + s.grpc.length]];
  const badges = [
    s.descState === 'outdated' ? `<span class="badge warn" title="main changed after the description was written">Stale since ${esc(s.commitDate)}</span>` : '',
    s.descState === 'missing' ? '<span class="badge mute">auto summary</span>' : '',
  ].join(' ');
  const box = (t, items) => `<div class="mbox"><h5>${t}</h5>${items.length ? chips(items, svcLink) : '<span class="empty">—</span>'}</div>`;
  const stat = (n, label, tab, focus) => `<button class="hstat${n ? '' : ' zero'}" data-ptab="${tab}" data-focus="${focus}"><b>${n}</b><span>${label}</span></button>`;
  const prev = cur0?.name === name ? $('#view').scrollTop : 0;
  $('#panel').innerHTML = `<div class="pscroll"><div class="ph hero"><div class="hrow"><span class="lane-chip">${esc(s.lane)}</span>${badges}</div>
    <h3>${esc(nm(s))}</h3>${nm(s) !== s.repo ? `<div class="repo-name">${esc(s.repo)}</div>` : ''}
    <p class="lead">${esc(s.purpose || 'No description available.')}</p>
    <div class="hstats">${stat(s.endpoints.length + s.grpc.length, 'API endpoints', 'api', 'REST endpoints')}${stat(nt, 'Pub/Sub topics', 'flow', 'Pub/Sub topics')}${stat(s.stores.length + s.elastic.length, 'Data stores', 'data', 'Data stores')}${stat(s.upstream.length, 'Receives from', 'flow', 'Receives from')}${stat(s.downstream.length, 'Sends to', 'flow', 'Sends to')}</div>
    <div class="hact"><button class="btn vh-diag" data-diagram="${esc(s.repo)}">◈ Full-screen diagram</button>${s.external ? '' : ghLink(s)}${(s.stack || []).slice(0, 4).map((x) => `<span class="tech">${esc(x)}</span>`).join('')}</div></div>
    <div class="pbar"><span class="pname">${esc(nm(s))}</span><div class="ptabs">${tabs.map(([k, l, c]) => `<button data-ptab="${k}" class="${k === tab ? 'on' : ''}${c === 0 ? ' zero' : ''}">${l}${c == null ? '' : `<span>${c}</span>`}</button>`).join('')}</div>${winBtns(s.repo)}</div>
    <div class="svcgrid"><div class="pb">${pane(s, tab)}</div>${rail(s)}</div></div>`;
  const hh = $('#panel .hero').offsetHeight;
  $('#view').scrollTop = prev ? Math.min(prev, hh) : 0;
  if (focus) {
    const secs = $$('#panel .pb > details.sec');
    const hit = secs.find((d) => d.querySelector('summary')?.firstChild?.textContent.trim() === focus);
    if (hit) {
      secs.forEach((d) => { d.open = d === hit; });
      const v = $('#view');
      v.scrollTop += hit.getBoundingClientRect().top - v.getBoundingClientRect().top - ($('#panel .pbar')?.offsetHeight || 0) - 8;
    }
  }
  showPanel(); track('svc', name, nm(s));
  if (!SOLO) history.replaceState(null, '', `#/svc/${enc(name)}${tab === 'overview' ? '' : `/${tab}`}`);
  bindTools($('#panel'));
  mark(name);
}
function openTopic(name) {
  const t = topicByName[name];
  if (!t) return;
  cur = { topic: name };
  $('#panel').innerHTML = `<div class="pscroll"><div class="pbar"><span class="pname">Pub/Sub topic</span>${winBtns(t.name, 'topic')}</div><div class="ph"><h3 class="tname">${esc(t.name)}</h3><p>${scopeBadge(t.scope)}</p><p>Google Cloud console: ${consoleLinks(t)}</p></div>
    <div class="pb">${section('Publishers / owners', t.pubs.length, chips(t.pubs, svcLink), true)}${section('Consumers', t.subs.length, chips(t.subs, svcLink), true)}</div></div>`;
  showPanel(); track('topic', name, name); $('#view').scrollTop = 0;
  mark(null);
}
const showPanel = () => { $('#panel').classList.add('open'); document.body.classList.add('in-view'); };
function closePanel() { if (SOLO) return; $('#panel').classList.remove('open'); document.body.classList.remove('in-view'); cur = null; mark(null); syncChrome(); }
function openStore(key) {
  const st = D.stores.find((x) => `${x.type}:${x.name}` === key);
  if (!st) return;
  cur = { store: key };
  $('#panel').innerHTML = `<div class="pscroll"><div class="pbar"><span class="pname">Data store</span>${winBtns(key, 'store')}</div><div class="ph"><h3 class="tname">${esc(st.name)}</h3><p><span class="tech">${esc(st.type)}</span>${st.note ? ` <code>${esc(st.note)}</code>` : ''}</p></div>
    <div class="pb">${section('Used by', st.owners.length, chips(st.owners, svcLink), true)}</div></div>`;
  showPanel(); track('store', key, st.name); $('#view').scrollTop = 0;
  mark(null);
}
const rail = (s) => {
  const side = (title, arr) => `<h4>${title} · ${arr.length}</h4>${arr.length ? arr.slice(0, 12).map((r) => `<a class="rl" href="#/svc/${enc(r)}"><span>${esc(r)}</span></a>`).join('') + (arr.length > 12 ? `<span class="rl muted">+${arr.length - 12} more (Flow tab)</span>` : '') : '<span class="rl muted">none</span>'}`;
  return `<aside class="rail">${side('Receives from', s.upstream)}${side('Sends to', s.downstream)}<h4>Data stores · ${s.stores.length}</h4>${s.stores.slice(0, 8).map((x) => `<a class="rl" href="#/store/${enc(`${x.type}:${x.name}`)}"><span>${esc(x.name)}</span><small>${esc(x.type)}</small></a>`).join('') || '<span class="rl muted">none</span>'}<h4>Jump to</h4>${['overview', 'flow', 'data', 'api'].map((k) => `<button class="rl lnk" data-ptab="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}${s.external ? '' : `<h4>Repo</h4><a class="rl" href="${esc(s.url)}" target="_blank" rel="noopener"><span>GitHub ↗</span></a>`}</aside>`;
};

// highlight related services on the blueprint
function mark(sel) {
  const s = sel && svcByName[sel];
  $$('.vc').forEach((c) => {
    c.classList.toggle('sel', c.dataset.repo === sel);
    c.classList.toggle('up', !!s && s.upstream.includes(c.dataset.repo));
    c.classList.toggle('down', !!s && s.downstream.includes(c.dataset.repo));
  });
}
const hover = (repo) => {
  if (cur?.name) return;
  drawEdges(repo);
  const s = repo && svcByName[repo];
  const rel = s ? new Set([repo, ...s.upstream, ...s.downstream]) : null;
  $$('.vc').forEach((c) => {
    c.classList.toggle('dim', !!rel && !rel.has(c.dataset.repo));
    c.classList.toggle('up', !!s && s.upstream.includes(c.dataset.repo));
    c.classList.toggle('down', !!s && s.downstream.includes(c.dataset.repo));
  });
};

// ---------- filters ----------
function bindTools(root) {
  $$('.tools', root).forEach((bar) => {
    if (!bar.dataset.table) return;
    const val = (k) => bar.querySelector(`[data-f="${k}"]`)?.value || '';
    const tbl = $(bar.dataset.table, root);
    const cmp = (k, a, b) => { const x = a.dataset[k] ?? '', y = b.dataset[k] ?? ''; return Number.isNaN(Number(x)) || Number.isNaN(Number(y)) ? String(x).localeCompare(y) : Number(x) - Number(y); };
    const run = () => {
      const q = val('q').trim().toLowerCase(), has = val('has');
      const body = tbl.tBodies[0], rows = [...body.rows];
      let shown = 0;
      for (const r of rows) {
        const d = r.dataset;
        const hasOk = !has || (['ep', 'tp', 'st'].includes(has) ? d[has] !== '0' : has === 'nosub' ? d.ns === '0' : has === 'nopub' ? d.np === '0' : d.ns !== '0' && d.np !== '0');
        const ok = (!q || d.name.includes(q)) && hasOk && (!val('wf') || (d.wf || '').includes(`|${val('wf')}|`)) && (!val('lane') || d.lane === val('lane')) && (!val('pub') || (d.pubs || '').includes(`|${val('pub')}|`)) && (!val('sub') || (d.subs || '').includes(`|${val('sub')}|`))
          && (!val('scope') || d.scope === val('scope')) && (!val('type') || d.type === val('type')) && (!val('by') || (d.owners || '').includes(`|${val('by')}|`)) && (!val('method') || d.m === val('method'));
        r.hidden = !ok; if (ok) shown++;
      }
      const [k, dir] = (val('sort') || '').split(':');
      if (k) { rows.sort((a, b) => cmp(k, a, b)); if (dir === 'desc') rows.reverse(); rows.forEach((r) => body.appendChild(r)); }
      const c = bar.querySelector('[data-f="count"]');
      if (c) c.textContent = `${shown} of ${rows.length}`;
    };
    bar.addEventListener('input', run);
    bar.addEventListener('change', run);
    run();
  });
  $$('input[data-chipfilter]', root).forEach((inp) => inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    $$(`${inp.dataset.chipfilter} .chip`, root).forEach((c) => { c.hidden = !!q && !c.textContent.toLowerCase().includes(q); });
  }));
}

// ---------- page ----------
const total = (f) => REAL.reduce((n, s) => n + f(s), 0);
$('#main').innerHTML = `
  <h2>${esc(D.title)}</h2>
  <p class="lead">${REAL.length} active services. Click one to see what it does and how it connects.</p>
  <div class="stats"><div class="stat"><b>${REAL.length}</b><span>services</span></div><a class="stat" href="#tabs" data-goto="topics"><b>${D.topics.length}</b><span>Pub/Sub topics ↓</span></a><a class="stat" href="#tabs" data-goto="stores"><b>${D.stores.length}</b><span>data stores ↓</span></a><div class="stat"><b>${total((s) => s.endpoints.length)}</b><span>API endpoints</span></div></div>
  <div class="searchbox"><input id="q" type="search" placeholder="Search any service, topic, endpoint, database…" aria-label="Search"><span id="qn" class="muted"></span></div>
  <div class="pills" id="pills"><button class="pill on" data-stage="">All ${REAL.length} services</button>${D.lanes.filter((l) => D.services.some((s) => s.lane === l.name)).map((l, i) => `<button class="pill" data-stage="${esc(l.name)}">${i + 1} · ${esc(l.name)}</button>`).join('')}</div>
  <div class="vtoggle" id="vtoggle"><button data-hv="pipe">Pipeline board</button><button data-hv="map">Colored map</button></div>
  <div id="hv-map">${blueprint()}</div><div id="hv-pipe" hidden>${pipeline()}</div>
  <div class="tabs" id="tabs">${TABS.map(([k, l, c], i) => `<button data-tab="${k}" class="${i ? '' : 'on'}">${l}${c == null ? '' : `<span>${c}</span>`}</button>`).join('')}</div>
  ${TABS.map(([k, , , fn], i) => `<div class="tabpane" id="tab-${k}"${i ? ' hidden' : ''}>${fn()}</div>`).join('')}`;
bindTools($('#main'));

const applyFilter = () => {
  const q = $('#q').value.trim().toLowerCase(), stage = $('#pills .on').dataset.stage;
  let n = 0;
  $$('.vc').forEach((c) => {
    const s = svcByName[c.dataset.repo];
    const ok = (!q || s.search.includes(q)) && (!stage || s.lane === stage);
    c.classList.toggle('off', !ok);
    if (c.classList.contains('xtra')) c.hidden = !(q || stage) && c.parentNode.querySelector('.pmore')?.dataset.open !== '1' ? true : !ok && !!(q || stage);
    if (ok && c.closest('#hv-map, #hv-pipe')?.id === (localStorage.getItem('hub-home') === 'map' ? 'hv-map' : 'hv-pipe')) n++;
  });
  $$('.col,.extra').forEach((c) => c.classList.toggle('off', !!stage && c.dataset.lane !== stage));
  $('#qn').textContent = q || stage ? `${n} match` : '';
  return n;
};
const setHV = (v) => { localStorage.setItem('hub-home', v); $('#hv-map').hidden = v !== 'map'; $('#hv-pipe').hidden = v !== 'pipe'; $$('#vtoggle button').forEach((b) => b.classList.toggle('on', b.dataset.hv === v)); };
setHV(localStorage.getItem('hub-home') === 'map' ? 'map' : 'pipe');
$('#vtoggle').addEventListener('click', (e) => { const b = e.target.closest('[data-hv]'); if (b) setHV(b.dataset.hv); });
$('#hv-pipe').addEventListener('click', toggleMore);
$('#hv-map').addEventListener('click', toggleMore);
function toggleMore(e) { const m = e.target.closest('.pmore'); if (!m) return; const open = m.dataset.open !== '1'; m.dataset.open = open ? '1' : ''; $$('.xtra', m.parentNode).forEach((x) => { x.hidden = !open; }); m.textContent = open ? 'Show less' : `+ ${m.dataset.more} more`; }
$('#q').addEventListener('input', applyFilter);
$('#q').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const hit = $$('.vc:not(.off)');
  if (hit.length === 1) location.hash = `#/svc/${enc(hit[0].dataset.repo)}`;
});
$('#pills').addEventListener('click', (e) => {
  const b = e.target.closest('.pill');
  if (!b) return;
  $$('#pills .pill').forEach((x) => x.classList.toggle('on', x === b));
  applyFilter();
});
$('#main').addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (!g) return;
  e.preventDefault();
  $(`#tabs [data-tab="${g.dataset.goto}"]`).click();
  $('#tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $$('.tabpane').forEach((p) => { p.hidden = p.id !== `tab-${b.dataset.tab}`; });
});
document.addEventListener('click', (e) => {
  const cp = e.target.closest('.copy');
  if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); cp.textContent = 'Copied'; setTimeout(() => (cp.textContent = 'Copy'), 1200); return; }
  if (e.target.closest('[data-close]')) { history.replaceState(null, '', location.pathname); closePanel(); return; }
  if (e.target.closest('.pal-x')) { palClose(); return; }
  const v = e.target.closest('.vc');
  if (v) { location.hash = `#/svc/${enc(v.dataset.repo)}`; return; }
  const dn = e.target.closest('.inl-dg g.n[data-repo]');
  if (dn) { location.hash = `#/svc/${enc(dn.dataset.repo)}`; return; }
  const na = e.target.closest('[data-navall]');
  if (na) { const open = na.dataset.navall === 'open'; $$('#nav details.ngrp').forEach((d) => { d.open = open; }); return; }
  const nv = e.target.closest('[data-nav]');
  if (nv) { navMode = nv.dataset.nav; navQ = ''; buildNav(); return; }
  const xt = e.target.closest('[data-xtab]');
  if (xt) {
    const t = openTabs.splice(Number(xt.dataset.xtab), 1)[0], h = here();
    if (h && h[0] === t.kind && h[1] === t.id) { const n = openTabs[Math.min(Number(xt.dataset.xtab), openTabs.length - 1)]; location.hash = n ? KEY[n.kind](n.id) : '#/'; if (!n) history.replaceState(null, '', location.pathname); }
    syncChrome(); return;
  }
  const pt = e.target.closest('[data-ptab]');
  if (pt && cur?.name) openService(cur.name, pt.dataset.ptab, pt.dataset.focus || '');
});
document.addEventListener('mouseover', (e) => { const c = e.target.closest('.vc'); if (c) hover(c.dataset.repo); });
document.addEventListener('mouseout', (e) => { if (e.target.closest('.vc')) hover(null); });
function route() {
  const [, view, ...rest] = decodeURIComponent(location.hash.slice(1) || '/').split('/');
  const arg = rest.join('/');
  if (view === 'svc' && svcByName[rest[0]]) openService(rest[0], ['overview', 'flow', 'data', 'api'].includes(rest[1]) ? rest[1] : 'overview');
  else if (view === 'topic' && topicByName[arg]) openTopic(arg);
  else if (view === 'store' && D.stores.some((x) => `${x.type}:${x.name}` === arg)) openStore(arg);
  else closePanel();
  syncChrome();
}
addEventListener('hashchange', route);
$('#home').addEventListener('click', (e) => {
  e.preventDefault();
  history.replaceState(null, '', location.pathname);
  closePanel();
  $('#q').value = '';
  $('#pills .pill').click();
  $('#tabs button').click();
  $('#view').scrollTop = 0;
});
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

// ---------- workbench chrome ----------
const KEY = { svc: (n) => `#/svc/${enc(n)}`, topic: (n) => `#/topic/${enc(n)}`, store: (n) => `#/store/${enc(n)}` };
const openTabs = [];
let recent = [];
try { recent = JSON.parse(localStorage.getItem('hub-recent') || '[]'); } catch {}
function track(kind, id, label) {
  if (!openTabs.some((t) => t.kind === kind && t.id === id)) { openTabs.push({ kind, id, label }); if (openTabs.length > 8) openTabs.shift(); }
  recent = [{ kind, id, label }, ...recent.filter((r) => !(r.kind === kind && r.id === id))].slice(0, 5);
  try { localStorage.setItem('hub-recent', JSON.stringify(recent)); } catch {}
}
const here = () => (cur?.name ? ['svc', cur.name] : cur?.topic ? ['topic', cur.topic] : cur?.store ? ['store', cur.store] : null);
let navMode = 'svc', navQ = '';
let navOpen = new Set();
try { navOpen = new Set(JSON.parse(localStorage.getItem('hub-nav-open') || 'null') || []); } catch {}
const NAV_INIT = !localStorage.getItem('hub-nav-open');
const saveOpen = () => { try { localStorage.setItem('hub-nav-open', JSON.stringify([...navOpen])); } catch {} };
function navList() {
  const h = here(), on = (k, id) => (h && h[0] === k && h[1] === id ? ' on' : '');
  const q = navQ.trim().toLowerCase();
  const li = (k, id, label, meta = '') => `<a class="ni${on(k, id)}" href="${KEY[k](id)}" title="${esc(label)}"><span>${esc(label)}</span>${meta ? `<small>${esc(meta)}</small>` : ''}</a>`;
  const grp = (id, title, items, force) => `<details class="ngrp" data-g="${esc(`${navMode}:${id}`)}"${force || q || navOpen.has(`${navMode}:${id}`) ? ' open' : ''}><summary>${esc(title)}<span>${items.length}</span></summary>${items.join('')}</details>`;
  let groups = [];
  if (navMode === 'svc') {
    const curLane = h && h[0] === 'svc' ? svcByName[h[1]]?.lane : null;
    groups = [...flowLanes, ...otherLanes].map((l) => {
      const items = D.services.filter((s) => s.lane === l.name && (!q || s.search.includes(q)));
      return items.length ? grp(l.name, l.name, items.map((s) => li('svc', s.repo, nm(s).replace(/ \(.*\)$/, ''), s.endpoints.length ? String(s.endpoints.length) : '')), l.name === curLane) : '';
    });
  } else if (navMode === 'topic') {
    const kinds = [['internal', 'Internal topics'], ['inbound', 'From external systems'], ['outbound', 'To external systems']];
    groups = kinds.map(([k, label]) => { const items = D.topics.filter((t) => t.scope.kind === k && (!q || t.name.toLowerCase().includes(q))); return items.length ? grp(k, label, items.map((t) => li('topic', t.name, t.name, `${t.pubs.length}→${t.subs.length}`)), h?.[0] === 'topic' && D.topics.find((t) => t.name === h[1])?.scope.kind === k) : ''; });
  } else {
    const types = [...new Set(D.stores.map((x) => x.type))].sort();
    groups = types.map((ty) => { const items = D.stores.filter((x) => x.type === ty && (!q || x.name.toLowerCase().includes(q))); return items.length ? grp(ty, ty, items.map((x) => li('store', `${x.type}:${x.name}`, x.name)), h?.[0] === 'store' && h[1].startsWith(`${ty}:`)) : ''; });
  }
  const rec = !q && recent.length ? `<details class="ngrp" data-g="recent"${navOpen.has('recent') || NAV_INIT ? ' open' : ''}><summary>Recent<span>${recent.length}</span></summary>${recent.map((r) => li(r.kind, r.id, r.label)).join('')}</details>` : '';
  const all = `<div class="nact"><button data-navall="open">Expand all</button><button data-navall="close">Collapse all</button></div>`;
  return `${all}${rec}${groups.join('') || '<p class="empty">No match.</p>'}`;
}
function buildNav() {
  if (!$('#nq')) {
    $('#nav').innerHTML = `<div class="nchips"></div><input id="nq" type="search" placeholder="Filter this list…" aria-label="Filter navigation" autocomplete="off"><div class="nlist"></div>`;
  }
  $('#nav .nchips').innerHTML = [['svc', 'Services', REAL.length], ['topic', 'Topics', D.topics.length], ['store', 'Stores', D.stores.length]].map(([k, l, c]) => `<button data-nav="${k}" class="${navMode === k ? 'on' : ''}">${l}<span>${c}</span></button>`).join('');
  if ($('#nq').value !== navQ) $('#nq').value = navQ;
  const list = $('#nav .nlist'), top = list.scrollTop;
  list.innerHTML = navList();
  list.scrollTop = top;
  $('#nav .ni.on')?.scrollIntoView({ block: 'nearest' });
}
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d.matches?.('details.ngrp') || navQ.trim()) return;
  navOpen[d.open ? 'add' : 'delete'](d.dataset.g); saveOpen();
}, true);
function buildTabs() {
  const h = here();
  $('#tabsbar').innerHTML = `<a class="tb home${h ? '' : ' on'}" href="#/">◈ Map</a>${openTabs.map((t, i) => `<span class="tb${h && h[0] === t.kind && h[1] === t.id ? ' on' : ''}"><a href="${KEY[t.kind](t.id)}" title="${esc(t.label)}">${esc(t.label.replace(/ \(.*\)$/, ''))}</a><button data-xtab="${i}" aria-label="Close tab">×</button></span>`).join('')}`;
}
function syncChrome() { const h = here(); if (h && h[0] !== 'svc' && navMode === 'svc') navMode = h[0]; if (h && h[0] === 'svc') navMode = 'svc'; buildNav(); buildTabs(); }
document.addEventListener('input', (e) => { if (e.target.id === 'nq') { navQ = e.target.value; $('#nav .nlist').innerHTML = navList(); } });

// ---------- command palette ----------
const PAL = [
  ...REAL.map((s) => ({ g: 'Services', t: nm(s), sub: s.lane, k: s.search, href: KEY.svc(s.repo) })),
  ...D.topics.map((t) => ({ g: 'Topics', t: t.name, sub: `${t.pubs.length} pub · ${t.subs.length} sub`, k: t.name.toLowerCase(), href: KEY.topic(t.name) })),
  ...D.stores.map((x) => ({ g: 'Data stores', t: x.name, sub: x.type, k: `${x.name} ${x.type}`.toLowerCase(), href: KEY.store(`${x.type}:${x.name}`) })),
  ...REAL.flatMap((s) => s.endpoints.map((e) => ({ g: 'Endpoints', t: `${e.m} ${e.p}`, sub: s.repo, k: `${e.m} ${e.p} ${s.repo}`.toLowerCase(), href: `${KEY.svc(s.repo)}/api` }))),
];
let palSel = 0, palHits = [];
function palRender() {
  const q = $('#palq').value.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const score = (x) => (terms.every((w) => x.k.includes(w)) ? (x.t.toLowerCase().startsWith(q) ? 0 : x.t.toLowerCase().includes(q) ? 1 : 2) : 9);
  palHits = (terms.length ? PAL.map((x) => [score(x), x]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).map(([, x]) => x) : PAL.filter((x) => x.g === 'Services')).reduce((o, x) => { o.n[x.g] = (o.n[x.g] || 0) + 1; if (o.n[x.g] <= 6) o.r.push(x); return o; }, { n: {}, r: [] }).r;
  const order = ['Services', 'Topics', 'Data stores', 'Endpoints']; palHits.sort((x, y) => order.indexOf(x.g) - order.indexOf(y.g));
  palSel = Math.min(palSel, Math.max(0, palHits.length - 1));
  let last = '';
  $('#palout').innerHTML = palHits.map((x, i) => `${x.g !== last ? `<h6>${last = x.g}</h6>` : ''}<a class="it${i === palSel ? ' on' : ''}" href="${x.href}" data-i="${i}"><span class="ty">${esc(x.g.replace(/s$/, ''))}</span><span class="tt">${esc(x.t)}</span><small>${esc(x.sub)}</small></a>`).join('') || '<p class="empty">Nothing matches.</p>';
  $('#palout .on')?.scrollIntoView({ block: 'nearest' });
}
const palOpen = () => { $('#pal').hidden = false; $('#palq').value = ''; palSel = 0; palRender(); $('#palq').focus(); };
const palClose = () => { $('#pal').hidden = true; };
$('#cmdk').addEventListener('click', palOpen);
$('#pal').addEventListener('click', (e) => { if (e.target.id === 'pal' || e.target.closest('.it')) palClose(); });
$('#palq').addEventListener('input', () => { palSel = 0; palRender(); });
document.addEventListener('keydown', (e) => {
  const open = !$('#pal').hidden;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open ? palClose() : palOpen(); return; }
  if (e.key === '/' && !open && !/input|select|textarea/i.test(e.target.tagName)) { e.preventDefault(); palOpen(); return; }
  if (!open) return;
  if (e.key === 'Escape') palClose();
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palHits.length) % Math.max(1, palHits.length); palRender(); }
  else if (e.key === 'Enter' && palHits[palSel]) { location.hash = palHits[palSel].href; palClose(); }
});

// ---------- map: trace connections of the hovered service ----------
function drawEdges(repo) {
  const host = $('.frame-in'); if (!host) return;
  let svg = $('#edges', host);
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'edges'; host.prepend(svg); }
  svg.innerHTML = '';
  const s = repo && svcByName[repo]; if (!s) return;
  const hb = host.getBoundingClientRect(), box = (r) => { const c = $(`.vc[data-repo="${CSS.escape(r)}"]`); return c && c.offsetParent ? c.getBoundingClientRect() : null; };
  const me = box(repo); if (!me) return;
  const add = (from, to, cls) => {
    const a = box(from), b = box(to); if (!a || !b) return;
    const right = a.left + a.width / 2 < b.left + b.width / 2;
    const x1 = (right ? a.right : a.left) - hb.left, y1 = a.top + a.height / 2 - hb.top, x2 = (right ? b.left : b.right) - hb.left, y2 = b.top + b.height / 2 - hb.top;
    const dx = Math.max(40, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`); p.setAttribute('class', cls); svg.appendChild(p);
  };
  s.upstream.forEach((u) => add(u, repo, 'up'));
  s.downstream.forEach((d) => add(repo, d, 'down'));
}

buildNav(); buildTabs();
route();
})();
