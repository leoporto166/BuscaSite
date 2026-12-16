// Overture Maps (Places): funções puras para transformar os registros em leads.
// Sem rede e sem dependências do navegador: usadas pelo script de importação (scripts/import-overture.mjs) e pelos testes.
import { computeScore, hasRealSite, isChain, normalizeUrl, nameKey } from './lib.js';

// Categorias do Overture usadas por nicho. Padrões ILIKE fixos (nunca vêm do usuário).
export const OVERTURE_CATEGORIES = {
  saude: { label: 'Clínica / dentista', patterns: ['%dentist%', '%dental_clinic%', '%orthodont%'] },
};

export function categorySql(niche) {
  const cfg = OVERTURE_CATEGORIES[niche];
  if (!cfg) throw new Error(`Nicho sem categoria Overture: ${niche}`);
  return cfg.patterns.map((p) => `taxonomy.primary ILIKE '${p}'`).join(' OR ');
}

const NON_PROFILE_SEGMENTS = new Set(['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'direct']);

// Handle do Instagram a partir de um link instagram.com/<handle>. Ignora posts e páginas do próprio app.
export function instagramHandle(value) {
  const url = normalizeUrl(value);
  if (!url) return null;
  const u = new URL(url);
  if (u.hostname.replace(/^www\./, '') !== 'instagram.com') return null;
  const seg = u.pathname.split('/').filter(Boolean)[0];
  if (!seg || NON_PROFILE_SEGMENTS.has(seg.toLowerCase())) return null;
  return /^[A-Za-z0-9._]{2,30}$/.test(seg) ? seg : null;
}

// Telefone a partir de um link wa.me / api.whatsapp.com (dígitos, com DDI). Null se não for WhatsApp.
export function whatsappPhone(value) {
  const url = normalizeUrl(value);
  if (!url) return null;
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, '');
  if (!['wa.me', 'api.whatsapp.com', 'web.whatsapp.com'].includes(host)) return null;
  const raw = u.searchParams.get('phone') || u.pathname.replace(/\//g, '');
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 10 ? digits : null;
}

// Separa contatos do registro: site próprio (se houver), Instagram e telefone (lista ou link de WhatsApp).
export function contactsFromOverture({ websites = [], socials = [], phones = [] } = {}) {
  const all = [...(websites || []), ...(socials || [])].filter(Boolean);
  let instagram = null;
  let waPhone = null;
  for (const v of all) {
    instagram = instagram || instagramHandle(v);
    waPhone = waPhone || whatsappPhone(v);
  }
  const site = (websites || []).map((v) => (hasRealSite(v) ? normalizeUrl(v) : null)).find(Boolean) || null;
  const phone = (phones || []).find(Boolean) || waPhone || null;
  return { website: site, instagram, phone, hasSite: Boolean(site) };
}

// Junta espaços e quebras de linha (inclusive a sequência literal "\n" que vem de alguns registros).
const clean = (s, n) => {
  if (typeof s !== 'string') return null;
  const v = s.replace(/(?:\\n|\s)+/g, ' ').trim();
  return v ? v.slice(0, n) : null;
};

// Converte um registro do Overture em lead. Devolve { lead } ou { skip: motivo }.
export function overtureLead(rec, { label, city, minConfidence = 0.5 } = {}) {
  const name = clean(rec.name, 120);
  if (!name) return { skip: 'sem_nome' };
  if (/closed/i.test(String(rec.operating_status || ''))) return { skip: 'fechado' };
  if (typeof rec.confidence === 'number' && rec.confidence < minConfidence) return { skip: 'baixa_confianca' };
  if (isChain({ name })) return { skip: 'rede' };
  const c = contactsFromOverture(rec);
  if (c.hasSite) return { skip: 'tem_site' };
  return {
    lead: {
      name,
      category: label ?? null,
      address: clean(rec.addr, 200),
      city: city ?? null,
      phone: c.phone ? String(c.phone).slice(0, 30) : null,
      website: null,
      instagram: c.instagram,
      source: 'overture',
      source_id: String(rec.id),
      has_site: false,
      score: computeScore({ hasSite: false, phone: c.phone }),
    },
  };
}

const digitsTail = (p) => String(p || '').replace(/\D/g, '').slice(-8);

// Remove duplicatas. Com telefone: mesmo telefone (últimos 8 dígitos) = mesmo negócio (nomes variam muito).
// Sem telefone: mesmo nome normalizado + mesmo endereço. Mantém a primeira ocorrência.
export function dedupeLeads(leads) {
  const seen = new Set();
  const out = [];
  for (const l of leads) {
    const key = l.phone ? `p:${digitsTail(l.phone)}` : `n:${nameKey(l.name)}|a:${nameKey(l.address)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(l);
  }
  return out;
}
