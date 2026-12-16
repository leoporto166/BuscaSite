import { STATUSES, CHANNELS } from './lib.js';

const EDITABLE = ['status', 'channel', 'notes', 'ai_summary', 'ai_offer', 'ai_message'];

const check = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

// Remove caracteres com significado na sintaxe de filtros do PostgREST.
const safeLike = (s) => String(s).replace(/[,()*%\\"'`:]/g, ' ').trim().slice(0, 100);

// `sb` = cliente supabase-js criado com a chave PUBLISHABLE. A segurança real está nas políticas RLS do banco.
export function createApi(sb) {
  const userId = async () => {
    const { data } = await sb.auth.getSession();
    if (!data.session) throw new Error('Sessão expirada. Entre novamente.');
    return data.session.user.id;
  };

  return {
    signIn: async (email, password) => {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error('E-mail ou senha inválidos');
    },
    signOut: () => sb.auth.signOut(),
    getSession: async () => (await sb.auth.getSession()).data.session,
    onAuth: (cb) => sb.auth.onAuthStateChange((_event, session) => cb(session)),

    async insertLeads(leads) {
      if (!leads.length) return { inserted: 0, existing: 0 };
      const uid = await userId();
      const rows = leads.map((l) => ({
        user_id: uid, name: l.name, category: l.category ?? null, address: l.address ?? null, city: l.city ?? null,
        phone: l.phone ?? null, website: l.website ?? null, instagram: l.instagram ?? null,
        source: l.source, source_id: l.source_id, has_site: Boolean(l.has_site), score: l.score ?? 0,
        ai_summary: l.ai_summary ?? null, ai_offer: l.ai_offer ?? null, ai_message: l.ai_message ?? null,
      }));
      const data = check(await sb.from('leads').upsert(rows, { onConflict: 'user_id,source,source_id', ignoreDuplicates: true }).select('id'));
      return { inserted: data.length, existing: rows.length - data.length };
    },

    async listLeads({ status, q, category } = {}) {
      const term = q ? safeLike(q) : '';
      // O Supabase devolve no máximo 1000 linhas por consulta: busca em páginas (teto de 20 mil leads).
      const PAGE = 1000;
      const all = [];
      for (let from = 0; from < 20000; from += PAGE) {
        let query = sb.from('leads').select('*').order('score', { ascending: false }).order('id', { ascending: false }).range(from, from + PAGE - 1);
        if (status && STATUSES.includes(status)) query = query.eq('status', status);
        if (category) query = query.eq('category', category);
        if (term) query = query.or(['name', 'address', 'category', 'instagram'].map((c) => `${c}.ilike.%${term}%`).join(','));
        const rows = check(await query);
        all.push(...rows);
        if (rows.length < PAGE) break;
      }
      return all;
    },

    // IDs já salvos de uma fonte e categoria: deixa a busca trazer só os próximos.
    async sourceIds(source, category) {
      const ids = new Set();
      for (let from = 0; ; from += 1000) {
        const rows = check(await sb.from('leads').select('source_id').eq('source', source).eq('category', category).order('id').range(from, from + 999));
        for (const r of rows) ids.add(r.source_id);
        if (rows.length < 1000) return ids;
      }
    },

    async updateLead(id, fields) {
      const patch = {};
      for (const k of EDITABLE) {
        if (fields[k] === undefined) continue;
        if (k === 'status' && !STATUSES.includes(fields[k])) throw new Error('Status inválido');
        if (k === 'channel' && fields[k] !== null && !Object.hasOwn(CHANNELS, fields[k])) throw new Error('Canal inválido');
        patch[k] = fields[k] === null ? null : String(fields[k]).slice(0, 4000);
      }
      return check(await sb.from('leads').update(patch).eq('id', id).select('*').maybeSingle());
    },

    async deleteLead(id) {
      check(await sb.from('leads').delete().eq('id', id));
    },

    async categories() {
      const data = check(await sb.from('leads').select('category').not('category', 'is', null).limit(1000));
      return [...new Set(data.map((r) => r.category))].sort();
    },

    async isCached(key, maxAgeDays) {
      const since = new Date(Date.now() - maxAgeDays * 86400000).toISOString();
      return Boolean(check(await sb.from('search_cache').select('key').eq('key', key).gte('created_at', since).maybeSingle()));
    },

    async markCached(key) {
      const uid = await userId();
      check(await sb.from('search_cache').upsert({ user_id: uid, key, created_at: new Date().toISOString() }));
    },
  };
}
