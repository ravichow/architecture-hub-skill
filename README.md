# architecture-hub-skill

An agent skill that documents your system's architecture from the code itself. Point it at a GitHub
organisation and a repo-name filter and it produces an offline, searchable site with:

- an end-to-end flow board and an architecture diagram per service
- how services connect, with the evidence (URL env var, client file, matched endpoints, shared topics)
- main sequences per service, Pub/Sub topics, data stores, API endpoints with sample curl commands
- CI workflows, access roles, recent commits and open PRs, links to GitHub and Google Cloud console

Facts are extracted by deterministic scripts from the latest default branch. Short descriptions, "why A calls B"
and sequences are written by your AI agent from those facts. Zero npm dependencies.

## Install

Requires Node.js 20+, `git`, `tar` and the GitHub CLI 2.90+ logged in (`gh auth login`) with read access to
the repos you want to document.

```bash
gh skill install ravichow/architecture-hub-skill architecture-hub
```

Use `--agent` for other tools (Claude Code, Cursor, Codex, Gemini CLI, …) and `gh skill update` to upgrade.

## Use

In an empty folder, start your agent and say:

> Set up an architecture hub for GitHub org `<org>` with repos containing `<term>`

The agent creates `architecture-hub.config.json`, extracts every non-archived matching repo, writes the
descriptions and renders `output/index.html` and `output/v2.html`. Later: **"Regenerate architecture hub"**
(only repos whose default branch moved are re-read).

Prefer the terminal? Run it by hand, using the installed skill's folder:

```bash
node <skill-dir>/scripts/init.mjs --org <org> --match <term> --dir ./architecture-hub
cd architecture-hub && node <skill-dir>/scripts/run.mjs
```

Options: `--full`, `--repos a,b`, `--check`, `--render-only`. All config keys (lanes, labels, externals,
GCP console links, curl defaults) are shown in `skills/architecture-hub/examples/example.config.json`.

## What it reads, and privacy

It downloads one tarball per repo via your own `gh` login, so it only sees what you can see. It keeps repo
names, env-var key names, endpoint paths, topic and store names; hosts and secret values are not stored.
Generated files are static; publish them only where the repo content is allowed to be seen. Nothing is
sent anywhere by the scripts.

## Limits

Extraction is heuristic (Terraform/tfvars, Go/Java/Node/Python routes, OpenAPI, proto, client libraries,
`*_URL` settings). Runtime call order and dynamic URLs cannot be derived; undetected links show as
"mentioned in the repo". Contributions to `skills/architecture-hub/scripts/lib/extractors.mjs` are welcome
(`node --test skills/architecture-hub/scripts`).

MIT licensed.
