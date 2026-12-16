// Per-service architecture popup. Inline SVG, no dependencies. window.HubDiagram.open(data, repo)
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const MAX = 8;
  // One icon and colour per store type so buckets, Datastore kinds and Firestore stay distinguishable.
  const KINDS = {
    storage_bucket: { label: 'Storage bucket', color: '#d97706', icon: '<ellipse cx="10" cy="5" rx="7" ry="2.5"/><path d="M3 5l2 11h10l2-11"/>' },
    'datastore kind': { label: 'Datastore kind', color: '#2a9d6f', icon: '<rect x="3" y="3" width="14" height="14" rx="2"/><path d="M3 8h14M3 13h14M8 3v14"/>' },
    datastore_index: { label: 'Datastore index', color: '#0f9d9a', icon: '<path d="M10 3v5M10 8L5 14M10 8l5 6"/><circle cx="10" cy="3" r="1.5"/><circle cx="5" cy="15" r="1.5"/><circle cx="15" cy="15" r="1.5"/>' },
    firestore_collection: { label: 'Firestore collection', color: '#7c3aed', icon: '<path d="M5 2h7l4 4v12H5z"/><path d="M12 2v4h4M8 10h6M8 14h6"/>' },
    firestore_database: { label: 'Firestore database', color: '#7c3aed', icon: '<path d="M5 2h7l4 4v12H5z"/><path d="M12 2v4h4M8 10h6M8 14h6"/>' },
    bigquery_dataset: { label: 'BigQuery dataset', color: '#2563eb', icon: '<path d="M10 2l7 4v8l-7 4-7-4V6z"/><path d="M10 10v8M3 6l7 4 7-4"/>' },
    sql_database_instance: { label: 'SQL database', color: '#0369a1', icon: '<ellipse cx="10" cy="5" rx="7" ry="2.5"/><path d="M3 5v10c0 1.5 3 2.5 7 2.5s7-1 7-2.5V5M3 10c0 1.5 3 2.5 7 2.5s7-1 7-2.5"/>' },
    redis_instance: { label: 'Redis cache', color: '#dc2626', icon: '<path d="M3 10l4-6 3 4 3-4 4 6-4 6H7z"/>' },
    spanner_instance: { label: 'Spanner', color: '#0891b2', icon: '<rect x="3" y="3" width="14" height="14" rx="3"/><path d="M3 10h14M10 3v14"/>' },
    elasticsearch: { label: 'Elasticsearch index', color: '#d6336c', icon: '<circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l5 5"/>' },
  };
  const kindOf = (t) => KINDS[t] || { label: t || 'Data store', color: '#64748b', icon: '<ellipse cx="10" cy="5" rx="7" ry="2.5"/><path d="M3 5v10c0 1.5 3 2.5 7 2.5s7-1 7-2.5V5"/>' };
  const iconSvg = (k, x, y, s = 1) => `<g transform="translate(${x},${y}) scale(${s})" fill="none" stroke="${k.color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${k.icon}</g>`;
  const W = 1020, NW = 210, NH = 44, GAP = 16, LX = 20, CX = 405, RX = 790;

  function neighbours(D, s) {
    const byName = Object.fromEntries(D.services.map((x) => [x.repo, x]));
    const left = new Map(), right = new Map();
    const get = (m, r) => { if (!m.has(r)) m.set(r, { http: new Set(), topics: new Set() }); return m.get(r); };
    for (const l of s.linkedBy || []) if (byName[l.repo]) get(left, l.repo).http.add(l.via);
    for (const l of s.links || []) if (byName[l.repo]) get(right, l.repo).http.add(l.via);
    for (const t of s.topicsIn) {
      const T = D.topics.find((x) => x.name === t);
      for (const p of T?.pubs || []) if (p !== s.repo) get(left, p).topics.add(t);
    }
    for (const t of s.topicsOut) {
      const T = D.topics.find((x) => x.name === t);
      for (const c of T?.subs || []) if (c !== s.repo) get(right, c).topics.add(t);
    }
    return { byName, left, right };
  }

  const side = (m) => {
    const all = [...m.entries()].sort((a, b) => b[1].http.size + b[1].topics.size - (a[1].http.size + a[1].topics.size) || a[0].localeCompare(b[0]));
    const shown = all.slice(0, MAX), more = all.length - shown.length;
    return { shown, more };
  };

  let usedKinds = [];
  function build(D, repo) {
    const s = D.services.find((x) => x.repo === repo);
    const { left, right } = neighbours(D, s);
    const L = side(left), R = side(right);
    const rows = (x) => x.shown.length + (x.more ? 1 : 0);
    const sideH = Math.max(rows(L), rows(R), 1) * (NH + GAP);
    const centerH = Math.max(120, sideH - GAP);
    const top = 40;
    const cy = top + centerH / 2;
    const offL = (sideH - rows(L) * (NH + GAP)) / 2, offR = (sideH - rows(R) * (NH + GAP)) / 2;

    const out = [];
    const edge = (x1, y1, x2, y2, cls, label, tip) => {
      const mx = (x1 + x2) / 2;
      out.push(`<path class="e ${cls}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" marker-end="url(#ar-${cls})"/>`);
      if (label) {
        const t = cut(label, 26), w = t.length * 6.3 + 10;
        out.push(`<g class="el"><rect x="${mx - w / 2}" y="${(y1 + y2) / 2 - 9}" width="${w}" height="18" rx="4"/><text x="${mx}" y="${(y1 + y2) / 2 + 4}" text-anchor="middle" class="${cls}">${esc(t)}</text><title>${esc(tip || label)}</title></g>`);
      }
    };
    const byN = Object.fromEntries(D.services.map((x) => [x.repo, x]));
    const node = (x, y, name, sub) => { const o = byN[name]; const ext = o?.external; const shown = o?.label || name; out.push(`<g class="n ${ext ? 'ext' : ''}" data-repo="${esc(name)}" tabindex="0" role="button"><rect x="${x}" y="${y}" width="${NW}" height="${NH}" rx="8"/><text x="${x + NW / 2}" y="${y + 19}" text-anchor="middle" class="t">${esc(cut(shown, 28))}</text><text x="${x + NW / 2}" y="${y + 35}" text-anchor="middle" class="s">${esc(cut(ext ? 'External system' : o?.label ? name : sub || '', 32))}</text><title>${esc(name)}</title></g>`); };
    const labelFor = (e, rel) => {
      const parts = [];
      if (e.http.size) {
        const eps = rel?.http?.endpoints || [];
        parts.push(eps.length ? `${eps[0].m} ${eps[0].p}${eps.length > 1 ? ` +${eps.length - 1}` : ''}` : 'HTTP call');
      }
      if (e.topics.size) parts.push(e.topics.size === 1 ? [...e.topics][0] : `${e.topics.size} topics`);
      return parts.join(' · ');
    };
    const tipFor = (e, rel, label) => {
      const via = [...e.http].filter((v) => v && !/^(url|id_token_audience)$/i.test(v));
      return [rel?.why, via.length ? `Configured via ${via.join(', ')}` : ''].filter(Boolean).join(' — ');
    };
    const relL = (r) => (s.relsIn || []).find((x) => x.self === r), relR = (r) => (s.relsOut || []).find((x) => x.repo === r);
    const kind = (e) => (e.http.size ? 'http' : 'topic');

    L.shown.forEach(([r, e], i) => {
      const y = top + offL + i * (NH + GAP);
      node(LX, y, r, e.http.size && e.topics.size ? 'calls + events' : e.http.size ? 'calls this service' : 'publishes events');
      edge(LX + NW, y + NH / 2, CX, cy + (i - (L.shown.length - 1) / 2) * 8, kind(e), labelFor(e, relL(r)), tipFor(e, relL(r), labelFor(e, relL(r))));
    });
    if (L.more) out.push(`<text x="${LX + NW / 2}" y="${top + offL + L.shown.length * (NH + GAP) + 24}" text-anchor="middle" class="more">+${L.more} more upstream</text>`);
    R.shown.forEach(([r, e], i) => {
      const y = top + offR + i * (NH + GAP);
      node(RX, y, r, e.http.size && e.topics.size ? 'called + events' : e.http.size ? 'called by this service' : 'consumes events');
      edge(CX + NW, cy + (i - (R.shown.length - 1) / 2) * 8, RX, y + NH / 2, kind(e), labelFor(e, relR(r)), tipFor(e, relR(r), labelFor(e, relR(r))));
    });
    if (R.more) out.push(`<text x="${RX + NW / 2}" y="${top + offR + R.shown.length * (NH + GAP) + 24}" text-anchor="middle" class="more">+${R.more} more downstream</text>`);

    out.push(`<text x="${LX + NW / 2}" y="22" text-anchor="middle" class="col">UPSTREAM</text><text x="${CX + NW / 2}" y="22" text-anchor="middle" class="col">THIS SERVICE</text><text x="${RX + NW / 2}" y="22" text-anchor="middle" class="col">DOWNSTREAM</text>`);
    if (!L.shown.length) out.push(`<text x="${LX + NW / 2}" y="${cy}" text-anchor="middle" class="none">no upstream found</text>`);
    if (!R.shown.length) out.push(`<text x="${RX + NW / 2}" y="${cy}" text-anchor="middle" class="none">no downstream found</text>`);

    const cTop = cy - centerH / 2;
    out.push(`<g class="n self"><rect x="${CX}" y="${cTop}" width="${NW}" height="${centerH}" rx="12"/><text x="${CX + NW / 2}" y="${cTop + 30}" text-anchor="middle" class="t big">${esc(cut(s.label || s.repo, 20))}</text><text x="${CX + NW / 2}" y="${cTop + 50}" text-anchor="middle" class="s">${esc(s.lane)}</text><text x="${CX + NW / 2}" y="${cTop + 74}" text-anchor="middle" class="s">${s.endpoints.length} endpoints</text><text x="${CX + NW / 2}" y="${cTop + 94}" text-anchor="middle" class="s">${s.topicsIn.length} topics in · ${s.topicsOut.length} out</text></g>`);

    // Data stores sit in rows under the service; icon and colour show the store type.
    const stores = s.stores.filter((x, i, a) => a.findIndex((y) => y.name === x.name && y.type === x.type) === i)
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    const SW = 182, SH = 50, perRow = 5, rowH = SH + 16;
    let y0 = Math.max(top + sideH, cTop + centerH) + 48;
    if (stores.length) {
      out.push(`<text x="${W / 2}" y="${y0 - 26}" class="col" text-anchor="middle">DATA STORES</text>`);
      stores.forEach((st, i) => {
        const col = i % perRow, row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, stores.length - row * perRow);
        const x = (W - (inRow * SW + (inRow - 1) * 12)) / 2 + col * (SW + 12), y = y0 + row * rowH;
        const k = kindOf(st.type);
        const sub = st.via ? `${k.label} · via ${st.via}` : st.inferred ? `${k.label} (inferred)` : st.note ? `${k.label} · ${st.note}` : k.label;
        out.push(`<path class="e store" d="M${CX + NW / 2},${cTop + centerH} V${y0 - 14} H${x + SW / 2} V${y}"/>`);
        out.push(`<g class="db"><rect x="${x}" y="${y}" width="${SW}" height="${SH}" rx="9" style="stroke:${k.color}"/>${iconSvg(k, x + 9, y + 13, 1.2)}<text x="${x + 40}" y="${y + 21}" class="t">${esc(cut(st.name, 19))}</text><text x="${x + 40}" y="${y + 38}" class="s">${esc(cut(sub, 26))}</text><title>${esc(st.name)} (${esc(k.label)}${st.via ? ', indexed via ' + esc(st.via) : ''})</title></g>`);
      });
      y0 += Math.ceil(stores.length / perRow) * rowH;
    } else {
      out.push(`<text x="${W / 2}" y="${y0 - 20}" class="none" text-anchor="middle">No data stores detected for this service.</text>`);
    }
    usedKinds = [...new Set(stores.map((x) => x.type))];
    const H = y0 + 6;
    const defs = ['http', 'topic'].map((c) => `<marker id="ar-${c}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="ah ${c}"/></marker>`).join('');
    return `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" width="100%" class="hd-svg" role="img" aria-label="Architecture of ${esc(s.repo)}"><defs>${defs}</defs>${out.join('')}</svg>`;
  }

  let cur = null;
  function open(D, repo) {
    close();
    const el = document.createElement('div');
    el.className = 'hd-overlay';
    el.innerHTML = `<div class="hd-modal" role="dialog" aria-modal="true"><div class="hd-head"><h3></h3><span class="hd-legend"><i class="http"></i>HTTP call (hover for why)<i class="topic"></i>Pub/Sub topic</span><span class="hd-types"></span><span class="hd-zoom"><button class="btn" data-a="zo" aria-label="Zoom out">−</button><button class="btn" data-a="fit">Fit</button><button class="btn" data-a="zi" aria-label="Zoom in">+</button></span><button class="btn" data-a="dl">Download SVG</button><button class="btn" data-a="x" aria-label="Close">✕</button></div><div class="hd-body"></div><p class="hd-foot">Click any service box to re-centre on it. Links come from URLs/env vars in config, catalog dependencies and Pub/Sub topics; names alone are not drawn.</p></div>`;
    let zoom = 1;
    const applyZoom = () => { const s = el.querySelector('.hd-svg'); if (s) s.style.width = `${Math.round(zoom * 100)}%`; };
    const draw = (r) => {
      cur = r; zoom = 1;
      el.querySelector('h3').textContent = `${r}: end-to-end architecture`;
      el.querySelector('.hd-body').innerHTML = build(D, r);
      applyZoom();
      el.querySelector('.hd-types').innerHTML = usedKinds.map((ty) => { const k = kindOf(ty); return `<span class="hd-ty"><svg viewBox="0 0 20 20" width="16" height="16">${iconSvg(k, 0, 0)}</svg>${esc(k.label)}</span>`; }).join('');
    };
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target.closest('[data-a=x]')) return close();
      if (e.target.closest('[data-a=zi]')) { zoom = Math.min(3, zoom + 0.25); applyZoom(); return; }
      if (e.target.closest('[data-a=zo]')) { zoom = Math.max(0.5, zoom - 0.25); applyZoom(); return; }
      if (e.target.closest('[data-a=fit]')) { zoom = 1; applyZoom(); return; }
      if (e.target.closest('[data-a=dl]')) {
        const svg = el.querySelector('svg').outerHTML.replace('<svg ', '<svg style="font-family:sans-serif" ');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        a.download = `${cur}-architecture.svg`;
        a.click();
        return;
      }
      const n = e.target.closest('g.n[data-repo]');
      if (n) draw(n.dataset.repo);
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.closest?.('g.n[data-repo]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    document.body.appendChild(el);
    document.addEventListener('keydown', onKey);
    draw(repo);
    el.querySelector('[data-a=x]').focus();
  }
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    document.querySelector('.hd-overlay')?.remove();
    document.removeEventListener('keydown', onKey);
  }
  window.HubDiagram = { open, close, build };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-diagram]');
    if (b) open(JSON.parse(document.getElementById('data').textContent), b.dataset.diagram);
  });
})();
