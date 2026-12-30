// Combines scan.json (replaced on every scan) with corrections.json (the user's word, always wins).
import { BY_ID, SERVICES } from './catalog.mjs';

const GENERIC = /^(frontend|backend|client|server|web|site|website|app|my-?app\d*|api|ui|functions|mobile|src|code|project|my project|main|temp-?\w*|untitled)\d*$/i;
const PARTS = /[-_ ]?(backend|frontend|site|website|web|api|ui|server|client|app|mobile|functions|core|admin|landing)$/i;
const SAMPLE = /(^|[-_ ])(samples?|examples?|tests?|demos?|tutorials?|playground|hello|starter)([-_ ]|\d|$)|^widget\d*$/i;
const squash = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const title = s => { const t = s.replace(/[-_]+/g, ' ').trim(); return t && t[0].toUpperCase() + t.slice(1); };
const stripCopy = s => s.replace(/\s*-\s*Copy(\s*\(\d+\))?$/i, '').replace(/[-_ ]?\d+$/, '');
export const today = () => process.env.STACK_MAP_TODAY || new Date().toISOString().slice(0, 10);
export const emptyCorrections = () => ({ version: 1, projects: {}, links: {}, domains: {}, folders: {} });
export const linkKey = (p, s) => `${p}|${s}`;

function naming(f) {
  const own = f.packageName && !/^(@|(com|org|net|io)\.)/.test(f.packageName) && !GENERIC.test(f.packageName) ? f.packageName : f.folder;
  const base = GENERIC.test(own) ? f.parent : own;
  const noCopy = stripCopy(base) || base;
  const family = noCopy.replace(PARTS, '') || noCopy;
  return { family, id: squash(family) || squash(base) || 'project', same: squash(noCopy) + (GENERIC.test(own) ? '/' + squash(stripCopy(own) || own) : '') };
}

export function build(scan, corr) {
  const groups = {};
  for (const f of scan.folders) {
    const n = naming(f), sep = corr.folders[f.dir]?.separate;
    let id = sep ? squash(f.folder) : n.id;
    for (let i = 0; corr.projects[id]?.mergeInto && i < 10; i++) id = corr.projects[id].mergeInto;
    (groups[id] ||= { id, guess: title(sep ? f.folder : n.family), members: [] }).members.push({ ...f, same: n.same });
  }
  const projects = Object.values(groups).map(g => {
    const own = corr.projects[g.id] || {}, newest = {};
    for (const m of g.members) if (!newest[m.same] || (m.lastActive || '') > (newest[m.same].lastActive || '')) newest[m.same] = m;
    const parts = Object.values(newest), older = g.members.filter(m => !parts.includes(m));
    const last = parts.map(p => p.lastActive || '').sort().pop() || null;
    const services = {};
    for (const p of parts) for (const [id, v] of Object.entries(p.services)) {
      const s = services[id] ||= { evidence: [], strong: false }; s.strong ||= v.strong;
      s.evidence.push(...v.evidence.map(e => parts.length > 1 ? `${p.folder}/${e}` : e));
    }
    const name = own.name || g.guess, old = last && last < `${+today().slice(0, 4) - 2}${today().slice(4)}`;
    const why = SAMPLE.test(name) || parts.every(p => SAMPLE.test(p.folder)) ? 'looks like a sample or test' : old ? 'not touched for two years' : !Object.keys(services).length ? 'no services found' : null;
    const touched = Object.keys(corr.links).some(k => k.startsWith(g.id + '|'));
    return { id: g.id, name, stacks: [...new Set(parts.flatMap(p => p.stacks))].sort((a, b) => /Unity|Native/.test(b) - /Unity|Native/.test(a)), lastActive: last, folders: parts.map(p => p.dir), olderCopies: older.map(p => p.dir), services, planHints: Object.assign({}, ...parts.map(p => p.planHints)), domains: [...new Set(parts.flatMap(p => p.domains))], hidden: own.hidden ?? (touched ? false : !!why), hiddenWhy: own.hidden ? 'you hid it' : why, git: g.members.map(m => m.git && { ...m.git, dir: m.dir }).filter(Boolean) };
  });
  const byId = Object.fromEntries(projects.map(p => [p.id, p]));
  const links = [], questions = [], labels = {};
  const ask = (key, text) => questions.push({ key, text });

  for (const p of projects) {
    const ids = new Set([...Object.keys(p.services), ...Object.keys(corr.links).filter(k => k.startsWith(p.id + '|')).map(k => k.split('|')[1])]);
    for (const sid of ids) {
      const c = corr.links[linkKey(p.id, sid)] || {}, ev = p.services[sid], cat = BY_ID[sid] || { name: c.serviceName || title(sid), role: c.role || 'Service' };
      labels[sid] = cat;
      if (c.present === false) {
        const fresh = (ev?.evidence || []).filter(e => !(c.seenEvidence || []).includes(e));
        if (fresh.length && !p.hidden) ask(linkKey(p.id, sid), `You said ${p.name} doesn't use ${cat.name}, but it now appears in ${fresh[0]}. Has that changed?`);
        continue;
      }
      if (!ev && c.wasFound && !p.hidden) ask(linkKey(p.id, sid), `${cat.name} is no longer in ${p.name}'s files. Does it still use it?`);
      const hint = p.planHints[sid];
      const shared = c.account && Object.entries(corr.links).filter(([k, v]) => k.endsWith('|' + sid) && v.account === c.account && v.present !== false).sort((a, b) => (b[1].confirmedOn || '').localeCompare(a[1].confirmedOn || '')).map(x => x[1]);
      const val = f => c[f] ?? shared?.find(x => x[f] != null)?.[f] ?? null;
      const plan = val('plan') || hint?.plan || null, confirmed = !!val('plan');
      links.push({ project: p.id, service: sid, name: cat.name, role: cat.role, free: !!cat.free, plan, planStatus: confirmed ? 'confirmed' : plan ? 'likely' : 'unknown', planWhy: confirmed ? null : hint?.why || null, confirmedOn: c.confirmedOn || null, cost: val('cost'), currency: val('currency'), period: val('period'), renews: val('renews'), account: c.account || null, use: c.present || ev?.strong ? 'found' : 'likely', evidence: ev?.evidence || ['added by you'] });
    }
  }

  const doms = {};
  for (const p of projects) for (const d of p.domains) (doms[d] ||= new Set()).add(p.id);
  for (const [d, c] of Object.entries(corr.domains)) if (c.project) doms[d] = new Set([c.project]);
  const domains = Object.entries(doms).filter(([d]) => !corr.domains[d]?.ignored).flatMap(([d, set]) => [...set].filter(id => byId[id]).map(id => {
    const c = corr.domains[d] || {}, r = scan.domains?.[d] || {};
    return { domain: d, project: id, registrar: c.registrar || r.registrar || null, registrarStatus: c.registrar ? 'confirmed' : r.registrar ? 'public record' : 'unknown', expires: [c.renews, r.expires].filter(Boolean).sort().pop() || null, account: c.account || null, error: r.error || null, cloudflare: (r.nameservers || []).some(n => n.endsWith('cloudflare.com')) };
  }));
  for (const d of domains) if (d.cloudflare && !links.some(l => l.project === d.project && l.service === 'cloudflare') && corr.links[linkKey(d.project, 'cloudflare')]?.present !== false) { const c = BY_ID.cloudflare; links.push({ project: d.project, service: 'cloudflare', name: c.name, role: 'DNS', plan: null, planStatus: 'unknown', cost: null, renews: null, account: null, use: 'found', evidence: [`${d.domain} nameservers (public record)`] }); }

  const shown = projects.filter(p => !p.hidden), vis = new Set(shown.map(p => p.id));
  for (const l of links.filter(l => vis.has(l.project))) {
    const p = byId[l.project], key = linkKey(l.project, l.service);
    if (l.use === 'likely') ask(key, `Does ${p.name} use ${l.name}? It is only mentioned, in ${l.evidence[0]}.`);
    else if (l.planStatus === 'likely') ask(key, `${p.name}'s ${l.name} plan is probably ${l.plan}, because ${l.planWhy}. Is that right?`);
    if (l.renews && l.renews < today()) ask(key, `${p.name}'s ${l.name} renewal date (${l.renews}) has passed. Did it renew?`);
  }
  const unknown = links.filter(l => vis.has(l.project) && l.planStatus === 'unknown' && !l.free);
  if (unknown.length) ask('plans', `Which of these do you pay for? ${[...new Set(unknown.map(l => l.name))].join(', ')}.`);
  for (const p of shown) if (p.folders.length > 1 && !corr.projects[p.id]?.confirmed) ask(p.id, `I treated these folders as one project, ${p.name}: ${p.folders.map(f => f.split(/[\\/]/).pop()).join(', ')}. Is that right?`);
  for (const d of domains) if (vis.has(d.project) && d.registrarStatus === 'public record') ask('domain:' + d.domain, `Public records list ${d.registrar} for ${d.domain}. If you bought it from a reseller, which one?`);

  // One bill per service and account, so shared subscriptions are counted once.
  const bills = {};
  for (const l of links) if (vis.has(l.project) && l.cost != null) (bills[`${l.service}|${l.account || l.project}`] ||= l);
  const monthly = {};
  for (const l of Object.values(bills)) { const cur = l.currency || '?'; monthly[cur] = (monthly[cur] || 0) + (l.period === 'year' ? l.cost / 12 : l.cost); }

  const exposed = [];
  for (const p of projects) for (const g of p.git) if (g.exposed.length) exposed.push({ project: p.name, dir: g.dir, files: g.exposed, remote: g.remote, pushed: g.pushed });
  return { generated: today(), scannedAt: scan.scannedAt, projects: shown, hidden: projects.filter(p => p.hidden).map(p => ({ id: p.id, name: p.name, why: p.hiddenWhy })), links: links.filter(l => vis.has(l.project)), domains: domains.filter(d => vis.has(d.project)), questions, monthly, exposed, all: projects, unreadableGit: projects.flatMap(p => p.git.filter(g => g.unreadable).map(g => g.dir)), truncated: scan.folders.filter(f => f.truncated).map(f => f.dir), cloudOnly: scan.folders.filter(f => f.cloudOnly).map(f => `${f.folder} (${f.cloudOnly})`) };
}

export function pick(items, q, what) {
  const k = squash(q || ''), exact = items.filter(i => squash(i.name) === k || i.id === k), near = items.filter(i => squash(i.name).includes(k) && k);
  const r = exact.length ? exact : near;
  if (r.length === 1) return r[0];
  throw new Error(r.length ? `"${q}" matches more than one ${what}: ${r.map(i => i.name).join(', ')}` : `No ${what} called "${q}". Known: ${items.map(i => i.name).join(', ')}`);
}
export const findService = (q, extra = []) => { try { return pick([...SERVICES, ...extra], q, 'service'); } catch (e) { if (/more than one/.test(e.message)) throw e; return { id: squash(q), name: q, custom: true }; } };
