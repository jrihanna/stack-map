import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan } from './scan.mjs';
import { lookupAll } from './domains.mjs';
import { build, emptyCorrections, linkKey, pick, findService, today } from './model.mjs';
import { render } from './render.mjs';

const HOME = process.env.STACK_MAP_HOME || path.join(os.homedir(), '.stack-map');
const F = n => path.join(HOME, n);
const HELP = `Usage: node map.mjs <command>
  scan [folder ...] [--offline]        scan folders (none = the same ones as last time)
  show [--json]                        summary, questions and warnings
  set <project> <service> [--plan X] [--cost N --currency USD --period month|year]
      [--renews YYYY-MM-DD] [--account LABEL] [--role X]
  confirm <project> [service]          accept a likely plan, a mention, or a folder grouping
  remove <project> <service>           the project does not use it
  share <service> <project> <project...> --account LABEL    one subscription, several projects
  project <project> [--name X] [--hide|--show] [--merge OTHER]
  separate <folder>                    stop grouping this folder with others
  domain <domain> [--project X] [--registrar X] [--renews YYYY-MM-DD] [--account X] [--ignore]
Data folder: ${HOME}`;
const FLAGS = new Set(['json', 'offline', 'hide', 'show', 'ignore']);
const VALUES = new Set(['plan', 'cost', 'currency', 'period', 'renews', 'account', 'role', 'name', 'merge', 'project', 'registrar']);

function args(a) {
  const pos = [], o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) { pos.push(a[i]); continue; }
    const k = a[i].slice(2);
    if (FLAGS.has(k)) o[k] = true;
    else if (VALUES.has(k)) { if (a[i + 1] === undefined || a[i + 1].startsWith('--')) throw new Error(`--${k} needs a value`); o[k] = a[++i]; }
    else throw new Error(`Unknown option --${k}`);
  }
  return { pos, o };
}
const load = (n, d) => { if (!fs.existsSync(F(n))) return d; try { return JSON.parse(fs.readFileSync(F(n), 'utf8')); } catch { throw new Error(`${F(n)} is damaged. Nothing was changed. Fix or move that file, then try again.`); } };
const save = (n, t) => { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); const tmp = F(n + '.tmp'); fs.writeFileSync(tmp, t, { mode: 0o600 }); fs.renameSync(tmp, F(n)); };
const date = v => { const d = new Date(v + 'T00:00:00Z'); if (!/^\d{4}-\d\d-\d\d$/.test(v) || isNaN(d) || d.toISOString().slice(0, 10) !== v) throw new Error(`"${v}" is not a date like 2027-01-31`); return v; };
const need = (v, what) => { if (!v) throw new Error(`Missing ${what}.\n\n${HELP}`); return v; };
const money = l => l.cost == null ? '' : `, ${l.currency || ''} ${l.cost}/${l.period || 'month'}`.replace(',  ', ', ');

function summary(m) {
  const out = [`${m.projects.length} projects shown, ${m.hidden.length} hidden.`];
  if (m.exposed.length) { out.push('', 'SECRET FILES TRACKED BY GIT (contents not read):'); for (const x of m.exposed) out.push(`- ${x.project}: ${x.files.join(', ')} in ${x.dir}${x.pushed ? `. This repo has been pushed to ${x.remote}, so they are probably there too` : '. No sign of a push'}`); }
  for (const p of m.projects) {
    out.push('', `${p.name} [${p.stacks.join(', ') || 'unknown stack'}] last changed ${p.lastActive || 'unknown'}`);
    for (const l of m.links.filter(l => l.project === p.id)) out.push(`  - ${l.name} (${l.role}): ${l.plan || (l.free ? 'no subscription' : 'plan unknown')}${l.planStatus === 'likely' ? ' (likely)' : ''}${money(l)}${l.renews ? `, renews ${l.renews}` : ''}${l.use === 'likely' ? ' [only mentioned]' : ''}`);
    for (const d of m.domains.filter(d => d.project === p.id)) out.push(`  - ${d.domain}: ${d.registrar || 'registrar unknown'}, ${d.expires ? 'expires ' + d.expires : 'expiry not found'}`);
    if (p.olderCopies.length) out.push(`  (${p.olderCopies.length} older copies ignored: ${p.olderCopies.map(f => path.basename(f)).join(', ')})`);
  }
  const t = Object.entries(m.monthly); if (t.length) out.push('', `Known monthly cost: ${t.map(([c, n]) => `${c} ${n.toFixed(2)}`).join(' + ')}`);
  if (m.hidden.length) out.push('', `Hidden: ${m.hidden.map(h => `${h.name} (${h.why})`).join('; ')}`);
  if (m.questions.length) { out.push('', 'QUESTIONS:'); m.questions.forEach((q, i) => out.push(`${i + 1}. ${q.text}`)); }
  if (m.unreadableGit.length) out.push('', `Could not check Git tracking in: ${m.unreadableGit.join(', ')}`);
  if (m.truncated.length) out.push('', `Too many files, only partly scanned: ${m.truncated.join(', ')}`);
  if (m.cloudOnly.length) out.push('', `Online-only cloud files skipped, so services may be missing: ${m.cloudOnly.join(', ')}`);
  return out.join('\n');
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) return console.log(HELP);
  const { pos, o } = args(rest), corr = load('corrections.json', emptyCorrections());
  let data = load('scan.json', null);
  const finish = m => { save('stack-map.html', render(m)); console.log(`\nMap: ${F('stack-map.html')}`); };
  const domainsNow = async () => { const names = [...new Set([...data.folders.flatMap(f => f.domains), ...Object.keys(corr.domains)])]; data.domains = o.offline ? data.domains || {} : await lookupAll(names, data.domains); };

  if (cmd === 'scan') {
    const roots = pos.length ? pos : data?.roots; need(roots?.length, 'folder to scan');
    const before = data?.domains || {}; data = scan(roots); data.domains = before; await domainsNow();
    save('scan.json', JSON.stringify(data, null, 1));
    const m = build(data, corr); console.log(summary(m)); return finish(m);
  }
  if (!data) throw new Error('Nothing scanned yet. Run: node map.mjs scan <folder>');
  let model = build(data, corr);
  if (cmd === 'show') { console.log(o.json ? JSON.stringify(model, null, 1) : summary(model)); if (!o.json) finish(model); return; }

  const P = q => pick(model.all, need(q, 'project name'), 'project');
  const custom = Object.entries(corr.links).filter(([, v]) => v.serviceName).map(([k, v]) => ({ id: k.split('|')[1], name: v.serviceName }));
  const S = q => findService(need(q, 'service name'), custom);
  const evidence = (p, s) => p.services[s.id]?.evidence || [];
  const link = (p, s, v) => { const k = linkKey(p.id, s.id), old = corr.links[k] || {}; corr.links[k] = { ...(old.present === false ? {} : old), present: true, wasFound: !!evidence(p, s).length, confirmedOn: today(), ...(s.custom ? { serviceName: s.name } : {}), ...v }; };
  let said;
  if (cmd === 'set') {
    const p = P(pos[0]), s = S(pos[1]), v = {};
    for (const k of ['plan', 'currency', 'account', 'role']) if (o[k]) v[k] = o[k];
    if (o.cost !== undefined) { v.cost = Number(o.cost); if (!(v.cost >= 0)) throw new Error('--cost must be a number'); if (!o.currency && !corr.links[linkKey(p.id, s.id)]?.currency) throw new Error('Add --currency with --cost, such as --currency AUD'); v.period = o.period || corr.links[linkKey(p.id, s.id)]?.period || 'month'; }
    else if (o.period) v.period = o.period;
    if (v.period && !['month', 'year'].includes(v.period)) throw new Error('--period must be month or year');
    if (o.renews) v.renews = date(o.renews);
    link(p, s, v); said = `${p.name} uses ${s.name}${Object.keys(v).length ? ': ' + Object.entries(v).map(([k, x]) => `${k} ${x}`).join(', ') : ''}`;
  } else if (cmd === 'confirm') {
    const p = P(pos[0]);
    if (pos[1]) { const s = S(pos[1]), l = model.links.find(l => l.project === p.id && l.service === s.id); if (!l) throw new Error(`${p.name} has no ${s.name} to confirm`); link(p, s, l.plan ? { plan: l.plan } : {}); said = `Confirmed: ${p.name} uses ${s.name}${l.plan ? ` on ${l.plan}` : ''}`; }
    else { corr.projects[p.id] = { ...corr.projects[p.id], confirmed: true }; said = `Confirmed the folders in ${p.name}`; }
  } else if (cmd === 'remove') {
    const p = P(pos[0]), s = S(pos[1]);
    if (!evidence(p, s).length && !corr.links[linkKey(p.id, s.id)] && !model.links.some(l => l.project === p.id && l.service === s.id)) throw new Error(`${p.name} has no ${s.name} to remove`);
    corr.links[linkKey(p.id, s.id)] = { present: false, seenEvidence: evidence(p, s), confirmedOn: today() }; said = `${p.name} does not use ${s.name}`;
  } else if (cmd === 'share') {
    const s = S(pos[0]), ps = pos.slice(1).map(P); if (ps.length < 2) throw new Error('Name at least two projects'); need(o.account, '--account label');
    for (const p of ps) link(p, s, { account: o.account }); said = `${ps.map(p => p.name).join(' and ')} share one ${s.name} subscription (${o.account})`;
  } else if (cmd === 'project') {
    const p = P(pos[0]), c = corr.projects[p.id] = { ...corr.projects[p.id] }, d = [];
    if (o.hide && o.show) throw new Error('Use --hide or --show, not both');
    if (o.name) { c.name = o.name; d.push(`renamed to ${o.name}`); }
    if (o.hide || o.show) { c.hidden = !!o.hide; d.push(o.hide ? 'hidden' : 'shown'); }
    if (o.merge) {
      const t = P(o.merge); if (t.id === p.id) throw new Error('That is the same project'); c.mergeInto = t.id; d.push(`merged into ${t.name}`);
      for (const [k, v] of Object.entries(corr.links)) if (k.startsWith(p.id + '|')) { corr.links[linkKey(t.id, k.split('|')[1])] ||= v; delete corr.links[k]; }
      for (const v of Object.values(corr.domains)) if (v.project === p.id) v.project = t.id;
    }
    if (!d.length) throw new Error('Nothing to change. Use --name, --hide, --show or --merge'); said = `${p.name}: ${d.join(', ')}`;
  } else if (cmd === 'separate') {
    const q = need(pos[0], 'folder'), hits = data.folders.filter(f => f.dir === path.resolve(q) || f.folder.toLowerCase() === q.toLowerCase());
    if (hits.length !== 1) throw new Error(hits.length ? `More than one folder is called ${q}; give the full path` : `No scanned folder called ${q}`);
    corr.folders[hits[0].dir] = { separate: true }; said = `${hits[0].folder} is now its own project`;
  } else if (cmd === 'domain') {
    const d = need(pos[0], 'domain').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) throw new Error(`"${d}" is not a domain name`);
    const c = corr.domains[d] = { ...corr.domains[d] };
    if (o.project) c.project = P(o.project).id; if (o.registrar) c.registrar = o.registrar; if (o.account) c.account = o.account; if (o.renews) c.renews = date(o.renews); if (o.ignore) c.ignored = true;
    if (!c.project && !c.ignored && !data.folders.some(f => f.domains.includes(d))) throw new Error(`Which project is ${d} for? Add --project`);
    if (!data.domains?.[d]) { await domainsNow(); save('scan.json', JSON.stringify(data, null, 1)); }
    said = `Saved ${d}`;
  } else throw new Error(`Unknown command "${cmd}"\n\n${HELP}`);
  save('corrections.json', JSON.stringify(corr, null, 1));
  model = build(data, corr); console.log(`Saved. ${said}`);
  if (model.questions.length) console.log(`${model.questions.length} open questions (run "show" to list them)`);
  finish(model);
}
main().catch(e => { console.error('Error: ' + e.message); process.exitCode = 1; });
