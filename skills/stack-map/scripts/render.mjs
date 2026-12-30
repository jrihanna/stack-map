// Draws the model as one self-contained page. All text is inserted with textContent, never as HTML.
const W = 184, ROW = 19;
const month = d => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null;
const cut = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;

function nodes(m) {
  const P = m.projects.map(p => ({ kind: 'project', id: 'p:' + p.id, name: p.name, sub: p.stacks[0] || '', r: 56, w: 112, h: 112, p }));
  const S = {}, E = [], short = id => m.projects.find(p => p.id === id).name;
  const add = (key, role, name, pid, value, status, detail) => {
    const n = S[key] ||= { kind: 'service', id: key, role, name, rows: [], w: W };
    n.rows.push({ who: short(pid), value, status, detail });
    if (!E.some(e => e[0] === 'p:' + pid && e[1] === key)) E.push(['p:' + pid, key]);
  };
  const seen = new Set();
  for (const l of m.links) {
    const group = l.account ? m.links.filter(x => x.service === l.service && x.account === l.account) : [l], gk = l.service + '|' + (l.account || l.project);
    const bits = [l.plan ? l.plan + (l.planStatus === 'likely' ? ', likely' : '') : l.cost != null ? '' : l.use === 'likely' ? 'Used? Not sure' : l.free ? 'No subscription' : 'Plan unknown', l.cost != null ? `${l.currency} ${l.cost}/${l.period === 'year' ? 'yr' : 'mo'}` : ''].filter(Boolean);
    const detail = `${short(l.project)}: found in ${l.evidence.join('; ')}.` + (l.planWhy ? ` Plan is a guess because ${l.planWhy}.` : '') + (l.planStatus === 'confirmed' ? ` Plan confirmed ${month(l.confirmedOn)}.` : '') + (l.account ? ` Account: ${l.account}.` : '');
    if (seen.has(gk)) { S['s:' + l.service].rows.find(r => r.gk === gk).detail += ' ' + detail; E.push(['p:' + l.project, 's:' + l.service]); continue; }
    seen.add(gk); add('s:' + l.service, l.role, l.name, l.project, bits.join(', '), l.planStatus, detail);
    const row = S['s:' + l.service].rows.at(-1); row.gk = gk; row.who = group.map(x => short(x.project)).join(' + ');
    if (l.renews) row.value += `, ${month(l.renews)}`;
  }
  for (const d of m.domains) add('d:' + (d.registrar || 'unknown').toLowerCase(), 'Domain registrar', d.registrar || 'Registrar unknown', d.project, d.expires ? 'to ' + month(d.expires) : 'Expiry not found', d.expires ? 'confirmed' : 'unknown', `${short(d.project)}: ${d.domain}. ${d.expires ? 'Expires ' + month(d.expires) + '.' : 'Lookup: ' + (d.error || 'no expiry date published') + '.'}${d.registrarStatus === 'public record' ? ' Registrar name is from public records and may be a wholesaler.' : ''}`);
  const list = Object.values(S);
  for (const n of list) { n.shared = new Set(E.filter(e => e[1] === n.id).map(e => e[0])).size > 1; n.lines = n.rows.length > 1 || n.shared ? n.rows.flatMap(r => [cut(r.who, 28), cut(r.value, 28)]) : [cut(n.rows[0].value, 28)]; n.h = 56 + n.lines.length * ROW; }
  return { P, S: list, E };
}

// Deterministic layout: each connected group is arranged on its own, then the groups are packed in rows.
const GAPX = 22, GAPY = 20;
function separate(all, steps) {
  for (let t = 0; t < steps; t++) {
    let hit = false;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], ox = (a.w + b.w) / 2 + GAPX - Math.abs(b.x - a.x), oy = (a.h + b.h) / 2 + GAPY - Math.abs(b.y - a.y);
      if (ox <= 0.01 || oy <= 0.01) continue;
      hit = true;
      if (ox < oy) { const m = ox / 2 * (b.x >= a.x ? 1 : -1); a.x -= m; b.x += m; } else { const m = oy / 2 * (b.y >= a.y ? 1 : -1); a.y -= m; b.y += m; }
    }
    if (!hit) return;
  }
}
function arrange(P, S, E) {
  const all = [...P, ...S], by = Object.fromEntries(all.map(n => [n.id, n]));
  P.forEach((n, i) => { const a = 2 * Math.PI * i / P.length - Math.PI / 2, R = P.length > 1 ? 150 + 50 * P.length : 0; n.x = R * 1.4 * Math.cos(a); n.y = R * .7 * Math.sin(a); });
  const own = {};
  S.forEach(n => {
    const ps = E.filter(e => e[1] === n.id).map(e => by[e[0]]), cx = ps.reduce((t, p) => t + p.x, 0) / ps.length, cy = ps.reduce((t, p) => t + p.y, 0) / ps.length;
    if (ps.length > 1) { n.x = cx; n.y = cy; return; }
    const sib = S.filter(o => E.filter(e => e[1] === o.id).length === 1 && E.some(e => e[1] === o.id && e[0] === ps[0].id)), i = own[ps[0].id] = (own[ps[0].id] ?? -1) + 1;
    const out = P.length > 1 ? Math.atan2(cy, cx) : 0, a = P.length > 1 ? out + (sib.length > 1 ? (i / (sib.length - 1) - .5) * Math.PI * 1.3 : 0) : 2 * Math.PI * i / sib.length;
    n.x = cx + 200 * Math.cos(a); n.y = cy + 150 * Math.sin(a);
  });
  const N = 500;
  for (let t = 0; t < N; t++) {
    const k = 1 - t / N;
    for (const [a, b] of E) { const p = by[a], n = by[b], dx = n.x - p.x, dy = n.y - p.y, d = Math.hypot(dx, dy) || 1, f = (d - 165) / d * .08 * k; p.x += dx * f * .5; p.y += dy * f * .5; n.x -= dx * f; n.y -= dy * f; }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j], dx = b.x - a.x || .1, dy = b.y - a.y || .1, d = Math.hypot(dx, dy), f = Math.min(6, 9000 / (d * d)) * k / d; a.x -= dx * f; a.y -= dy * f; b.x += dx * f; b.y += dy * f; }
    for (const n of all) { n.x *= 1 - .002 * k; n.y *= 1 - .006 * k; }
    separate(all, 1);
  }
  separate(all, 2000);
  const x0 = Math.min(...all.map(n => n.x - n.w / 2)), y0 = Math.min(...all.map(n => n.y - n.h / 2));
  for (const n of all) { n.x -= x0; n.y -= y0; }
  return { all, w: Math.max(...all.map(n => n.x + n.w / 2)), h: Math.max(...all.map(n => n.y + n.h / 2)) };
}
function layout({ P, S, E }) {
  const group = {}, join = (a, b) => { for (const k in group) if (group[k] === b) group[k] = a; };
  [...P, ...S].forEach(n => { group[n.id] = n.id; }); for (const [a, b] of E) if (group[a] !== group[b]) join(group[a], group[b]);
  const sets = [...new Set(Object.values(group))].map(k => arrange(P.filter(n => group[n.id] === k), S.filter(n => group[n.id] === k), E.filter(e => group[e[0]] === k))).sort((a, b) => b.w * b.h - a.w * a.h);
  const pad = 20, limit = Math.max(1190, ...sets.map(s => s.w)); let x = pad, y = pad, rowH = 0, width = 0;
  for (const s of sets) {
    if (x > pad && x + s.w > limit + pad) { x = pad; y += rowH + 40; rowH = 0; }
    for (const n of s.all) { n.x = Math.round(n.x + x); n.y = Math.round(n.y + y); }
    x += s.w + 50; rowH = Math.max(rowH, s.h); width = Math.max(width, x - 50 + pad);
  }
  return { P, S, E, width: Math.round(width), height: Math.round(y + rowH + pad) };
}

// Tab colour by type of service. The role text always says the same thing, so colour is never the only cue.
const typeOf = role => /\bAI\b/i.test(role) ? 'ai' : /domain|dns/i.test(role) ? 'dom' : /database|cache|search|content/i.test(role) && !/backend/i.test(role) ? 'data' : /host|backend|cloud|server/i.test(role) ? 'host' : /pay/i.test(role) ? 'pay' : /sign-in|email|sms|365/i.test(role) ? 'acct' : 'tool';
export function render(m) {
  const g = m.projects.length ? layout(nodes(m)) : { P: [], S: [], E: [], width: 600, height: 80 };
  const slim = n => ({ kind: n.kind, id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, r: n.r, name: n.name, sub: n.sub, role: n.role, type: n.role && typeOf(n.role), lines: n.lines, multi: n.rows && (n.rows.length > 1 || n.shared), shared: n.shared, detail: n.kind === 'project' ? [`Built with ${n.p.stacks.join(', ') || 'an unknown stack'}. Last changed ${month(n.p.lastActive) || 'unknown'}.`, ...n.p.folders, n.p.olderCopies.length ? `${n.p.olderCopies.length} older copies ignored.` : ''].filter(Boolean) : n.rows.map(r => r.detail) });
  const dates = [...m.domains.filter(d => d.expires).map(d => [d.expires, d.domain, 'domain']), ...m.links.filter(l => l.renews).map(l => [l.renews, l.name, m.projects.find(p => p.id === l.project).name])].sort((a, b) => a[0] < b[0] ? -1 : 1);
  const data = { nodes: [...g.P, ...g.S].map(slim), edges: g.E, width: g.width, height: g.height, dates: dates.map(d => [month(d[0]), d[1], d[2]]), exposed: m.exposed, questions: m.questions.map(q => q.text), hidden: m.hidden, monthly: Object.entries(m.monthly).map(([c, n]) => `${c} ${n.toFixed(2)}`), generated: month(m.scannedAt.slice(0, 10)) };
  const safe = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return PAGE.replace('"__DATA__"', () => safe);
}

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Stack map</title><style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1c1c1a;--mut:#5f5e5a;--line:#b9b8b2;--rule:#e4e3dd;--pf:#eeedfe;--ps:#534ab7;--pt:#3c3489;--sf:#f5f4f0;--ss:#8a8983;--hf:#faece7;--hs:#993c1d;--ht:#712b13;--wf:#fcebeb;--wt:#791f1f}
@media(prefers-color-scheme:dark){:root{--bg:#1d1d1b;--fg:#edece6;--mut:#b0aea5;--line:#66655f;--rule:#3a3936;--pf:#3c3489;--ps:#afa9ec;--pt:#eeedfe;--sf:#2b2b29;--ss:#7c7b75;--hf:#5a2412;--hs:#f0997b;--ht:#faece7;--wf:#501313;--wt:#f7c1c1}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
header,main>section{max-width:1280px;margin:0 auto;padding:16px 24px}h1{font-size:24px;margin:0}h2{font-size:17px;margin:0 0 6px}p{margin:0 0 6px}.mut{color:var(--mut)}
#warn{background:var(--wf);color:var(--wt);border-radius:8px;padding:12px 16px;margin-top:12px}#warn code{overflow-wrap:anywhere}
#wrap{position:relative;margin:0 24px;border:1px solid var(--rule);border-radius:8px;overflow:hidden}svg{display:block;width:100%;height:72vh;min-height:360px;touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none}svg.drag,svg.drag g.n{cursor:grabbing}#zoom{position:absolute;right:12px;top:12px;display:flex;gap:6px}#zoom button{min-width:40px;height:40px;padding:0 12px;border:1px solid var(--ss);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit;font-size:16px;cursor:pointer}
line{stroke:var(--line);stroke-width:1.5}g.n{cursor:pointer;outline-offset:3px}g.n text{fill:var(--fg);font-size:13px;text-anchor:middle}g.n .t{font-size:16px;font-weight:600}g.n .m{fill:var(--mut)}g.n .b{font-weight:600}
.project circle{fill:var(--pf);stroke:var(--ps);stroke-width:1.5}.project text{fill:var(--pt)!important}.service rect{fill:var(--sf);stroke:var(--ss)}.shared rect{fill:var(--hf);stroke:var(--hs)}.shared text{fill:var(--ht)!important}
.y-ai{--tf:#e6f1fb;--ts:#378add;--tt:#0c447c}.y-host{--tf:#eaf3de;--ts:#639922;--tt:#27500a}.y-data{--tf:#e1f5ee;--ts:#1d9e75;--tt:#085041}.y-dom{--tf:#faeeda;--ts:#ba7517;--tt:#633806}.y-pay{--tf:#fbeaf0;--ts:#d4537e;--tt:#72243e}.y-acct{--tf:#f1eefc;--ts:#7f77dd;--tt:#3c3489}.y-tool{--tf:#ffffff;--ts:#878787;--tt:#444444}@media(prefers-color-scheme:dark){.y-ai{--tf:#0c2f55;--ts:#85b7eb;--tt:#e6f1fb}.y-host{--tf:#22400c;--ts:#97c459;--tt:#eaf3de}.y-data{--tf:#08402f;--ts:#5dcaa5;--tt:#e1f5ee}.y-dom{--tf:#4f2d06;--ts:#ef9f27;--tt:#faeeda}.y-pay{--tf:#571a2f;--ts:#ed93b1;--tt:#fbeaf0}.y-acct{--tf:#2f2a68;--ts:#afa9ec;--tt:#eeedfe}.y-tool{--tf:#333331;--ts:#b3b3b3;--tt:#efefef}}.service rect.tag{fill:var(--tf);stroke:var(--ts);stroke-width:1.5}g.n text.tag{fill:var(--tt)!important}.dim{opacity:.28}line.dim{opacity:.06}#panel{min-height:96px;border-top:1px solid var(--rule);overflow-wrap:anywhere}.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:24px;border-top:1px solid var(--rule)}ul,ol{margin:0;padding-left:20px}li{margin-bottom:4px}
</style></head><body><header><h1>Stack map</h1><p class="mut" id="sub"></p><div id="warn" hidden></div></header>
<main><div id="wrap"><svg id="g" role="group" aria-label="Projects and the services they use"></svg><div id="zoom"><button id="zin" aria-label="Zoom in">+</button><button id="zout" aria-label="Zoom out">−</button><button id="zfit">Show all</button></div></div><p class="mut" style="padding:8px 24px 0;margin:0">Drag to move, scroll or pinch to zoom, click a node for its details.</p>
<section id="panel" aria-live="polite"></section><section class="cols" id="cols"></section></main>
<script>
const D="__DATA__",$=i=>document.getElementById(i),NS='http://www.w3.org/2000/svg';
const el=(t,a,p,x)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);if(x!=null)e.textContent=x;p.appendChild(e);return e};
const h=(t,x,p)=>{const e=document.createElement(t);if(x!=null)e.textContent=x;p.appendChild(e);return e};
$('sub').textContent='Scanned '+D.generated+'. Purple circles are projects, orange boxes are services shared by several projects.'+(D.monthly.length?' Known monthly cost: '+D.monthly.join(' + ')+'.':'');
if(D.exposed.length){const w=$('warn');w.hidden=false;h('strong','Secret files tracked by Git',w);for(const x of D.exposed){const p=h('p',x.project+': ',w);h('code',x.files.join(', '),p);p.append(x.pushed?'. This repo has been pushed to '+x.remote+', so treat them as exposed and replace those keys.':'. No sign of a push. Stop tracking them before you push.')}}
const g=$('g'),by={},N={},L=[];D.nodes.forEach(n=>by[n.id]=n);
for(const [a,b] of D.edges){const p=by[a],s=by[b];L.push([a,b,el('line',{x1:p.x,y1:p.y,x2:s.x,y2:s.y},g)])}
function clear(){for(const k in N){N[k].classList.remove('dim');N[k].setAttribute('aria-pressed','false')}L.forEach(l=>l[2].classList.remove('dim'));const p=$('panel');p.replaceChildren();h('p','Select a node to see where its details came from. To correct something, tell your assistant, for example: "Lantern is on the free Neon plan".',p).className='mut'}
let cur=null;function pick(id){if(cur===id){cur=null;return clear()}cur=id;const on=new Set([id]);L.forEach(([a,b,l])=>{const y=a===id||b===id;l.classList.toggle('dim',!y);if(y){on.add(a);on.add(b)}});for(const k in N){N[k].classList.toggle('dim',!on.has(k));N[k].setAttribute('aria-pressed',k===id)}const p=$('panel');p.replaceChildren();h('h2',by[id].name,p);by[id].detail.forEach(t=>h('p',t,p))}
for(const n of D.nodes){const e=el('g',{class:'n '+n.kind+(n.shared?' shared':'')+(n.type?' y-'+n.type:''),tabindex:0,role:'button','aria-pressed':'false','aria-label':[n.role,n.name,n.sub,...(n.lines||[])].filter(Boolean).join(', ')},g);N[n.id]=e;
if(n.kind==='project'){el('circle',{cx:n.x,cy:n.y,r:n.r,style:'paint-order:stroke'},e);const w=n.name.split(' ');let a=n.name,b=null;if(n.name.length>12&&w.length>1){const m=Math.ceil(w.length/2);a=w.slice(0,m).join(' ');b=w.slice(m).join(' ')}const s=x=>x.length>13?x.slice(0,12)+'…':x;el('text',{class:'t',x:n.x,y:n.y+(b?-10:-1)},e,s(a));if(b)el('text',{class:'t',x:n.x,y:n.y+9},e,s(b));el('text',{x:n.x,y:n.y+(b?28:19)},e,n.sub)}
else{const y=n.y-n.h/2+13;el('rect',{x:n.x-n.w/2,y:y,width:n.w,height:n.h-13,rx:8},e);const tab=el('rect',{class:'tag',y:y-12,height:24,rx:12},e),t=el('text',{class:'tag',x:n.x,y:y+4.5},e,n.role.length>24?n.role.slice(0,23)+'…':n.role),tw=Math.min(n.w-8,(t.getComputedTextLength()||n.role.length*7)+22);tab.setAttribute('x',n.x-tw/2);tab.setAttribute('width',tw);el('text',{class:'t',x:n.x,y:y+33},e,n.name.length>21?n.name.slice(0,20)+'…':n.name);n.lines.forEach((t,i)=>el('text',{class:n.multi&&i%2===0?'b':'m',x:n.x,y:y+33+(i+1)*19},e,t))}
e.addEventListener('click',()=>pick(n.id));e.addEventListener('keydown',k=>{if(k.key==='Enter'||k.key===' '){k.preventDefault();pick(n.id)}else if(k.key==='Escape'){cur=null;clear()}})}
const V={x:0,y:0,s:1},size=()=>{const b=g.getBoundingClientRect();return{w:b.width||800,h:b.height||500,l:b.left,t:b.top}};let touched=false;
const fitScale=()=>{const z=size();return Math.min(z.w/D.width,z.h/D.height,1.5)};
function draw(){const z=size(),w=z.w/V.s,h=z.h/V.s,m=80/V.s;V.x=Math.min(D.width-m,Math.max(m-w,V.x));V.y=Math.min(D.height-m,Math.max(m-h,V.y));g.setAttribute('viewBox',V.x+' '+V.y+' '+w+' '+h)}
function fit(){const z=size();V.s=fitScale();V.x=(D.width-z.w/V.s)/2;V.y=(D.height-z.h/V.s)/2;touched=false;draw()}
function zoom(f,cx,cy){const z=size(),px=cx-z.l,py=cy-z.t,o=V.s;V.s=Math.min(3,Math.max(fitScale()*.7,o*f));V.x+=px/o-px/V.s;V.y+=py/o-py/V.s;touched=true;draw()}
const mid=f=>{const z=size();zoom(f,z.l+z.w/2,z.t+z.h/2)};$('zin').onclick=()=>mid(1.35);$('zout').onclick=()=>mid(1/1.35);$('zfit').onclick=fit;
g.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-Math.max(-120,Math.min(120,e.deltaY*(e.deltaMode?30:1)))*.0025),e.clientX,e.clientY)},{passive:false});
const T=new Map();let moved=0;
g.addEventListener('pointerdown',e=>{if(e.button)return;if(!T.size)moved=0;T.set(e.pointerId,[e.clientX,e.clientY])});
addEventListener('pointermove',e=>{const a=T.get(e.pointerId);if(!a)return;const b=[e.clientX,e.clientY];if(T.size===1){moved+=Math.hypot(b[0]-a[0],b[1]-a[1]);if(moved>4){g.classList.add('drag');V.x-=(b[0]-a[0])/V.s;V.y-=(b[1]-a[1])/V.s;touched=true;draw()}}else{moved=99;const o=[...T].find(t=>t[0]!==e.pointerId)[1],d=Math.hypot(a[0]-o[0],a[1]-o[1])||1;V.x-=(b[0]-a[0])/2/V.s;V.y-=(b[1]-a[1])/2/V.s;zoom(Math.hypot(b[0]-o[0],b[1]-o[1])/d,(b[0]+o[0])/2,(b[1]+o[1])/2)}T.set(e.pointerId,b)});
for(const t of ['pointerup','pointercancel'])addEventListener(t,e=>{T.delete(e.pointerId);if(!T.size)g.classList.remove('drag')});
g.addEventListener('click',e=>{if(moved>4&&e.detail){e.stopPropagation();e.preventDefault()}},true);
g.addEventListener('focusin',e=>{const n=D.nodes.find(n=>N[n.id]===e.target);if(!n||!e.target.matches(':focus-visible'))return;const z=size(),w=z.w/V.s,h=z.h/V.s;if(n.x-n.w/2<V.x||n.x+n.w/2>V.x+w||n.y-n.h/2<V.y||n.y+n.h/2>V.y+h){V.x=n.x-w/2;V.y=n.y-h/2;touched=true;draw()}});
new ResizeObserver(()=>touched?draw():fit()).observe(g);fit();
clear();const c=$('cols');const box=(t,items,tag)=>{if(!items.length)return;const d=h('div',null,c);h('h2',t,d);const u=h(tag||'ul',null,d);items.forEach(x=>h('li',x,u))};
box('Coming up',D.dates.map(d=>d[0]+': '+d[1]+' ('+d[2]+')'));box('Still to check',D.questions,'ol');box('Hidden projects',D.hidden.map(x=>x.name+' ('+x.why+')'));
</script></body></html>`;
