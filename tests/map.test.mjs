import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseRdap, lookupAll } from '../skills/stack-map/scripts/domains.mjs';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '../skills/stack-map/scripts/map.mjs');
const setup = tree => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-')), root = path.join(base, 'code'), home = path.join(base, 'data');
  for (const [f, c] of Object.entries(tree)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), typeof c === 'string' ? c : JSON.stringify(c)); }
  const go = (a, env = {}) => spawnSync('node', [CLI, ...a], { encoding: 'utf8', env: { ...process.env, STACK_MAP_HOME: home, STACK_MAP_TODAY: '2026-12-30', ...env } });
  const run = (...a) => { const r = go(a); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const model = env => JSON.parse(go(['show', '--json'], env).stdout);
  return { root, home, run, go, model, scan: () => run('scan', root, '--offline'), write: (f, c) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), typeof c === 'string' ? c : JSON.stringify(c)); } };
};
const pkg = (name, ...d) => ({ name, dependencies: Object.fromEntries(d.map(x => [x, '1'])) });
const link = (m, p, s) => m.links.find(l => l.project === p && l.service === s);

test('secret values never reach any output or saved file', () => {
  const t = setup({ 'shop/package.json': pkg('shop', 'stripe'), 'shop/.env': 'OPENAI_API_KEY=FAKEVALUEONE\nexport ANTHROPIC_API_KEY="FAKEVALUETWO"\nSTUFF: yamlsecret\nMULTI="line1\nPRIVATEBODY"' });
  const out = t.scan(), all = out + fs.readdirSync(t.home).map(f => fs.readFileSync(path.join(t.home, f), 'utf8')).join();
  for (const s of ['FAKEVALUEONE', 'FAKEVALUETWO', 'yamlsecret', 'PRIVATEBODY']) assert.ok(!all.includes(s), s);
  assert.ok(link(t.model(), 'shop', 'openai')); assert.ok(link(t.model(), 'shop', 'anthropic'));
});
test('finds .env files tracked by git, and ignores templates and untracked ones', () => {
  const t = setup({ 'a/package.json': pkg('a', 'openai'), 'a/.env': 'X=1', 'a/.env.example': 'X=', 'a/keys/up.p12': 'k', 'b/package.json': pkg('b', 'openai'), 'b/.env': 'X=1' });
  const git = (d, ...a) => execFileSync('git', ['-C', path.join(t.root, d), ...a], { stdio: 'pipe' });
  for (const d of ['a', 'b']) git(d, 'init', '-q'); git('a', 'add', '-A'); git('b', 'add', 'package.json');
  git('a', 'remote', 'add', 'origin', 'https://name:FAKEVALUE@github.com/me/a.git');
  let m = (t.scan(), t.model()); assert.equal(m.exposed.length, 1); assert.deepEqual(m.exposed[0].files, ['.env', 'keys/up.p12']); assert.equal(m.exposed[0].pushed, false);
  t.write('a/.git/refs/remotes/origin/main', 'x'); t.scan(); m = t.model(); assert.equal(m.exposed[0].pushed, true); assert.equal(m.exposed[0].remote, 'https://github.com/me/a');
  assert.ok(!fs.readFileSync(path.join(t.home, 'scan.json'), 'utf8').includes('FAKEVALUE'));
});
test('unreadable git index is reported, not treated as clean', () => {
  const t = setup({ 'a/package.json': pkg('a', 'openai'), 'a/.git/HEAD': 'ref: x', 'a/.git/index': 'garbage', 'w/package.json': pkg('w', 'openai'), 'w/.git': 'gitdir: elsewhere' });
  assert.match(t.scan(), /Could not check Git tracking in: .*a.*w/);
});
test('corrections survive rescans and always win', () => {
  const t = setup({ 'meal/package.json': pkg('meal', 'openai', 'firebase') }); t.scan();
  t.run('set', 'meal', 'firebase', '--plan', 'Spark'); t.run('remove', 'meal', 'openai'); t.run('project', 'meal', '--name', 'Meal planner'); t.scan();
  const m = t.model(); assert.equal(m.projects[0].name, 'Meal planner'); assert.equal(link(m, 'meal', 'firebase').plan, 'Spark'); assert.equal(link(m, 'meal', 'openai'), undefined);
  assert.ok(!m.questions.some(q => q.key === 'meal|openai'), 'no nagging while nothing changed');
  t.write('meal/new.js', 'fetch("https://api.openai.com/v1")'); t.scan();
  assert.ok(t.model().questions.some(q => /You said Meal planner doesn't use OpenAI/.test(q.text)));
});
test('asks when a confirmed service disappears, but not one the user added', () => {
  const t = setup({ 'a/package.json': pkg('a', 'stripe', 'openai') }); t.scan(); t.run('set', 'a', 'stripe', '--plan', 'Standard'); t.run('set', 'a', 'Fancy Mail', '--role', 'Email');
  t.write('a/package.json', pkg('a', 'openai')); t.scan(); const m = t.model();
  assert.ok(m.questions.some(q => /Stripe is no longer/.test(q.text))); assert.ok(!m.questions.some(q => /Fancy Mail is no longer/.test(q.text))); assert.equal(link(m, 'a', 'fancymail').role, 'Email');
});
test('likely Firebase plans, per project', () => {
  const t = setup({ 'a/firebase.json': { functions: [{ source: 'f' }] }, 'b/firebase.json': { hosting: { rewrites: [{ run: { serviceId: 'x' } }] } }, 'c/firebase.json': { hosting: {} } }); t.scan(); let m = t.model();
  assert.deepEqual(['a', 'b', 'c'].map(p => link(m, p, 'firebase').planStatus), ['likely', 'likely', 'unknown']); assert.ok(link(m, 'b', 'cloudrun'));
  t.run('confirm', 'a', 'firebase'); m = t.model(); assert.equal(link(m, 'a', 'firebase').planStatus, 'confirmed'); assert.equal(link(m, 'b', 'firebase').planStatus, 'likely');
});
test('a shared subscription is counted once', () => {
  const t = setup({ 'a/package.json': pkg('a', 'openai'), 'b/package.json': pkg('b', 'openai'), 'c/package.json': pkg('c', 'openai') }); t.scan();
  t.run('share', 'openai', 'a', 'b', '--account', 'main'); t.run('set', 'a', 'openai', '--cost', '20', '--currency', 'USD'); t.run('set', 'c', 'openai', '--cost', '120', '--currency', 'USD', '--period', 'year');
  const m = t.model(); assert.equal(m.monthly.USD, 30); assert.equal(link(m, 'b', 'openai').cost, 20);
});
test('groups copies and parts; separate, hide and merge work', () => {
  const u = '/ProjectSettings/ProjectVersion.txt', t = setup({ ['Game1' + u]: 'x', ['Game 2 - Copy (3)' + u]: 'x', ['Game 2' + u]: 'x', 'Game-Backend/package.json': pkg('functions', 'openai'), 'demo-x/package.json': pkg('demo-x', 'openai'), 'other/package.json': pkg('other', 'openai') });
  fs.utimesSync(path.join(t.root, 'Game1' + u), new Date('2026-01-01'), new Date('2026-01-01')); fs.utimesSync(path.join(t.root, 'Game 2 - Copy (3)' + u), new Date('2026-02-01'), new Date('2026-02-01')); t.scan();
  let m = t.model(), g = m.projects.find(p => p.id === 'game'); assert.equal(g.folders.length, 2); assert.equal(g.olderCopies.length, 2); assert.deepEqual(m.hidden.map(h => h.id), ['demox']);
  t.run('separate', 'Game-Backend'); m = t.model(); assert.equal(m.projects.find(p => p.id === 'game').folders.length, 1); assert.ok(m.projects.find(p => p.id === 'gamebackend'));
  t.run('set', 'other', 'openai', '--plan', 'Tier 1'); t.run('project', 'other', '--merge', 'game'); m = t.model(); assert.ok(!m.projects.find(p => p.id === 'other')); assert.equal(link(m, 'game', 'openai').plan, 'Tier 1');
});
test('past renewals raise a question; bad input changes nothing', () => {
  const t = setup({ 'a/package.json': pkg('a', 'openai') }); t.scan(); t.run('set', 'a', 'openai', '--renews', '2027-01-05'); assert.ok(!t.model().questions.some(q => /has passed/.test(q.text))); assert.ok(t.model({ STACK_MAP_TODAY: '2027-01-06' }).questions.some(q => /has passed/.test(q.text)));
  const before = fs.readFileSync(path.join(t.home, 'corrections.json'), 'utf8');
  for (const a of [['set', 'a', 'openai', '--renews', '2027-02-30'], ['set', 'nope', 'openai'], ['set', 'a', 'openai', '--cost', 'x', '--currency', 'USD'], ['set', 'a', 'openai', '--plna', 'x'], ['remove', 'a', 'stripe']]) assert.equal(t.go(a).status, 1, a.join(' '));
  assert.equal(fs.readFileSync(path.join(t.home, 'corrections.json'), 'utf8'), before);
  fs.writeFileSync(path.join(t.home, 'corrections.json'), '{bad'); assert.equal(t.go(['set', 'a', 'openai']).status, 1); assert.equal(fs.readFileSync(path.join(t.home, 'corrections.json'), 'utf8'), '{bad');
});
test('hostile names cannot inject into the page', () => {
  const t = setup({ 'x/package.json': pkg('</script><img src=x onerror=alert(1)>', 'openai') }); t.scan(); const h = fs.readFileSync(path.join(t.home, 'stack-map.html'), 'utf8'); assert.ok(!h.includes('<img src=x')); assert.equal(h.match(/<\/script>/g).length, 1);
});
test('domain records: parent fallback, failure keeps the old date', async () => {
  const rec = { events: [{ eventAction: 'expiration', eventDate: '2027-11-13T05:09:36Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'Some Registrar']]] }], nameservers: [{ ldhName: 'X.NS.CLOUDFLARE.COM' }] };
  assert.deepEqual(parseRdap(rec), { registrar: 'Some Registrar', expires: '2027-11-13', nameservers: ['x.ns.cloudflare.com'] });
  const f = async u => { if (u.includes('iana')) return { services: [[['com'], ['https://r.test/']]] }; if (u.endsWith('/domain/me.com')) return rec; throw new Error('HTTP 404'); };
  const r = await lookupAll(['app.me.com', 'x.zz', 'gone.com'], { 'gone.com': { expires: '2027-01-01' } }, f); assert.equal(r['app.me.com'].registeredAs, 'me.com'); assert.match(r['x.zz'].error, /no public lookup/); assert.equal(r['gone.com'].expires, '2027-01-01');
});
