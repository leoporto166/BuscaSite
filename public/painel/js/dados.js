// Conversa com o Supabase. A proteção real está nas políticas RLS do banco (supabase/painel.sql).
const ok = ({ data, error }) => {
  if (error) {
    if (/painel_|clientes|cobrancas|gastos/.test(error.message) && /find|exist/.test(error.message)) throw new Error('Falta rodar o supabase/painel.sql no Supabase.');
    throw new Error(error.message);
  }
  return data;
};

export function criarDados(sb) {
  async function todas(montar) {
    const linhas = [];
    for (let de = 0; ; de += 1000) {
      const parte = ok(await montar().range(de, de + 999));
      linhas.push(...parte);
      if (parte.length < 1000) return linhas;
    }
  }
  return {
    entrar: async (email, password) => { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw new Error('E-mail ou senha inválidos'); },
    sair: () => sb.auth.signOut({ scope: 'local' }),
    sessao: async () => (await sb.auth.getSession()).data.session,
    aoMudarLogin: (cb) => sb.auth.onAuthStateChange((_e, s) => cb(s)),

    funil: async () => ok(await sb.rpc('painel_funil')),
    descartados: () => todas(() => sb.from('leads').select('id,name,category,city,channel,discard_reason').eq('status', 'descartado').order('id', { ascending: false })),
    motivoDescarte: async (id, motivo) => ok(await sb.from('leads').update({ discard_reason: motivo || null }).eq('id', id).select('id').single()),

    gerarLancamentos: async () => { ok(await sb.rpc('painel_gerar_mensalidades')); ok(await sb.rpc('painel_gerar_gastos')); },
    clientes: () => todas(() => sb.from('clientes').select('*').order('nome').order('id')),
    cobrancas: () => todas(() => sb.from('cobrancas').select('*').eq('cancelada', false).order('vencimento').order('id')),

    async criarCliente(cliente, cobrancas) {
      const novo = ok(await sb.from('clientes').insert(cliente).select('*').single());
      if (cobrancas.length) {
        const { error } = await sb.from('cobrancas').insert(cobrancas.map((c) => ({ ...c, cliente_id: novo.id })));
        if (error) { await sb.from('clientes').delete().eq('id', novo.id); throw new Error(error.message); }
      }
      return novo;
    },
    // Se a mensalidade mudou, refaz só as que ainda não venceram nem foram pagas. O passado fica como está.
    async editarCliente(id, cliente, refazerDesde) {
      ok(await sb.from('clientes').update(cliente).eq('id', id).select('id').single());
      if (refazerDesde) ok(await sb.from('cobrancas').delete().eq('cliente_id', id).eq('tipo', 'mensalidade').eq('cancelada', false).is('pago_em', null).gte('vencimento', refazerDesde));
    },
    excluirCliente: async (id) => ok(await sb.from('clientes').delete().eq('id', id)),

    // o que apagar das cobranças em aberto: 'futuras' (a partir de hoje) ou 'todas' (inclusive atrasadas)
    async cancelarMensalidade(id, hoje, apagar, encerrar) {
      ok(await sb.from('clientes').update({ recorrente: false, cancelado_em: hoje, ...(encerrar ? { situacao: 'encerrado' } : {}) }).eq('id', id).select('id').single());
      const q = sb.from('cobrancas').delete().eq('cliente_id', id).eq('tipo', 'mensalidade').eq('cancelada', false).is('pago_em', null);
      ok(await (apagar === 'todas' ? q : q.gte('vencimento', hoje)));
    },
    // Marca como pago, no dia do vencimento, tudo o que já venceu. `campo` = 'cliente_id' ou 'fixo_id'.
    async quitarVencidos(tabela, campo, id, hoje) {
      let q = sb.from(tabela).select('id,vencimento').eq(campo, id).eq('cancelada', false).is('pago_em', null);
      if (tabela === 'cobrancas') q = q.eq('tipo', 'mensalidade');
      for (const l of ok(await q).filter((x) => x.vencimento <= hoje)) ok(await sb.from(tabela).update({ pago_em: l.vencimento }).eq('id', l.id).select('id').single());
    },

    gastos: () => todas(() => sb.from('gastos').select('*').eq('cancelada', false).order('vencimento').order('id')),
    gastosFixos: () => todas(() => sb.from('gastos_fixos').select('*').order('descricao').order('id')),
    criarGasto: async (g) => ok(await sb.from('gastos').insert(g).select('*').single()),
    editarGasto: async (id, campos) => ok(await sb.from('gastos').update(campos).eq('id', id).select('id').single()),
    excluirGasto: async (g) => ok(await (g.fixo_id ? sb.from('gastos').update({ cancelada: true }).eq('id', g.id) : sb.from('gastos').delete().eq('id', g.id))),
    criarFixo: async (f) => ok(await sb.from('gastos_fixos').insert(f).select('*').single()),
    // Mudar ou cancelar um gasto fixo refaz só o que ainda não venceu nem foi pago.
    async editarFixo(id, campos, hoje) {
      ok(await sb.from('gastos_fixos').update(campos).eq('id', id).select('id').single());
      ok(await sb.from('gastos').delete().eq('fixo_id', id).eq('cancelada', false).is('pago_em', null).gte('vencimento', hoje));
    },
    async excluirFixo(id) {
      ok(await sb.from('gastos').delete().eq('fixo_id', id).is('pago_em', null));
      ok(await sb.from('gastos_fixos').delete().eq('id', id));
    },

    criarCobrancas: async (linhas) => ok(await sb.from('cobrancas').insert(linhas)),
    editarCobranca: async (id, campos) => ok(await sb.from('cobrancas').update(campos).eq('id', id).select('id').single()),
    // Mensalidade excluída fica marcada, senão seria criada de novo na próxima abertura do painel.
    excluirCobranca: async (c) => ok(await (c.competencia
      ? sb.from('cobrancas').update({ cancelada: true }).eq('id', c.id)
      : sb.from('cobrancas').delete().eq('id', c.id))),
  };
}
