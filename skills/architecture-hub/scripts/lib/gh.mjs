import { execFile, execFileSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, rmSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
let tokenEnv = {};

export function configureAuth(ghUser) {
  const user = process.env.ARCH_GH_USER || ghUser;
  if (process.env.GH_TOKEN || !user) return;
  const token = execFileSync('gh', ['auth', 'token', '--user', user], { encoding: 'utf8' }).trim();
  tokenEnv = { GH_TOKEN: token };
}

async function gh(args, { raw = false } = {}) {
  const full = ['api', ...(raw ? ['-H', 'Accept: application/vnd.github.raw'] : []), ...args];
  for (let attempt = 0; ; attempt++) {
    try {
      const { stdout } = await run('gh', full, {
        env: { ...process.env, ...tokenEnv },
        maxBuffer: 64 * 1024 * 1024,
      });
      return stdout;
    } catch (err) {
      const msg = `${err.stderr || ''}${err.message}`;
      if (attempt < 2 && /rate limit|502|503|504|timeout|ECONNRESET/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      err.message = msg.trim();
      throw err;
    }
  }
}

export async function ghJson(args) {
  return JSON.parse(await gh(args));
}

export async function ghPaginate(path) {
  const out = await gh([path, '--paginate', '--slurp']);
  return JSON.parse(out).flat();
}

// One API call per repo: download the tarball at a commit and unpack it to a temp dir.
// Returns { dir, files: [{path, size}], cleanup }.
export async function checkout(repoFull, sha) {
  const root = mkdtempSync(join(tmpdir(), 'arch-hub-'));
  const archive = join(root, 'repo.tgz');
  const dir = join(root, 'src');
  try {
    const child = spawn('gh', ['api', `repos/${repoFull}/tarball/${sha}`], { env: { ...process.env, ...tokenEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const exit = new Promise((res) => child.on('close', res));
    await pipeline(child.stdout, createWriteStream(archive));
    if ((await exit) !== 0) throw new Error(stderr.trim() || 'tarball download failed');
    mkdirSync(dir, { recursive: true });
    await run('tar', ['-xzf', archive, '-C', dir, '--strip-components=1', '--exclude=node_modules', '--exclude=vendor', '--exclude=.git']);
  } catch (err) {
    rmSync(root, { recursive: true, force: true });
    throw err;
  }
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      let st;
      try { st = statSync(full); } catch { continue; } // broken symlinks
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) files.push({ type: 'blob', path: relative(dir, full).split('\\').join('/'), size: st.size });
    }
  };
  walk(dir);
  return { dir, files, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
