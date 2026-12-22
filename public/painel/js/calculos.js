// Contas do painel: funções puras, testadas em test/painel.test.js.

// ---------- Datas (texto AAAA-MM-DD, sem fuso) ----------
export const hojeSP = (agora = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
const emData = (iso) => new Date(`${iso}T12:00:00Z`);
export function somaDias(iso, n) { const d = emData(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function somaMeses(iso, n) {
  const [a, m, dia] = iso.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}
export const mesDe = (iso) => iso.slice(0, 7);
export const diasEntre = (a, b) => Math.round((emData(b) - emData(a)) / 86400000);
export const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
export const diaMes = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
export const mesCurto = (mes) => MESES[Number(mes.slice(5, 7)) - 1].slice(0, 3);

// ---------- Funil ----------
export const RESPONDERAM = ['conversando', 'recusou', 'fechou'];

export function filtrar(grupos, { canal, nicho, cidade, de, ate } = {}) {
  return grupos.filter((g) => (!canal || (g.canal || 'sem') === canal) && (!nicho || g.nicho === nicho) && (!cidade || g.cidade === cidade)
    && (!de || (g.chamado && g.chamado >= de)) && (!ate || (g.chamado && g.chamado <= ate)));
}

export function resumo(grupos) {
  const r = { chamados: 0, aguardando: 0, conversando: 0, recusou: 0, fechou: 0, responderam: 0, semData: 0 };
  for (const g of grupos) {
    r.chamados += g.n;
    r[g.situacao] += g.n;
    if (RESPONDERAM.includes(g.situacao)) r.responderam += g.n;
    if (!g.chamado) r.semData += g.n;
  }
  return r;
}

// A mesma cidade pode ter sido salva como "Goiânia, GO", "Goiania, GO" ou "Goiânia, Goiás". Aqui viram uma só.
const ESTADOS = { acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO' };
const semAcento = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function juntarCidades(grupos) {
  const nomes = new Map();
  const partes = (cidade) => {
    const p = cidade.split(',').map((x) => x.trim()).filter(Boolean);
    const uf = p.length > 1 && ESTADOS[semAcento(p.at(-1))];
    if (uf) p[p.length - 1] = uf;
    const nome = p.join(', ');
    return { nome, chave: semAcento(nome) };
  };
  const acentos = (t) => t.normalize('NFD').length - t.length;
  for (const g of grupos) {
    if (!g.cidade) continue;
    const { nome, chave } = partes(g.cidade); const atual = nomes.get(chave);
    if (!atual || acentos(nome) > acentos(atual)) nomes.set(chave, nome);
  }
  return grupos.map((g) => (g.cidade ? { ...g, cidade: nomes.get(partes(g.cidade).chave) } : g));
}

export function porChave(grupos, chave) {
  const m = new Map();
  for (const g of grupos) { const k = g[chave] || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(g); }
  return [...m].map(([nome, gs]) => ({ nome, ...resumo(gs) })).sort((a, b) => b.chamados - a.chamados || a.nome.localeCompare(b.nome, 'pt-BR'));
}

// Quantos por dia (ou por semana, se passar de 62 dias). `campo` = 'chamado' ou 'respondeu'.
export function serie(grupos, campo, de, ate) {
  const passo = diasEntre(de, ate) > 62 ? 7 : 1;
  const pontos = [];
  for (let d = de; d <= ate; d = somaDias(d, passo)) pontos.push({ dia: d, fim: passo === 7 ? somaDias(d, 6) : d, n: 0 });
  for (const g of grupos) {
    if (!g[campo] || g[campo] < de || g[campo] > ate) continue;
    pontos[Math.floor(diasEntre(de, g[campo]) / passo)].n += g.n;
  }
  return pontos;
}

export const pct = (parte, total) => (total > 0 ? (parte / total) * 100 : null);
export const pctTexto = (parte, total) => {
  const p = pct(parte, total);
  return p === null ? '—' : `${p.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
};

// Traduz a porcentagem para uma frase do dia a dia.
export function deCada(parte, total, quem, acao) {
  if (!total) return `Ainda não há ${quem} para calcular.`;
  if (!parte) return `Dos ${total} ${quem}, nenhum ${acao[0]} ainda.`;
  if (total < 10) return `${parte} de ${total} ${quem} ${parte === 1 ? acao[0] : acao[1]}.`;
  const base = parte / total < 0.1 ? 100 : 10;
  const n = Math.round((parte / total) * base);
  return `De cada ${base} ${quem}, cerca de ${n} ${n === 1 ? acao[0] : acao[1]}.`;
}

// ---------- Dinheiro (sempre somado em centavos) ----------
export const centavos = (v) => Math.round(Number(v || 0) * 100);
export const reais = (cent) => (cent / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Aceita "1.200", "1.200,50", "459,99", "459.99" e "R$ 350". Devolve centavos, ou null se não der para entender.
export function lerValor(texto) {
  let t = String(texto ?? '').replace(/R\$|\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

// Divide em parcelas mensais; os centavos que sobram vão na primeira.
export function parcelas(totalCent, n, primeiroVencimento) {
  const base = Math.floor(totalCent / n);
  return Array.from({ length: n }, (_, i) => ({ valor: i === 0 ? totalCent - base * (n - 1) : base, vencimento: somaMeses(primeiroVencimento, i) }));
}

export function situacaoCobranca(c, hoje) {
  if (c.pago_em) return 'paga';
  if (c.vencimento < hoje) return 'atrasada';
  return c.vencimento === hoje ? 'hoje' : 'aberta';
}

const soma = (lista) => lista.reduce((t, c) => t + centavos(c.valor), 0);
export function financas(cobrancas, clientes, hoje, mes = mesDe(hoje)) {
  const abertas = cobrancas.filter((c) => !c.pago_em);
  const recebidas = cobrancas.filter((c) => c.pago_em && mesDe(c.pago_em) === mes);
  const aReceber = abertas.filter((c) => mesDe(c.vencimento) === mes && c.vencimento >= hoje);
  const atrasadas = abertas.filter((c) => c.vencimento < hoje);
  const recorrentes = clientes.filter((c) => c.recorrente && c.situacao === 'ativo');
  return {
    recebido: soma(recebidas), nRecebidas: recebidas.length,
    aReceber: soma(aReceber), nAReceber: aReceber.length,
    atrasado: soma(atrasadas), nAtrasadas: atrasadas.length,
    recorrente: recorrentes.reduce((t, c) => t + centavos(c.valor_mensal), 0), nRecorrentes: recorrentes.length,
  };
}

export const proximas = (cobrancas, hoje, dias = 30) => cobrancas
  .filter((c) => !c.pago_em && c.vencimento <= somaDias(hoje, dias))
  .sort((a, b) => a.vencimento.localeCompare(b.vencimento));

// Tudo o que já entrou e já saiu, desde o primeiro lançamento. Só conta o que foi marcado como pago.
export function totais(cobrancas, gastos) {
  const entrou = cobrancas.filter((c) => c.pago_em); const saiu = gastos.filter((g) => g.pago_em);
  const desde = [...entrou, ...saiu].map((x) => x.pago_em).sort()[0] || null;
  return { ganho: soma(entrou), nGanho: entrou.length, gasto: soma(saiu), nGasto: saiu.length, sobra: soma(entrou) - soma(saiu), desde };
}

export function resumoGastos(gastos, fixos, hoje, mes = mesDe(hoje)) {
  const abertos = gastos.filter((g) => !g.pago_em); const pagos = gastos.filter((g) => g.pago_em && mesDe(g.pago_em) === mes);
  const aPagar = abertos.filter((g) => mesDe(g.vencimento) === mes && g.vencimento >= hoje); const atrasados = abertos.filter((g) => g.vencimento < hoje);
  const ativos = fixos.filter((f) => f.ativo);
  return {
    pago: soma(pagos), nPagos: pagos.length, aPagar: soma(aPagar), nAPagar: aPagar.length, atrasado: soma(atrasados), nAtrasados: atrasados.length,
    // O anual entra dividido por 12, para dar o custo real de um mês.
    fixoMensal: Math.round(ativos.reduce((t, f) => t + centavos(f.valor) / (f.periodo === 'anual' ? 12 : 1), 0)), nFixos: ativos.length,
  };
}

export function recebidoPorMes(cobrancas, mes, quantos = 6) {
  return Array.from({ length: quantos }, (_, i) => mesDe(somaMeses(`${mes}-01`, i - quantos + 1)))
    .map((m) => ({ mes: m, valor: soma(cobrancas.filter((c) => c.pago_em && mesDe(c.pago_em) === m)) }));
}

export function prazo(vencimento, hoje) {
  const d = diasEntre(hoje, vencimento);
  if (d === 0) return 'vence hoje';
  if (d === 1) return 'vence amanhã';
  if (d > 0) return `vence em ${d} dias`;
  return d === -1 ? 'atrasada há 1 dia' : `atrasada há ${-d} dias`;
}
