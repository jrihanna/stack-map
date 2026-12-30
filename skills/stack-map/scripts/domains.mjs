// Public domain records (RDAP). Only the domain name leaves the computer.
const get = async u => { const r = await fetch(u, { headers: { accept: 'application/rdap+json, application/json' }, signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
export function parseRdap(j) {
  const ev = a => (j.events || []).find(e => e.eventAction === a)?.eventDate?.slice(0, 10) || null;
  const reg = (j.entities || []).find(e => (e.roles || []).includes('registrar'));
  const fn = (reg?.vcardArray?.[1] || []).find(x => x[0] === 'fn')?.[3] || null;
  return { registrar: fn, expires: ev('expiration'), nameservers: (j.nameservers || []).map(n => (n.ldhName || '').toLowerCase()).filter(Boolean) };
}
export async function lookupAll(names, previous = {}, fetcher = get) {
  const out = {}; let boot;
  for (const full of names) {
    try {
      boot ||= await fetcher('https://data.iana.org/rdap/dns.json');
      const base = boot.services.find(([tlds]) => tlds.includes(full.split('.').pop()))?.[1]?.[0];
      if (!base) throw new Error('this ending has no public lookup service');
      let r, err;
      for (let l = full.split('.'); l.length >= 2 && !r; l = l.slice(1)) try { r = { registeredAs: l.join('.'), ...parseRdap(await fetcher(`${base.replace(/\/$/, '')}/domain/${l.join('.')}`)) }; } catch (e) { err = e; }
      if (!r) throw err;
      out[full] = { ...r, checked: new Date().toISOString().slice(0, 10) };
    } catch (e) { out[full] = previous[full]?.expires ? { ...previous[full], error: String(e.message) } : { error: String(e.message) }; }
  }
  return out;
}
