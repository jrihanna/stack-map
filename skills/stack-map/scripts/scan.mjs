// Reads project folders. Never stores or prints a value from an .env file: only variable names.
import fs from 'node:fs';
import path from 'node:path';
import { SERVICES, matchDep } from './catalog.mjs';

const SKIP = new Set(['node_modules', '.git', '.svn', 'Library', 'Temp', 'Logs', 'obj', 'bin', 'build', 'dist', 'out', 'target', 'Pods', '.gradle', '.next', '.nuxt', '.expo', '.idea', '.vscode', '.history', '.venv', 'venv', 'env', '__pycache__', '.cache', 'vendor', 'coverage', '.firebase', '.data', '.terraform', 'WebBuild', 'il2cppOutput']);
const SKIP_RE = /BackUpThisFolder|DoNotShip|^\$|^System Volume/i;
const MARKERS = new Set(['package.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'requirements.txt', 'pyproject.toml', 'go.mod', 'cargo.toml', 'composer.json', 'gemfile', 'firebase.json', 'dockerfile', 'pubspec.yaml', 'vercel.json', 'netlify.toml', 'wrangler.toml', 'index.html']);
const TEXT = /\.(m?[jt]sx?|cjs|py|cs|java|kt|kts|go|rs|rb|php|swift|dart|html|vue|svelte|sh|ps1|tf|ya?ml|toml|gradle)$/i;
const MANIFEST_TEXT = /^(pom\.xml|build\.gradle(\.kts)?|requirements.*\.txt|pyproject\.toml|go\.mod|Cargo\.toml|composer\.json|Gemfile|pubspec\.yaml)$/i;
const ENV_FILE = /^\.env(\..+)?$/i;
const ENV_TEMPLATE = /\.(example|sample|template|dist|defaults)$/i;
const SECRET_FILE = /(^|\/)(\.env(\.[^/]+)?|[^/]+\.(pem|p12|pfx|jks|keystore|p8|key)|id_(rsa|ed25519|ecdsa))$/i;
const PLATFORM_HOST = /(^|\.)(web\.app|firebaseapp\.com|github\.io|vercel\.app|netlify\.app|pages\.dev|workers\.dev|fly\.dev|onrender\.com|herokuapp\.com|run\.app|localhost|example\.(com|org|net))$/i;
const MAX_FILES = 4000, MAX_BYTES = 400_000;

const list = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
// A sizeable file that takes no disk space is an online-only cloud file (OneDrive, iCloud). Skip it rather than trigger a download.
let cloudOnly = 0;
const read = f => { try { const st = fs.statSync(f); if (st.size > MAX_BYTES) return ''; if (st.size > 4096 && st.blocks === 0) { cloudOnly++; return ''; } return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const json = f => { try { return JSON.parse(read(f).replace(/^\uFEFF/, '')); } catch { return null; } };
const skipDir = n => SKIP.has(n) || SKIP_RE.test(n);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function isProject(dir, ents) {
  const names = ents.map(e => e.name);
  return names.includes('.git') || names.some(n => MARKERS.has(n.toLowerCase()) || /\.(sln|csproj|tf)$/i.test(n)) || (names.includes('ProjectSettings') && names.includes('Assets')) || fs.existsSync(path.join(dir, 'ProjectSettings', 'ProjectVersion.txt'));
}

export function findProjects(root, maxDepth = 5) {
  const found = [];
  const walk = (dir, depth) => {
    const ents = list(dir);
    if (isProject(dir, ents)) { found.push(dir); return 1; }
    let n = 0;
    if (depth < maxDepth) for (const e of ents) if (e.isDirectory() && !skipDir(e.name)) n += walk(path.join(dir, e.name), depth + 1);
    // A folder of loose scripts directly under a scanned folder still counts as a project.
    if (!n && depth === 1 && ents.some(e => e.isFile() && /\.(sh|ps1|py|js|ts)$/i.test(e.name))) { found.push(dir); return 1; }
    return n;
  };
  walk(path.resolve(root), 0);
  return found;
}

function files(dir) {
  const out = [];
  const walk = (d, depth) => {
    for (const e of list(d)) {
      if (out.length >= MAX_FILES) return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 8 && !skipDir(e.name)) walk(p, depth + 1); }
      else if (e.isFile()) out.push(p);
    }
  };
  walk(dir, 0);
  return out;
}

// Reads paths out of a Git index (versions 2 and 3) without running git. null = could not read.
export function trackedFiles(gitDir) {
  let b; try { b = fs.readFileSync(path.join(gitDir, 'index')); } catch { return []; }
  if (b.toString('latin1', 0, 4) !== 'DIRC' || ![2, 3].includes(b.readUInt32BE(4))) return null;
  const v = b.readUInt32BE(4), n = b.readUInt32BE(8), out = [];
  let o = 12;
  for (let i = 0; i < n && o + 62 < b.length; i++) {
    const ext = v === 3 && (b.readUInt16BE(o + 60) & 0x4000) ? 2 : 0;
    const start = o + 62 + ext, end = b.indexOf(0, start);
    if (end < 0) return null;
    out.push(b.toString('utf8', start, end));
    o += Math.ceil((end - o + 1) / 8) * 8;
  }
  return out;
}

function gitInfo(dir, root) {
  for (let d = dir; ; d = path.dirname(d)) {
    const g = path.join(d, '.git');
    let isFile = false; try { isFile = fs.statSync(g).isFile(); } catch {}
    if (isFile) return { remote: null, pushed: false, unreadable: true, exposed: [] };   // worktree or submodule
    if (fs.existsSync(path.join(g, 'HEAD')) || fs.existsSync(path.join(g, 'index'))) {
      const url = (read(path.join(g, 'config')).match(/^\s*url\s*=\s*(\S+)/m) || [])[1] || null;
      const pushed = fs.existsSync(path.join(g, 'refs', 'remotes')) && list(path.join(g, 'refs', 'remotes')).length > 0 || /refs\/remotes\//.test(read(path.join(g, 'packed-refs')));
      const tracked = trackedFiles(g);
      const prefix = path.relative(d, dir).split(path.sep).join('/');
      return {
        remote: url && url.replace(/\/\/[^/@]*@/, '//').replace(/\.git$/, ''), pushed: !!url && pushed, unreadable: tracked === null,
        exposed: (tracked || []).filter(f => (!prefix || f.startsWith(prefix + '/')) && SECRET_FILE.test(f) && !ENV_TEMPLATE.test(f)),
      };
    }
    if (d === root || d === path.dirname(d)) return null;
  }
}

export function scanProject(dir, root) {
  cloudOnly = 0;
  const all = files(dir), found = {}, stacks = new Set(), domains = new Set(), planHints = {}, exts = {};
  let last = 0;
  const rel = f => path.relative(dir, f).split(path.sep).join('/');
  const hit = (id, where, kind) => { const s = found[id] ||= { evidence: [], strong: false }; const t = kind === 'mention' ? where : `${where} (${kind})`; if (!s.evidence.includes(t) && s.evidence.length < 6) s.evidence.push(t); if (kind !== 'mention') s.strong = true; };
  const envName = (v, where) => { for (const s of SERVICES) if (s.env.some(p => v.startsWith(p))) hit(s.id, where, 'variable name'); };
  const domain = (u, own) => { try { const h = new URL(u).hostname.toLowerCase().replace(/^www\./, ''); if (own && h.includes('.') && !PLATFORM_HOST.test(h) && !/^[\d.]+$/.test(h)) domains.add(h); } catch {} };

  for (const f of all) {
    const name = path.basename(f), r = rel(f);
    try { last = Math.max(last, fs.statSync(f).mtimeMs); } catch {}
    const ext = path.extname(name).toLowerCase(); exts[ext] = (exts[ext] || 0) + 1;
    for (const s of SERVICES) if (s.files.includes(name)) hit(s.id, r, 'config file');

    if (ENV_FILE.test(name)) {   // names only: the part after "=" or ":" is dropped before anything else sees it
      for (const line of read(f).split(/\r?\n/)) { const m = line.match(/^\s*#?\s*(?:export\s+)?([A-Z][A-Z0-9_]+)\s*[=:]/); if (m) envName(m[1], r); }
      continue;
    }
    if (name === 'package.json' || r.endsWith('Packages/manifest.json')) {
      const p = json(f) || {};
      const deps = Object.keys({ ...p.dependencies, ...p.devDependencies });
      for (const d of deps) for (const s of SERVICES) if (s.deps.some(x => matchDep(x, d))) hit(s.id, r, 'dependency');
      if (deps.includes('react-native')) stacks.add('React Native'); else if (deps.includes('next')) stacks.add('Next.js');
      else if (deps.includes('@angular/core')) stacks.add('Angular'); else if (deps.includes('react')) stacks.add('React');
      if (typeof p.homepage === 'string') domain(p.homepage, !/github\.com|npmjs/.test(p.homepage));
      continue;
    }
    if (name === 'app.json' && json(f)?.expo) hit('expo', r, 'config file');
    if (name === 'firebase.json') {
      const c = json(f) || {}, runs = [c.hosting].flat().filter(Boolean).some(h => (h.rewrites || []).some(x => x.run));
      if (runs) { hit('cloudrun', r, 'config file'); planHints.firebase = { plan: 'Blaze', why: 'it sends traffic to Cloud Run, which needs billing' }; }
      if (c.functions) planHints.firebase = { plan: 'Blaze', why: 'it deploys Cloud Functions, which need the Blaze plan' };
      continue;
    }
    if (name === 'CNAME') domain('https://' + read(f).trim(), true);
    if (/^sitemap.*\.xml$|^robots\.txt$/i.test(name)) { const m = read(f).match(/(?:<loc>|Sitemap:)\s*(https?:\/\/[^\s<]+)/i); if (m) domain(m[1], true); }
    if (MANIFEST_TEXT.test(name)) {
      const t = read(f);
      for (const s of SERVICES) if (s.deps.some(d => d.length > 4 && !d.startsWith('@') && new RegExp(`(^|[^\\w-])${esc(d.replace(/\*$/, ''))}`, 'm').test(t))) hit(s.id, r, 'dependency');
      if (/spring-boot/.test(t)) stacks.add('Spring Boot');
      continue;
    }
    const doc = /^readme|^deploy/i.test(name) && /\.(md|txt)$/i.test(name);
    if (!TEXT.test(name) && !doc) continue;
    const t = read(f); if (!t) continue;
    if (!doc) for (const m of t.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) { const h = m[1].toLowerCase(); for (const s of SERVICES) if (s.hosts.some(x => h === x || h.endsWith('.' + x))) hit(s.id, r, 'address in code'); }
    if (/\.html$/i.test(name)) for (const re of [/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)/i, /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)/i]) { const m = t.match(re); if (m) domain(m[1], true); }
    if (doc || /\.(sh|ps1|ya?ml|tf)$/i.test(name)) for (const s of SERVICES) if (s.words.some(w => new RegExp(`\\b${esc(w)}\\b`, 'i').test(t))) hit(s.id, r, 'mention');
    for (const m of t.matchAll(/(?:process\.env\.|os\.environ(?:\.get\(|\[)["']|System\.getenv\(["']|defineSecret\(["'])([A-Z][A-Z0-9_]+)/g)) envName(m[1], r);
  }
  const has = (...e) => e.some(x => exts[x]);
  if (found.unity) stacks.add('C# (Unity)'); else if (has('.cs')) stacks.add('C#');
  if (has('.kt') && !stacks.has('React Native')) stacks.add('Kotlin'); if (has('.java') && !stacks.has('React Native')) stacks.add('Java');
  if (has('.py')) stacks.add('Python'); if (has('.go')) stacks.add('Go'); if (has('.rs')) stacks.add('Rust'); if (has('.php')) stacks.add('PHP'); if (has('.rb')) stacks.add('Ruby'); if (has('.dart')) stacks.add('Flutter');
  if (!found.unity) { if (has('.ts', '.tsx') || all.some(f => path.basename(f) === 'tsconfig.json') || json(path.join(dir, 'package.json'))?.devDependencies?.typescript) stacks.add('TypeScript'); else if (has('.js', '.jsx', '.mjs') || all.some(f => path.basename(f) === 'package.json')) stacks.add('JavaScript'); }
  if (!stacks.size && has('.html')) stacks.add('HTML'); if (!stacks.size && has('.sh', '.ps1')) stacks.add('Shell scripts');
  const pkg = json(path.join(dir, 'package.json')), gi = gitInfo(dir, root);
  return { dir, folder: path.basename(dir), parent: path.basename(path.dirname(dir)), packageName: pkg?.name || null, stacks: [...stacks].sort((a, b) => /Unity|Native/.test(b) - /Unity|Native/.test(a)), services: found, planHints, domains: [...domains], lastActive: last ? new Date(last).toISOString().slice(0, 10) : null, truncated: all.length >= MAX_FILES, cloudOnly, git: gi };
}

export function scan(roots) {
  const seen = new Set(), folders = [];
  for (const root of roots.map(r => path.resolve(r))) {
    if (!fs.existsSync(root)) throw new Error(`Folder not found: ${root}`);
    for (const d of findProjects(root)) if (!seen.has(d)) { seen.add(d); folders.push(scanProject(d, root)); }
  }
  return { version: 1, scannedAt: new Date().toISOString(), roots: roots.map(r => path.resolve(r)), folders, domains: {} };
}
