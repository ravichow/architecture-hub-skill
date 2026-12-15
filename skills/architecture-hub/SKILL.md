---
name: architecture-hub
license: MIT
description: Generate or refresh a single-page, searchable architecture hub (lane overview, clickable components with detail views for flows, Pub/Sub topics, data stores and endpoints) for all repos of a GitHub org that match a name or topic, always from the latest main branch. Use when the user asks to generate, regenerate or update the architecture, architecture diagram, service catalog or "knowledge hub" for a team or product, or asks what is stale.
---

# Architecture Hub

Builds one self-contained `index.html` for any team: a sidebar directory plus a lane overview (components
grouped by role, no wires), a detail view per component, and "stale since" badges. Facts come from scripts (Terraform, route tables, proto/OpenAPI,
catalog-info, README); you only write the short descriptions.

## Requirements
- Node.js >= 20, `git`/`tar`, and the GitHub CLI (`gh`) logged in with access to the org.
- No npm install needed (zero dependencies). One API call per repo (tarball), so a full refresh is cheap.
- Archived repos are never included.

## One-time setup (per team)
If the user has no config yet, ask for the GitHub org and a repo-name term (or GitHub topic), then run
`node <skill-dir>/scripts/init.mjs --org <org> --match <term> --dir <folder>`; `<skill-dir>` is the folder holding this file.
See `examples/example.config.json` for every optional key. Or copy `config.template.json` to the folder where the generated data and site should live, and edit it:

| Key | Meaning |
|---|---|
| `title` | Page title |
| `org` | GitHub organisation |
| `match.nameContains` / `match.topics` | Repos whose name contains a term, or that carry a topic |
| `include` / `exclude` | Repo names to force in or out |
| `branch` | Leave empty to use each repo's default branch (normally `main`) |
| `ghUser` | Optional `gh` account to use (or set `ARCH_GH_USER`) |
| `lanes` | Optional list of `{name, desc, flow, match:[repo-name substrings]}`, in flow order (left to right); first match wins; `flow:false` keeps a lane off the end-to-end board. Defaults to name/role heuristics |
| `curl.baseUrl` / `curl.authHeader` | Optional. Used in the sample curl commands (defaults `$BASE_URL` and `Authorization: Bearer $TOKEN`; set `authHeader` to `""` for none) |
| `product` / `roleNote` | Optional product name used in badges (defaults to `title`) and a note shown above access roles |
| `labels` | Optional friendly names, e.g. `{"web-admin-app": "Admin Console"}` |
| `externals` | Optional outside systems: `{name, sourceTopics, sinkTopics, sourceLane, sinkLane, descSource, descSink, topicProto{repo,nameRegex}, topicConsole{project,suffix}}`. Topic names matching `sourceTopics`/`sinkTopics` are tagged inbound/outbound and get proto and console links |
| `gcp.projects` | Optional `[{label, id, suffix}]`: Google Cloud console links per topic (real topic id = topic name + suffix, e.g. `-production`) |
| `outputDir` / `dataDir` | Where `index.html` and the facts/state go (relative to the config file) |

## Regenerate (what to do when the user asks)
Let `SKILL_DIR` be this skill's folder and `CONFIG` the user's config file.

1. If there is no config yet, ask for the org and the name/topic filter, then run `node $SKILL_DIR/scripts/init.mjs --org <org> --match <term> --dir <folder>` (or copy the template).
2. Optional quick check, no extraction: `node $SKILL_DIR/scripts/run.mjs --config $CONFIG --check`
3. Refresh facts and render: `node $SKILL_DIR/scripts/run.mjs --config $CONFIG`
   - Only repos whose `main` moved since the last run are re-read. Add `--full` to force everything,
     or `--repos a,b` to limit to some repos.
4. Read `<dataDir>/pending-descriptions.json`. For each pending repo, read `<dataDir>/facts/<repo>.json`
   and write `<dataDir>/descriptions/<repo>.json`:
   ```json
   { "sha": "<facts.sha>", "purpose": "one sentence", "responsibilities": ["…"], "notes": "optional, short", "relations": { "<other-service>": "one sentence: why this service calls/feeds it" }, "sequences": [ { "title": "…", "trigger": "…", "steps": ["…"] } ], "endpointFlows": { "POST /labels/sync": { "what": "1-2 sentences of business logic", "steps": ["input read", "stores read/written (create/update/delete)", "topics published and to whom", "services called"] } } }
   ```
   Rules: use only what is in the facts file (no guessing); keep `purpose` to one sentence; never include
   secrets or URLs with credentials; copy `sha` exactly so the page can mark the text as current.
5. Re-render: `node $SKILL_DIR/scripts/run.mjs --config $CONFIG --render-only`
6. Tell the user the output path, how many services changed, and anything skipped (for example empty repos).

## What the page shows
- Overview: an end-to-end flow board (lanes left to right; hover a service to highlight what feeds it and what it
  feeds; click to open), expandable "how the stages connect" link lists, then all components as cards with a
  one-line purpose and counts. Search filters the sidebar and cards.
- Component view (click a card, sidebar item or any linked name): Receives from -> component -> Sends to,
  What it does, Pub/Sub topics (each clickable), Data stores, API endpoints (each with a copyable sample curl
  template), Dependencies, Tech and source.
  Long lists are collapsed. Services that mention Elasticsearch get an inferred "Elasticsearch index" store;
  a repo with Elastic Cloud tfvars (`cluster_name`, `region`) lists each environment with a derived URL
  `https://<cluster_name>.es.<region>.gcp.cloud.es.io` (the live endpoint is a Terraform output; verify it).
- One page, `index.html` (blueprint view: stage columns with slim cards, a right-hand detail panel with Overview / Flow /
  Data / API tabs, and bottom tabs for the service directory, Pub/Sub topics, data stores and refresh help).
- API tab: each endpoint has a collapsible "How it works" (business logic, data read/written, topics published, services called)
  from `endpointFlows`, plus a sample curl. Write flows only for real business endpoints (skip health/swagger), key = `METHOD /path`
  exactly as in the facts file, and only from code you actually read; never guess.
- Filters and sorting: overview (text, stage, has endpoints/topics/stores, sort), Pub/Sub topics (name,
  publisher/owner, consumer, coverage, sort), Data stores (type, used by, sort), endpoint tables (path, method).
- Topic view: publishers and consumers; Pub/Sub topics and Data stores index pages.
- Badges: `Stale since <date>` when main changed after the description was written; `auto summary` when
  the text comes from catalog/README because no description was written yet.
- `Export .mmd` downloads a Mermaid diagram source (also written to `architecture.mmd`) for use elsewhere.
- "View architecture diagram" (both layouts): popup SVG per service with upstream callers/publishers on the
  left, downstream on the right, data stores below; click a box to re-centre; Esc closes; Download SVG.
  Edges use strong evidence only: service URLs in tfvars/config/env files (label = env var name, only the repo
  name, key and URL path are stored, never hosts or secrets), catalog `dependsOn`, and Pub/Sub topics.
- Data stores also include Datastore kinds read from code constants, and an `Index: <name>` Elasticsearch
  store when a service calls an `/index/<name>` endpoint of another service (shown as "indexed via <service>").
  Use `exclude` in the config to hide repos that are not archived but no longer relevant.

- Also shown per service: "Main sequences" (numbered steps, names auto-linked), "How it connects" (each
  neighbour with the reason, URL env var, client file and matched endpoints, or shared topics; ordered by
  pipeline stage), Access roles (`*Roles` enums), CI workflows (with a filter), Repository activity (last 3
  commits and open PRs, snapshot time shown), GitHub link, Firestore collections and GCS buckets.
- Topics carry a Type (internal / inbound / outbound external) and Google Cloud console links.
- Writing the texts: besides `purpose`/`responsibilities`, write `relations` (one sentence per neighbour that has a
  detected call or shared topic) and `sequences` (1-3 flows of 3-7 steps in execution order, naming services,
  topics and stores exactly). Read the repo code when you can; never invent behaviour.

## Notes
- Extraction is heuristic: Go/Java/Node/Python route patterns, OpenAPI, proto, Terraform and `.tfvars` (topic and
  subscription names only). Missing endpoints or links mean the pattern was not recognised, not that none exist.
- To publish, host the output folder on any static server or GitHub Pages (the page is fully offline, no CDN).
