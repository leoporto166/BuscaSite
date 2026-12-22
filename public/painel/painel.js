import * as K from './js/calculos.js';
import { $, h, erroTexto, avisar, vazio, medidor, barraDividida, graficoLinha, rosca, colunasDuplas, abrirJanela, campo, escolha } from './js/ui.js';
import { criarDados } from './js/dados.js';

const CANAIS = { whatsapp: ['WhatsApp', 'verde'], instagram: ['Instagram', 'azul'], email: ['E-mail', 'marinho'], sem: ['Sem canal', 'cinza'] };
const FORMAS = { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro', boleto: 'Boleto', transferencia: 'Transferência', outro: 'Outro' };
const SITUACOES = { ativo: 'Ativo', pausado: 'Pausado', encerrado: 'Encerrado' };
const CATEGORIAS = { dominio: 'Domínio', hospedagem: 'Hospedagem', ferramentas: 'Ferramentas e assinaturas', anuncios: 'Anúncios', equipamento: 'Equipamento', impostos: 'Impostos e taxas', outro: 'Outro' };
const TIPOS = { servico: 'Serviço', mensalidade: 'Mensalidade', outro: 'Outro' };
const PERIODOS = [['tudo', 'Desde o começo'], ['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['mes', 'Este mês'], ['90', 'Últimos 90 dias']];
const SERVICOS = ['Landing Page', 'Site Profissional', 'Site Ultra', 'Cardápio Essencial', 'Cardápio Gestão', 'Cardápio Completo', 'Sistema sob medida'];

const cfg = window.BUSCASITE_CONFIG || {};
const dados = criarDados(window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }));

const tela = $('#tela');
const st = { sessao: null, filtros: { canal: '', nicho: '', cidade: '', periodo: 'tudo' }, linha: 'chamado', aba: 'mes', abaGasto: 'mes', mes: K.mesDe(K.hojeSP()), busca: '', funil: null, descartados: [], clientes: [], cobrancas: [], gastos: [], fixos: [] };

// ---------- Login e navegação ----------
const rota = () => (['geral', 'financas', 'clientes', 'gastos'].includes(location.hash.slice(2)) ? location.hash.slice(2) : 'geral');
let usuario = null;
function mudarSessao(s) {
  st.sessao = s;
  $('#view-login').hidden = Boolean(s); $('#view-app').hidden = !s;
  $('#user-email').textContent = s?.user.email || '';
  const id = s?.user.id || null;
  if (id === usuario) return;
  usuario = id;
  Object.assign(st, { funil: null, descartados: [], clientes: [], cobrancas: [], gastos: [], fixos: [] });
  tela.replaceChildren();
  if (id) carregar();
}
dados.aoMudarLogin((s) => setTimeout(() => mudarSessao(s)));
dados.sessao().then(mudarSessao);
window.addEventListener('hashchange', () => { desenhar(); window.scrollTo(0, 0); });
$('#logout').addEventListener('click', () => dados.sair());
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target); const msg = $('#login-msg'); const b = $('button', e.target);
  b.disabled = true; msg.textContent = 'Entrando...'; msg.className = 'msg';
  try { await dados.entrar(String(f.get('email')), String(f.get('password'))); msg.textContent = ''; e.target.reset(); } catch (err) { msg.textContent = erroTexto(err); msg.className = 'msg erro'; } finally { b.disabled = false; }
});

let carga = 0;
async function carregar() {
  const vez = ++carga;
  if (!st.funil) tela.replaceChildren(h('p', { class: 'carregando' }, 'Carregando seus dados...'));
  try {
    await dados.gerarLancamentos();
    const [funil, descartados, clientes, cobrancas, gastos, fixos] = await Promise.all([dados.funil(), dados.descartados(), dados.clientes(), dados.cobrancas(), dados.gastos(), dados.gastosFixos()]);
    if (vez !== carga || !usuario) return;
    funil.grupos = K.juntarCidades(funil.grupos);
    Object.assign(st, { funil, descartados, clientes, cobrancas, gastos, fixos });
    desenhar();
  } catch (e) {
    if (vez !== carga) return;
    if (st.funil) avisar(erroTexto(e), true);
    else tela.replaceChildren(vazio('Não consegui carregar os dados', erroTexto(e), h('button', { class: 'btn principal', type: 'button', onclick: carregar }, 'Tentar de novo')));
  }
}
// Ao voltar para a aba, atualiza: o BuscaSite pode ter mudado em outra janela.
document.addEventListener('visibilitychange', () => { if (!document.hidden && usuario && !$('#janela').open) carregar(); });

function desenhar() {
  for (const a of document.querySelectorAll('#nav a[data-rota]')) { const on = a.dataset.rota === rota(); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (!st.funil) return;
  tela.replaceChildren(...{ geral: telaGeral, financas: telaFinancas, clientes: telaClientes, gastos: telaGastos }[rota()]().flat().filter(Boolean));
}
const topo = (titulo, sub, ...acoes) => h('header', { class: 'topo' }, h('div', {}, h('h1', {}, titulo), h('p', { class: 'dica' }, sub)), h('div', { class: 'acoes' }, acoes));
const bloco = (titulo, sub, corpo, { classe = '', acao } = {}) => h('section', { class: `cartao ${classe}` }, h('div', { class: 'bloco-topo' }, h('div', {}, h('h2', {}, titulo), sub && h('p', { class: 'dica' }, sub)), acao), corpo);
const cartaoNumero = ({ nome, valor, conta, extra, escuro, barra, alerta }) => h('article', { class: `cartao numero${escuro ? ' escuro' : ''}${alerta ? ' alerta' : ''}` },
  h('h2', {}, nome), h('strong', {}, valor), barra, conta && h('p', { class: 'conta' }, conta), extra && h('p', { class: 'extra' }, extra));
const tabela = (cabecalho, linhas, classe = '') => h('div', { class: 'rolar' }, h('table', { class: classe }, h('thead', {}, h('tr', {}, cabecalho.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, linhas)));
const td = (rotulo, ...x) => h('td', { 'data-r': rotulo }, x);

// ---------- Visão geral ----------
function intervalo() {
  const hoje = K.hojeSP(); const p = st.filtros.periodo;
  if (p === 'tudo') return {};
  return { de: p === 'mes' ? `${K.mesDe(hoje)}-01` : K.somaDias(hoje, 1 - Number(p)), ate: hoje };
}

function telaGeral() {
  const { funil, filtros } = st;
  const quando = intervalo();
  const dim = { canal: filtros.canal, nicho: filtros.nicho, cidade: filtros.cidade };
  const semPeriodo = K.filtrar(funil.grupos, dim);
  const grupos = K.filtrar(funil.grupos, { ...dim, ...quando });
  const r = K.resumo(grupos);
  const opcoes = (chave, todos) => [['', todos], ...[...new Set(funil.grupos.map((g) => g[chave]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map((v) => [v, v])];
  const mudar = (k) => (e) => { filtros[k] = e.target.value; desenhar(); };
  const canaisUsados = [...new Set(funil.grupos.map((g) => g.canal || 'sem'))];
  const temFiltro = filtros.canal || filtros.nicho || filtros.cidade || filtros.periodo !== 'tudo';

  const cabeca = topo('Visão geral', 'O que aconteceu com cada negócio que você chamou no BuscaSite.');
  const barra = h('div', { class: 'filtros' },
    escolha('Período', 'periodo', PERIODOS, filtros.periodo, { onchange: mudar('periodo') }),
    escolha('Por onde', 'canal', [['', 'Todos os canais'], ...Object.keys(CANAIS).filter((c) => canaisUsados.includes(c)).map((c) => [c, CANAIS[c][0]])], filtros.canal, { onchange: mudar('canal') }),
    escolha('Nicho', 'nicho', opcoes('nicho', 'Todos os nichos'), filtros.nicho, { onchange: mudar('nicho') }),
    escolha('Cidade', 'cidade', opcoes('cidade', 'Todas as cidades'), filtros.cidade, { onchange: mudar('cidade') }),
    temFiltro && h('button', { type: 'button', class: 'btn', onclick: () => { st.filtros = { canal: '', nicho: '', cidade: '', periodo: 'tudo' }; desenhar(); } }, 'Limpar'));
  const desde = funil.desde ? K.dataBR(funil.desde) : null;
  const nota = filtros.periodo !== 'tudo'
    ? h('p', { class: 'nota' }, 'Mostrando quem foi chamado nesse período. ', desde ? `As datas são anotadas desde ${desde}; quem foi chamado antes só aparece em "Desde o começo".` : 'As datas começam a ser anotadas na próxima vez que você mudar um status no BuscaSite.')
    : null;

  if (!r.chamados) return [cabeca, barra, nota, h('section', { class: 'cartao' }, vazio(temFiltro ? 'Ninguém chamado nessa seleção' : 'Nenhum contato ainda', temFiltro ? 'Mude os filtros para ver outros contatos.' : 'Quando você marcar um lead como "contatado" no BuscaSite, ele aparece aqui.')), blocoConferencia()];

  const cartoes = h('div', { class: 'numeros' },
    cartaoNumero({ nome: 'Chamados', valor: r.chamados.toLocaleString('pt-BR'), escuro: true, barra: medidor(r.responderam, r.chamados, 'claro'), conta: `${r.responderam} responderam e ${r.aguardando} ainda não` }),
    cartaoNumero({ nome: 'Responderam', valor: K.pctTexto(r.responderam, r.chamados), barra: medidor(r.responderam, r.chamados), conta: `${r.responderam} de ${r.chamados} chamados` }),
    cartaoNumero({ nome: 'Recusaram', valor: K.pctTexto(r.recusou, r.responderam), barra: medidor(r.recusou, r.responderam, 'marinho'), conta: `${r.recusou} de ${r.responderam} que responderam`, extra: `${K.pctTexto(r.recusou, r.chamados)} de todos os chamados` }),
    cartaoNumero({ nome: 'Fecharam', valor: K.pctTexto(r.fechou, r.responderam), barra: medidor(r.fechou, r.responderam), conta: `${r.fechou} de ${r.responderam} que responderam`, extra: `${K.pctTexto(r.fechou, r.chamados)} de todos os chamados` }));

  const fim = [
    { nome: 'Fecharam', n: r.fechou, cor: 'verde', frase: ['fechou', 'fecharam'] },
    { nome: 'Ainda em conversa', n: r.conversando, cor: 'azul', frase: ['segue em conversa', 'seguem em conversa'] },
    { nome: 'Recusaram', n: r.recusou, cor: 'marinho', frase: ['recusou', 'recusaram'] },
  ];
  const passo = (n, titulo, numero, texto, extra) => h('li', {}, h('span', { class: 'passo' }, String(n)), h('div', { class: 'passo-corpo' }, h('div', { class: 'passo-topo' }, h('h3', {}, titulo), h('b', {}, numero)), extra, h('p', {}, texto)));
  const caminho = bloco('O caminho de quem você chama', 'Leia de cima para baixo: cada passo é uma parte do anterior.', h('ol', { class: 'caminho' },
    passo(1, 'Você chamou', String(r.chamados), 'Este é o total: todo mundo que recebeu sua mensagem.', medidor(1, 1, 'escuro')),
    passo(2, 'Responderam', `${r.responderam} · ${K.pctTexto(r.responderam, r.chamados)}`, `${K.deCada(r.responderam, r.chamados, 'chamados', ['respondeu', 'responderam'])} Quem disse "não" também conta aqui, porque respondeu.`, medidor(r.responderam, r.chamados)),
    passo(3, 'O que decidiram', r.responderam ? `${r.responderam} pessoas` : '—', r.responderam ? 'Estas porcentagens são só sobre quem respondeu e somam 100%.' : 'Aparece quando alguém responder.', r.responderam > 0 && [
      barraDividida(fim),
      h('ul', { class: 'destinos' }, fim.map((f) => h('li', {}, h('i', { class: `cor-${f.cor}` }), h('span', {}, f.nome), h('b', {}, `${f.n} · ${K.pctTexto(f.n, r.responderam)}`), h('small', {}, K.deCada(f.n, r.responderam, 'que responderam', f.frase)))))]),
  ), { classe: 'largo2' });

  const porCanal = K.porChave(grupos.map((g) => ({ ...g, canal: g.canal || 'sem' })), 'canal').map((c) => ({ ...c, id: c.nome, n: c.chamados, nome: CANAIS[c.nome][0], cor: CANAIS[c.nome][1] }));
  const canal = bloco('Por onde você chama', 'Quantos chamados em cada canal e quantos responderam.', h('div', { class: 'canal' },
    rosca(porCanal, String(r.chamados), 'chamados'),
    h('ul', { class: 'legenda' }, porCanal.map((c) => h('li', {}, h('i', { class: `cor-${c.cor}` }), h('span', {}, c.nome), h('b', {}, `${c.n} chamados`), h('small', {}, `${c.responderam} responderam (${K.pctTexto(c.responderam, c.n)})`))))));

  return [cabeca, barra, nota, cartoes, h('div', { class: 'grade' }, caminho, canal), faixaTotal(),
    h('div', { class: 'grade' }, blocoEvolucao(semPeriodo, quando), blocoVencimentos()),
    h('div', { class: 'grade metades' }, blocoTabela('Por nicho', 'nicho', 'Nicho', grupos), blocoTabela('Por cidade', 'cidade', 'Cidade', grupos)),
    blocoDescartados(), blocoConferencia()];
}

function blocoEvolucao(grupos, quando) {
  const hoje = K.hojeSP(); const nomes = { chamado: 'chamados', respondeu: 'respostas' };
  const sub = 'Chamados contam no dia em que você chamou; respostas, no dia em que você marcou.';
  const desde = st.funil.desde;
  if (!desde) return bloco('Evolução', sub, vazio('O gráfico começa agora', 'O BuscaSite não guardava as datas. A partir de hoje, cada mudança de status entra aqui sozinha.'), { classe: 'largo2' });
  const de = quando.de && quando.de > desde ? quando.de : desde;
  const pontos = K.serie(grupos, st.linha, de, hoje);
  const botao = (k, t) => h('button', { type: 'button', 'aria-pressed': String(st.linha === k), onclick: () => { st.linha = k; desenhar(); } }, t);
  const rotulo = (p) => (p.fim === p.dia ? K.diaMes(p.dia) : `${K.diaMes(p.dia)} a ${K.diaMes(p.fim)}`);
  const caixa = h('div', { class: 'grafico' });
  requestAnimationFrame(() => caixa.replaceChildren(graficoLinha(pontos, { rotulo, nome: nomes[st.linha], largura: caixa.clientWidth })));
  const total = pontos.reduce((t, p) => t + p.n, 0);
  return bloco('Evolução', sub, [caixa, h('p', { class: 'dica' }, `${total} ${nomes[st.linha]} de ${K.dataBR(de)} até hoje. O registro de datas começou em ${K.dataBR(desde)}.`)],
    { classe: 'largo2', acao: h('div', { class: 'alterna', role: 'group', 'aria-label': 'O que mostrar' }, botao('chamado', 'Chamados'), botao('respondeu', 'Respostas')) });
}

function blocoTabela(titulo, chave, coluna, grupos) {
  return bloco(titulo, '"Recusaram" e "Fecharam" são sobre quem respondeu.', tabela([coluna, 'Chamados', 'Responderam', 'Recusaram', 'Fecharam'], K.porChave(grupos, chave).map((l) => h('tr', {},
    td(coluna, h('b', {}, l.nome || 'Não informado')), td('Chamados', String(l.chamados)),
    ...[['Responderam', l.responderam, l.chamados], ['Recusaram', l.recusou, l.responderam], ['Fecharam', l.fechou, l.responderam]].map(([n, a, b]) => td(n, `${a} `, h('small', {}, K.pctTexto(a, b))))))));
}

function blocoVencimentos() {
  const hoje = K.hojeSP(); const lista = K.proximas(st.cobrancas, hoje);
  return bloco('Próximos pagamentos', 'Atrasados e os que vencem em 30 dias.', lista.length
    ? h('ul', { class: 'lista' }, lista.slice(0, 6).map((c) => h('li', {}, h('div', {}, h('b', {}, nomeCliente(c)), h('small', {}, `${c.descricao} · ${K.prazo(c.vencimento, hoje)}`)), h('b', { class: c.vencimento < hoje ? 'ruim' : '' }, K.reais(K.centavos(c.valor))))))
    : vazio('Nada para receber', st.clientes.length ? 'Nenhuma cobrança em aberto nos próximos 30 dias.' : 'Cadastre seu primeiro cliente para acompanhar os pagamentos.', !st.clientes.length && h('button', { type: 'button', class: 'btn principal', onclick: () => formCliente() }, 'Cadastrar cliente')),
  { acao: lista.length > 0 && h('a', { href: '#/financas' }, 'Ver tudo') });
}

function blocoDescartados() {
  const lista = st.descartados;
  if (!lista.length) return null;
  const padrao = (l) => l.discard_reason || (l.channel ? 'recusou' : 'nao_serve');
  return h('details', { class: 'cartao recolhe' }, h('summary', {}, `Descartados: recusou ou não serve? (${lista.length})`),
    h('p', { class: 'dica' }, 'No BuscaSite, "descartado" vale para os dois casos. Só "Recusou" entra nas contas. Se algum estiver errado, corrija aqui.'),
    tabela(['Negócio', 'Por onde', 'Motivo'], lista.map((l) => h('tr', {}, td('Negócio', h('b', {}, l.name), h('small', {}, [l.category, l.city].filter(Boolean).join(' · '))), td('Por onde', CANAIS[l.channel || 'sem'][0]),
      td('Motivo', h('select', { 'aria-label': `Motivo de ${l.name}`, onchange: async (e) => {
        try { await dados.motivoDescarte(l.id, e.target.value); avisar('Motivo salvo'); const aberto = true; await carregar(); $('.recolhe', tela).open = aberto; } catch (err) { avisar(erroTexto(err), true); desenhar(); }
      } }, [['recusou', 'Recusou'], ['nao_serve', 'Não serve']].map(([v, t]) => h('option', { value: v, selected: v === padrao(l) }, t))))))));
}

function blocoConferencia() {
  const s = st.funil.status; const n = (k) => s[k] || 0; const r = K.resumo(st.funil.grupos);
  return h('details', { class: 'cartao recolhe' }, h('summary', {}, 'Como cada conta é feita'),
    h('dl', { class: 'contas' },
      h('dt', {}, 'Chamados'), h('dd', {}, 'Contatado + Respondeu + Fechado + Descartado por recusa.'),
      h('dt', {}, 'Responderam'), h('dd', {}, 'Em conversa + Recusaram + Fecharam, dividido pelos chamados.'),
      h('dt', {}, 'Recusaram e Fecharam'), h('dd', {}, 'O número grande é dividido por quem respondeu. Embaixo aparece também a conta sobre todos os chamados.')),
    h('p', { class: 'dica' }, `Para conferir com as abas do BuscaSite (todos os leads, sem filtro): Contatado ${n('contatado')}, Respondeu ${n('respondeu')}, Fechado ${n('fechado')}, Descartado ${n('descartado')}. Dos descartados, ${r.recusou} recusaram e ${st.funil.fora} não servem. Total de chamados: ${n('contatado')} + ${n('respondeu')} + ${n('fechado')} + ${r.recusou} = ${r.chamados}.`));
}

// ---------- Finanças ----------
// Ganho total, gasto total e o que sobrou, desde o primeiro lançamento.
function faixaTotal() {
  const t = K.totais(st.cobrancas, st.gastos);
  const item = (nome, valor, texto, classe = '') => h('div', { class: classe }, h('h2', {}, nome), h('strong', {}, valor), h('p', {}, texto));
  return h('section', { class: 'cartao total' },
    item('Ganho total', K.reais(t.ganho), t.nGanho ? `Tudo que já entrou até hoje, em ${plural(t.nGanho, 'pagamento', 'pagamentos')}` : 'Soma tudo que for marcado como pago', 'principal'),
    h('span', { class: 'sinal', 'aria-hidden': 'true' }, '−'), item('Gasto total', K.reais(t.gasto), t.nGasto ? `Tudo que você já pagou, em ${plural(t.nGasto, 'gasto', 'gastos')}` : 'Nenhum gasto pago ainda'),
    h('span', { class: 'sinal', 'aria-hidden': 'true' }, '='), item(t.sobra < 0 ? 'Faltou' : 'Sobrou', K.reais(Math.abs(t.sobra)), t.sobra < 0 ? 'Você gastou mais do que ganhou' : 'O que ficou para você', t.sobra < 0 ? 'negativo' : ''),
    t.desde && h('p', { class: 'total-pe' }, `Desde ${K.dataBR(t.desde)}. Conta só o que está marcado como pago.`));
}
const andarMes = (n) => () => { st.mes = K.mesDe(K.somaMeses(`${st.mes}-01`, n)); desenhar(); };
function escolherMes() {
  const atual = K.mesDe(K.hojeSP());
  return h('div', { class: 'mes' }, h('button', { type: 'button', class: 'btn', 'aria-label': 'Mês anterior', onclick: andarMes(-1) }, '‹'), h('b', {}, K.nomeMes(st.mes)), h('button', { type: 'button', class: 'btn', 'aria-label': 'Próximo mês', onclick: andarMes(1) }, '›'), st.mes !== atual && h('button', { type: 'button', class: 'btn', onclick: () => { st.mes = atual; desenhar(); } }, 'Voltar para hoje'));
}
const filtrosDe = (mes, hoje, f) => ({
  mes: [mes === K.mesDe(hoje) ? 'Deste mês' : `De ${K.nomeMes(mes)}`, (c) => K.mesDe(c.vencimento) === mes || (c.pago_em && K.mesDe(c.pago_em) === mes)],
  atrasadas: [f ? 'Atrasadas' : 'Atrasados', (c) => !c.pago_em && c.vencimento < hoje], abertas: ['A vencer', (c) => !c.pago_em && c.vencimento >= hoje], pagas: [f ? 'Pagas' : 'Pagos', (c) => c.pago_em], todas: [f ? 'Todas' : 'Todos', () => true],
});
const abas = (filtros, lista, chave, nome) => h('div', { class: 'abas', role: 'group', 'aria-label': nome }, Object.entries(filtros).map(([k, [t, fn]]) => h('button', { type: 'button', 'aria-pressed': String(st[chave] === k), onclick: () => { st[chave] = k; desenhar(); } }, t, h('span', {}, String(lista.filter(fn).length)))));

const nomeCliente = (c) => st.clientes.find((x) => x.id === c.cliente_id)?.nome || 'Cliente';
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function telaFinancas() {
  const hoje = K.hojeSP(); const { mes } = st;
  const f = K.financas(st.cobrancas, st.clientes, hoje, mes);
  const cabeca = topo('Finanças', 'Quem pagou, quem vai pagar e quem está devendo.', st.clientes.length > 0 && h('button', { type: 'button', class: 'btn', onclick: () => formCobranca() }, 'Nova cobrança'), h('button', { type: 'button', class: 'btn principal', onclick: () => formCliente() }, 'Novo cliente'));
  if (!st.clientes.length) return [cabeca, faixaTotal(), h('section', { class: 'cartao' }, vazio('Nenhum cliente cadastrado', 'Cadastre um cliente com o valor do serviço e a mensalidade. O painel cria as cobranças e avisa os vencimentos.', h('button', { type: 'button', class: 'btn principal', onclick: () => formCliente() }, 'Cadastrar o primeiro cliente')))];

  const filtros = filtrosDe(mes, hoje, true);
  const lista = st.cobrancas.filter(filtros[st.aba][1]);
  if (st.aba === 'pagas') lista.sort((a, b) => b.pago_em.localeCompare(a.pago_em));
  return [cabeca,
    faixaTotal(), escolherMes(),
    h('div', { class: 'numeros' },
      cartaoNumero({ nome: 'Recebido no mês', valor: K.reais(f.recebido), escuro: true, barra: medidor(f.recebido, f.recebido + f.aReceber, 'claro'), conta: plural(f.nRecebidas, 'pagamento que já entrou', 'pagamentos que já entraram') }),
      cartaoNumero({ nome: 'Ainda vai entrar no mês', valor: K.reais(f.aReceber), barra: medidor(f.aReceber, f.recebido + f.aReceber, 'azul'), conta: plural(f.nAReceber, 'cobrança que ainda não venceu', 'cobranças que ainda não venceram') }),
      cartaoNumero({ nome: 'Atrasado', valor: K.reais(f.atrasado), alerta: f.atrasado > 0, conta: f.nAtrasadas ? plural(f.nAtrasadas, 'cobrança vencida sem pagamento', 'cobranças vencidas sem pagamento') : 'Ninguém está devendo', extra: 'Soma todos os meses' }),
      cartaoNumero({ nome: 'Entra todo mês', valor: K.reais(f.recorrente), conta: `Mensalidade de ${plural(f.nRecorrentes, 'cliente ativo', 'clientes ativos')}`, extra: `${K.reais(f.recorrente * 12)} em um ano, se ninguém sair` })),
    blocoMeses(),
    bloco('Cobranças', null, [
      abas(filtros, st.cobrancas, 'aba', 'Filtrar cobranças'),
      lista.length ? tabelaCobrancas(lista, true) : vazio('Nenhuma cobrança aqui')])];
}

function blocoMeses() {
  const entrou = K.recebidoPorMes(st.cobrancas, st.mes); const saiu = K.recebidoPorMes(st.gastos, st.mes);
  const tem = [...st.cobrancas, ...st.gastos].some((x) => x.pago_em);
  return bloco('Entrou e saiu por mês', 'Conta no mês em que o dinheiro foi pago.', tem ? colunasDuplas(entrou.map((e, i) => ({ mes: e.mes, entrou: e.valor, saiu: saiu[i].valor })), (i) => K.mesCurto(i.mes)) : vazio('Nada pago ainda', 'Marque uma cobrança ou um gasto como pago e ele aparece aqui.'));
}

const NOMES_SIT = { paga: 'Paga', atrasada: 'Atrasada', hoje: 'Vence hoje', aberta: 'A vencer' };
function tabelaCobrancas(lista, comCliente) {
  const hoje = K.hojeSP();
  return tabela([comCliente && 'Cliente', 'Cobrança', 'Valor', 'Vencimento', 'Situação', 'Ações'].filter(Boolean), lista.map((c) => {
    const sit = K.situacaoCobranca(c, hoje);
    return h('tr', {},
      comCliente && td('Cliente', h('button', { type: 'button', class: 'elo', onclick: () => verCliente(c.cliente_id) }, nomeCliente(c))),
      td('Cobrança', c.descricao, h('small', {}, TIPOS[c.tipo])), td('Valor', h('b', {}, K.reais(K.centavos(c.valor)))), td('Vencimento', K.dataBR(c.vencimento)),
      td('Situação', h('span', { class: `selo-sit s-${sit}` }, NOMES_SIT[sit]), h('small', {}, c.pago_em ? `em ${K.dataBR(c.pago_em)}${c.forma ? `, ${FORMAS[c.forma]}` : ''}` : K.prazo(c.vencimento, hoje))),
      td('Ações', h('div', { class: 'botoes' },
        c.pago_em ? h('button', { type: 'button', class: 'btn mini', onclick: () => desfazer(c) }, 'Desfazer') : h('button', { type: 'button', class: 'btn mini principal', onclick: () => pagar(c) }, 'Marcar como paga'),
        h('button', { type: 'button', class: 'btn mini', onclick: () => formCobranca(c) }, 'Editar'),
        h('button', { type: 'button', class: 'btn mini', onclick: () => excluirCobranca(c) }, 'Excluir'))));
  }), 'cobrancas');
}

const exigir = (cond, texto) => { if (!cond) throw new Error(texto); };
const valorDe = (texto, nome) => { const v = K.lerValor(texto); exigir(v > 0, `Confira ${nome}. Exemplo: 459,99`); return v; };
const emReais = (cent) => (cent / 100).toFixed(2);
const paraCampo = (v) => (v ? Number(v).toFixed(2).replace('.', ',') : '');
const opFormas = [['', 'Não informar'], ...Object.entries(FORMAS)];
// O cadastro já foi salvo quando isto roda: se falhar, avisa em vez de deixar a janela aberta e arriscar cadastro repetido.
async function quitar(tabela, campoId, id, texto) {
  try { await dados.gerarLancamentos(); await dados.quitarVencidos(tabela, campoId, id, K.hojeSP()); return texto; } catch { return `${texto}. Os vencidos ficaram em aberto: marque como pagos na lista.`; }
}
async function gravou(texto) { avisar(texto); await carregar(); }

const pagar = (c) => abrirJanela('Marcar como paga', [
  h('p', {}, h('b', {}, nomeCliente(c)), ` · ${c.descricao} · ${K.reais(K.centavos(c.valor))}`),
  h('div', { class: 'campos' }, campo('Quando pagou', { name: 'pago_em', type: 'date', value: K.hojeSP(), max: K.hojeSP(), required: true }), escolha('Como pagou', 'forma', opFormas, 'pix'))],
{ salvar: 'Marcar como paga', aoSalvar: async (v) => { await dados.editarCobranca(c.id, { pago_em: v.pago_em, forma: v.forma || null }); gravou('Pagamento registrado'); } });

const desfazer = (c) => abrirJanela('Desfazer pagamento', h('p', {}, `A cobrança "${c.descricao}" de ${nomeCliente(c)} volta a ficar em aberto.`),
  { salvar: 'Desfazer pagamento', aoSalvar: async () => { await dados.editarCobranca(c.id, { pago_em: null, forma: null }); gravou('Pagamento desfeito'); } });

const excluirCobranca = (c) => abrirJanela('Excluir cobrança', h('p', {}, `Excluir "${c.descricao}" de ${nomeCliente(c)}, no valor de ${K.reais(K.centavos(c.valor))}?`, c.pago_em ? ' Ela já foi paga e vai sair do total recebido.' : ''),
  { salvar: 'Excluir', perigo: true, aoSalvar: async () => { await dados.excluirCobranca(c); gravou('Cobrança excluída'); } });

function formCobranca(c, clienteId) {
  abrirJanela(c ? 'Editar cobrança' : 'Nova cobrança', h('div', { class: 'campos' },
    c ? h('p', { class: 'largo' }, 'Cliente: ', h('b', {}, nomeCliente(c))) : escolha('Cliente', 'cliente_id', st.clientes.map((x) => [String(x.id), x.nome]), clienteId ? String(clienteId) : String(st.clientes[0]?.id)),
    campo('O que está cobrando', { name: 'descricao', required: true, maxlength: 160, value: c?.descricao, placeholder: 'Ex.: ajuste extra no site' }),
    campo('Valor (R$)', { name: 'valor', required: true, inputmode: 'decimal', value: paraCampo(c?.valor), placeholder: '0,00' }),
    campo('Vencimento', { name: 'vencimento', type: 'date', required: true, value: c?.vencimento || K.hojeSP() }),
    c?.tipo !== 'mensalidade' && escolha('Tipo', 'tipo', [['servico', 'Serviço'], ['outro', 'Outro']], c?.tipo || 'servico'),
    (!c || c.pago_em) && campo(c ? 'Pago em' : 'Pago em (se já pagou)', { name: 'pago_em', type: 'date', max: K.hojeSP(), required: Boolean(c), value: c?.pago_em }),
    (!c || c.pago_em) && escolha('Como pagou', 'forma', opFormas, c?.forma)),
  { aoSalvar: async (v) => {
    exigir(v.descricao.trim(), 'Escreva o que está cobrando.');
    const linha = { descricao: v.descricao.trim(), valor: emReais(valorDe(v.valor, 'o valor')), vencimento: v.vencimento };
    if (v.tipo) linha.tipo = v.tipo;
    if ('pago_em' in v) { linha.pago_em = v.pago_em || null; linha.forma = v.pago_em ? v.forma || null : null; }
    if (c) await dados.editarCobranca(c.id, linha); else await dados.criarCobrancas([{ ...linha, cliente_id: Number(v.cliente_id) }]);
    gravou('Cobrança salva');
  } });
}

// ---------- Clientes ----------
function telaClientes() {
  const hoje = K.hojeSP(); const termo = st.busca.trim().toLowerCase();
  const cabeca = topo('Clientes', 'Quem é, o que contratou e como paga.', h('button', { type: 'button', class: 'btn principal', onclick: () => formCliente() }, 'Novo cliente'));
  if (!st.clientes.length) return [cabeca, h('section', { class: 'cartao' }, vazio('Nenhum cliente cadastrado', 'Quando fechar um negócio, cadastre aqui.', h('button', { type: 'button', class: 'btn principal', onclick: () => formCliente() }, 'Cadastrar o primeiro cliente')))];
  const corpo = h('div');
  const pintar = () => {
    const t = st.busca.trim().toLowerCase();
    const lista = st.clientes.filter((c) => [c.nome, c.contato, c.servico, c.telefone].some((x) => String(x || '').toLowerCase().includes(t)));
    corpo.replaceChildren(lista.length ? tabela(['Cliente', 'Serviço', 'Mensalidade', 'Já pagou', 'Em aberto', 'Situação', 'Ações'], lista.map((c) => {
      const cob = st.cobrancas.filter((x) => x.cliente_id === c.id); const total = (fn) => cob.filter(fn).reduce((a, x) => a + K.centavos(x.valor), 0); const atraso = total((x) => !x.pago_em && x.vencimento < hoje);
      return h('tr', {}, td('Cliente', h('button', { type: 'button', class: 'elo', onclick: () => verCliente(c.id) }, c.nome), c.contato && h('small', {}, c.contato)), td('Serviço', c.servico || '—'),
        td('Mensalidade', c.recorrente ? [K.reais(K.centavos(c.valor_mensal)), h('small', {}, `todo dia ${c.dia_vencimento}`)] : c.cancelado_em ? ['Cancelada', h('small', {}, `em ${K.dataBR(c.cancelado_em)}`)] : 'Não tem'), td('Já pagou', K.reais(total((x) => x.pago_em))),
        td('Em aberto', K.reais(total((x) => !x.pago_em)), atraso > 0 && h('small', { class: 'ruim' }, `${K.reais(atraso)} atrasado`)), td('Situação', h('span', { class: `selo-sit c-${c.situacao}` }, SITUACOES[c.situacao])),
        td('Ações', h('div', { class: 'botoes' }, h('button', { type: 'button', class: 'btn mini', onclick: () => verCliente(c.id) }, 'Ver'), h('button', { type: 'button', class: 'btn mini', onclick: () => formCliente(c) }, 'Editar'), c.recorrente && h('button', { type: 'button', class: 'btn mini', onclick: () => cancelarMensalidade(c) }, 'Cancelar mensalidade'), h('button', { type: 'button', class: 'btn mini', onclick: () => excluirCliente(c) }, 'Excluir'))));
    })) : vazio('Nenhum cliente encontrado', 'Tente outro nome.'));
  };
  st.busca = termo ? st.busca : ''; pintar();
  return [cabeca, h('section', { class: 'cartao' }, h('label', { class: 'procura' }, 'Procurar cliente', h('input', { type: 'search', value: st.busca, placeholder: 'Nome, contato ou serviço', oninput: (e) => { st.busca = e.target.value; pintar(); } })), corpo)];
}

function verCliente(id) {
  const c = st.clientes.find((x) => x.id === id); const cob = st.cobrancas.filter((x) => x.cliente_id === id).sort((a, b) => b.vencimento.localeCompare(a.vencimento));
  const total = (fn) => K.reais(cob.filter(fn).reduce((a, x) => a + K.centavos(x.valor), 0));
  const item = (n, v) => h('div', {}, h('dt', {}, n), h('dd', {}, v));
  abrirJanela(c.nome, [
    h('dl', { class: 'ficha' }, item('Serviço', c.servico || '—'), item('Contato', [c.contato, c.telefone].filter(Boolean).join(' · ') || '—'), item('Mensalidade', c.recorrente ? `${K.reais(K.centavos(c.valor_mensal))}, todo dia ${c.dia_vencimento}` : c.cancelado_em ? `Cancelada em ${K.dataBR(c.cancelado_em)}` : 'Não tem'), item('Situação', SITUACOES[c.situacao]), item('Já pagou', total((x) => x.pago_em)), item('Em aberto', total((x) => !x.pago_em))),
    c.observacoes && h('p', { class: 'obs' }, c.observacoes),
    h('div', { class: 'botoes' }, h('button', { type: 'button', class: 'btn', onclick: () => formCliente(c) }, 'Editar cliente'), h('button', { type: 'button', class: 'btn', onclick: () => formCobranca(null, id) }, 'Nova cobrança'), c.recorrente && h('button', { type: 'button', class: 'btn', onclick: () => cancelarMensalidade(c) }, 'Cancelar mensalidade')),
    h('h3', {}, 'Histórico de pagamentos'), cob.length ? tabelaCobrancas(cob, false) : vazio('Nenhuma cobrança ainda')], { larga: true });
}

const cancelarMensalidade = (c) => {
  const hoje = K.hojeSP(); const atrasadas = st.cobrancas.filter((x) => x.cliente_id === c.id && x.tipo === 'mensalidade' && !x.pago_em && x.vencimento < hoje);
  abrirJanela('Cancelar mensalidade', [
    h('p', {}, h('b', {}, c.nome), ` para de pagar ${K.reais(K.centavos(c.valor_mensal))} por mês. O painel não cria novas cobranças e apaga as que ainda não venceram.`),
    h('p', { class: 'info' }, 'O que já foi pago continua no histórico e no ganho total.'),
    h('div', { class: 'campos' }, atrasadas.length > 0 && escolha(`${plural(atrasadas.length, 'mensalidade atrasada', 'mensalidades atrasadas')}`, 'apagar', [['futuras', 'Continuar cobrando'], ['todas', 'Apagar, não vou cobrar']], 'futuras'),
      escolha('E o cliente?', 'encerrar', [['', 'Continua cliente, sem mensalidade'], ['1', 'Encerrar o cliente']], ''))],
  { salvar: 'Cancelar mensalidade', voltar: 'Voltar', perigo: true, aoSalvar: async (v) => { await dados.cancelarMensalidade(c.id, hoje, v.apagar || 'futuras', Boolean(v.encerrar)); gravou('Mensalidade cancelada'); } });
};

const excluirCliente = (c) => {
  const cob = st.cobrancas.filter((x) => x.cliente_id === c.id); const pagas = cob.filter((x) => x.pago_em).length;
  abrirJanela('Excluir cliente', [h('p', {}, `Excluir ${c.nome}${cob.length ? ` e ${plural(cob.length, 'cobrança', 'cobranças')}${pagas ? ` (${plural(pagas, 'já paga', 'já pagas')})` : ''}` : ''}? Não dá para desfazer.`), pagas > 0 && h('p', { class: 'info' }, 'Os pagamentos dele somem do total recebido. Se ele só parou de ser cliente, edite e mude a situação para "Encerrado".')],
    { salvar: 'Excluir', perigo: true, aoSalvar: async () => { await dados.excluirCliente(c.id); gravou('Cliente excluído'); } });
};

function formCliente(c) {
  const hoje = K.hojeSP();
  const grupo = (n, titulo, dica, ...x) => h('fieldset', {}, h('legend', {}, h('span', { class: 'passo' }, String(n)), titulo), dica && h('p', { class: 'dica' }, dica), h('div', { class: 'campos' }, x));
  const previa = h('p', { class: 'info largo', 'aria-live': 'polite' });
  const mensal = h('div', { class: 'campos largo' },
    campo('Valor por mês (R$)', { name: 'valor_mensal', inputmode: 'decimal', value: paraCampo(c?.valor_mensal), placeholder: '0,00' }),
    campo('Dia do pagamento', { name: 'dia_vencimento', type: 'number', min: 1, max: 31, value: c?.dia_vencimento, placeholder: '1 a 31' }, 'Se o mês não tiver esse dia, vale o último.'),
    campo('Cobrar a partir de', { name: 'recorrencia_inicio', type: 'date', value: c?.recorrencia_inicio || hoje }, 'Primeira mensalidade grátis? Coloque a data em que começa a pagar.'),
    !c && h('label', { class: 'largo', 'data-passado': '' }, 'E as mensalidades que já venceram?', h('select', { name: 'vencidas' }, h('option', { value: 'pagas' }, 'Já recebi todas'), h('option', { value: '' }, 'Ainda estão em aberto'))),
    h('p', { class: 'info largo', 'data-frase': '' }));
  const recorrente = h('select', { name: 'recorrente' }, h('option', { value: '' }, 'Não'), h('option', { value: '1', selected: Boolean(c?.recorrente) }, 'Sim, paga todo mês'));
  const resto = h('div', { class: 'campos largo' }, campo('Dividir o resto em', { name: 'n', type: 'number', min: 1, max: 24, value: 1 }, 'Número de parcelas, uma por mês.'), campo('Vencimento da primeira', { name: 'venc', type: 'date', value: hoje }));
  const entrada = h('div', { class: 'campos largo' }, campo('Quando pagou', { name: 'entrada_em', type: 'date', max: hoje, value: hoje }), escolha('Como pagou', 'entrada_forma', opFormas, 'pix'));
  const quadro = h('div', { class: 'form-cliente' },
    grupo(1, 'Quem é o cliente', null,
      campo('Nome do negócio', { name: 'nome', required: true, maxlength: 120, value: c?.nome }), campo('Pessoa de contato', { name: 'contato', maxlength: 120, value: c?.contato }),
      campo('Telefone', { name: 'telefone', maxlength: 40, inputmode: 'tel', value: c?.telefone }), escolha('Situação', 'situacao', Object.entries(SITUACOES), c?.situacao || 'ativo')),
    grupo(2, 'O serviço', c ? 'Para mudar valores já lançados, edite a cobrança na lista.' : 'O pagamento único, fora a mensalidade. Se só paga por mês, deixe os valores vazios.',
      campo('O que contratou', { name: 'servico', maxlength: 120, list: 'servicos', value: c?.servico, placeholder: 'Ex.: Site Profissional' }), h('datalist', { id: 'servicos' }, SERVICOS.map((x) => h('option', { value: x }))),
      !c && [campo('Valor total (R$)', { name: 'total', inputmode: 'decimal', placeholder: '0,00' }), campo('Quanto já pagou (R$)', { name: 'pago', inputmode: 'decimal', placeholder: '0,00' }), entrada, resto, previa]),
    grupo(3, 'Mensalidade', null, h('label', { class: 'largo' }, 'Paga todo mês?', recorrente), mensal),
    grupo(4, 'Observações', null, h('label', { class: 'largo' }, 'Algo para lembrar', h('textarea', { name: 'observacoes', rows: 3, maxlength: 2000 }, c?.observacoes || ''))));
  const ver = () => {
    const g = (n) => $(`[name=${n}]`, quadro).value;
    mensal.hidden = !recorrente.value;
    const frase = $('[data-frase]', mensal); const mes = K.lerValor(g('valor_mensal')); const dia = Number(g('dia_vencimento'));
    frase.hidden = !(mes && dia >= 1 && dia <= 31); if (!frase.hidden) frase.textContent = `Todo mês, no dia ${dia}, ${g('nome').trim() || 'o cliente'} paga ${K.reais(mes)}.`;
    if (c) return;
    $('[data-passado]', mensal).hidden = !g('recorrencia_inicio') || g('recorrencia_inicio') >= hoje; const total = K.lerValor(g('total')) || 0; const pago = K.lerValor(g('pago')) || 0; const falta = total - pago; const n = Math.max(1, Math.min(24, Number(g('n')) || 1));
    entrada.hidden = !pago; resto.hidden = falta <= 0; previa.hidden = !total;
    previa.textContent = falta < 0 ? 'O valor pago está maior que o total. Confira.' : falta === 0 ? 'Tudo pago. Nada fica em aberto.' : `Falta receber ${K.reais(falta)}${n > 1 ? `, em ${n} parcelas de cerca de ${K.reais(Math.round(falta / n))}` : ''}.`;
  };
  quadro.addEventListener('input', ver); ver();
  // Reativar um cliente não pode cobrar os meses em que ele ficou parado.
  const recomecar = () => { $('[name=recorrencia_inicio]', quadro).value = hoje; };
  $('[name=situacao]', quadro).addEventListener('change', (e) => { if (c && c.situacao !== 'ativo' && e.target.value === 'ativo') recomecar(); });
  recorrente.addEventListener('change', () => { if (c && !c.recorrente && recorrente.value) recomecar(); });

  abrirJanela(c ? 'Editar cliente' : 'Novo cliente', quadro, { larga: true, salvar: c ? 'Salvar' : 'Cadastrar cliente', aoSalvar: async (v) => {
    exigir(v.nome.trim(), 'Escreva o nome do negócio.');
    const texto = (x) => x.trim() || null;
    const cliente = { nome: v.nome.trim(), contato: texto(v.contato), telefone: texto(v.telefone), servico: texto(v.servico), situacao: v.situacao, observacoes: texto(v.observacoes), recorrente: Boolean(v.recorrente), valor_mensal: null, dia_vencimento: null, recorrencia_inicio: null };
    if (cliente.recorrente) {
      cliente.valor_mensal = emReais(valorDe(v.valor_mensal, 'o valor da mensalidade'));
      cliente.dia_vencimento = Number(v.dia_vencimento); exigir(Number.isInteger(cliente.dia_vencimento) && cliente.dia_vencimento >= 1 && cliente.dia_vencimento <= 31, 'O dia do pagamento vai de 1 a 31.');
      cliente.cancelado_em = null; cliente.recorrencia_inicio = v.recorrencia_inicio; exigir(v.recorrencia_inicio, 'Escolha a partir de quando cobrar a mensalidade.');
    }
    if (c) {
      if (c.recorrente && !cliente.recorrente) cliente.cancelado_em = hoje;
      const mudou = ['recorrente', 'situacao', 'dia_vencimento', 'recorrencia_inicio'].some((k) => (c[k] ?? null) !== (cliente[k] ?? null)) || K.centavos(c.valor_mensal) !== K.centavos(cliente.valor_mensal);
      await dados.editarCliente(c.id, cliente, mudou ? hoje : null);
      gravou('Cliente salvo'); return;
    }
    const total = v.total.trim() ? valorDe(v.total, 'o valor total') : 0; const pago = v.pago.trim() && K.lerValor(v.pago) !== 0 ? valorDe(v.pago, 'quanto já pagou') : 0;
    exigir(total || !pago, 'Preencha também o valor total.'); exigir(pago <= total, 'O valor pago está maior que o total.');
    const nome = cliente.servico || 'Serviço'; const linhas = [];
    if (pago) { exigir(v.entrada_em, 'Escolha quando pagou.'); linhas.push({ tipo: 'servico', descricao: pago === total ? nome : `${nome} (entrada)`, valor: emReais(pago), vencimento: v.entrada_em, pago_em: v.entrada_em, forma: v.entrada_forma || null }); }
    if (total > pago) {
      const n = Number(v.n); exigir(Number.isInteger(n) && n >= 1 && n <= 24, 'As parcelas vão de 1 a 24.'); exigir(v.venc, 'Escolha o vencimento da primeira parcela.'); exigir(total - pago >= n, 'Valor pequeno demais para tantas parcelas.');
      K.parcelas(total - pago, n, v.venc).forEach((p, i) => linhas.push({ tipo: 'servico', descricao: n > 1 ? `${nome} (parcela ${i + 1} de ${n})` : pago ? `${nome} (restante)` : nome, valor: emReais(p.valor), vencimento: p.vencimento, pago_em: null, forma: null }));
    }
    const novo = await dados.criarCliente(cliente, linhas);
    if (cliente.recorrente && cliente.situacao === 'ativo' && v.vencidas === 'pagas' && v.recorrencia_inicio < hoje) { gravou(await quitar('cobrancas', 'cliente_id', novo.id, 'Cliente cadastrado')); return; }
    gravou('Cliente cadastrado');
  } });
}

// ---------- Gastos ----------
function telaGastos() {
  const hoje = K.hojeSP(); const { mes } = st; const r = K.resumoGastos(st.gastos, st.fixos, hoje, mes);
  const cabeca = topo('Gastos', 'O que você paga para manter a Portus Tech.', h('button', { type: 'button', class: 'btn principal', onclick: () => formGasto() }, 'Novo gasto'));
  if (!st.gastos.length && !st.fixos.length) return [cabeca, faixaTotal(), h('section', { class: 'cartao' }, vazio('Nenhum gasto cadastrado', 'Domínio, hospedagem, assinaturas, anúncios: cadastre uma vez e o painel lembra nos próximos meses.', h('button', { type: 'button', class: 'btn principal', onclick: () => formGasto() }, 'Cadastrar o primeiro gasto')))];
  const filtros = filtrosDe(mes, hoje, false); const lista = st.gastos.filter(filtros[st.abaGasto][1]);
  if (st.abaGasto === 'pagas') lista.sort((a, b) => b.pago_em.localeCompare(a.pago_em));
  const fixos = [...st.fixos].sort((a, b) => Number(b.ativo) - Number(a.ativo));
  return [cabeca, faixaTotal(), escolherMes(),
    h('div', { class: 'numeros' },
      cartaoNumero({ nome: 'Pago no mês', valor: K.reais(r.pago), escuro: true, barra: medidor(r.pago, r.pago + r.aPagar, 'claro'), conta: plural(r.nPagos, 'gasto já pago', 'gastos já pagos') }),
      cartaoNumero({ nome: 'Ainda vai sair no mês', valor: K.reais(r.aPagar), barra: medidor(r.aPagar, r.pago + r.aPagar, 'azul'), conta: plural(r.nAPagar, 'gasto que ainda não venceu', 'gastos que ainda não venceram') }),
      cartaoNumero({ nome: 'Atrasado', valor: K.reais(r.atrasado), alerta: r.atrasado > 0, conta: r.nAtrasados ? plural(r.nAtrasados, 'gasto vencido sem pagamento', 'gastos vencidos sem pagamento') : 'Nada atrasado', extra: 'Soma todos os meses' }),
      cartaoNumero({ nome: 'Custo fixo por mês', valor: K.reais(r.fixoMensal), conta: plural(r.nFixos, 'gasto que se repete', 'gastos que se repetem'), extra: 'O anual entra dividido por 12' })),
    fixos.length > 0 && bloco('Gastos que se repetem', 'O painel lança sozinho, no dia certo.', tabela(['Gasto', 'Valor', 'Quando', 'Situação', 'Ações'], fixos.map((f) => h('tr', {},
      td('Gasto', h('b', {}, f.descricao), h('small', {}, CATEGORIAS[f.categoria] || f.categoria)), td('Valor', K.reais(K.centavos(f.valor))), td('Quando', f.periodo === 'anual' ? `Todo ano, em ${K.diaMes(f.inicio)}` : `Todo mês, no dia ${Number(f.inicio.slice(8))}`),
      td('Situação', h('span', { class: `selo-sit ${f.ativo ? 'c-ativo' : ''}` }, f.ativo ? 'Ativo' : 'Cancelado')),
      td('Ações', h('div', { class: 'botoes' }, h('button', { type: 'button', class: 'btn mini', onclick: () => formGasto(null, f) }, f.ativo ? 'Editar' : 'Reativar'), f.ativo && h('button', { type: 'button', class: 'btn mini', onclick: () => cancelarFixo(f) }, 'Cancelar'), h('button', { type: 'button', class: 'btn mini', onclick: () => excluirFixo(f) }, 'Excluir'))))))),
    bloco('Lançamentos', null, [abas(filtros, st.gastos, 'abaGasto', 'Filtrar gastos'), lista.length ? tabelaGastos(lista) : vazio('Nenhum gasto aqui')])];
}

const SIT_GASTO = { paga: 'Pago', atrasada: 'Atrasado', hoje: 'Vence hoje', aberta: 'A vencer' };
function tabelaGastos(lista) {
  const hoje = K.hojeSP();
  return tabela(['Gasto', 'Valor', 'Vencimento', 'Situação', 'Ações'], lista.map((g) => {
    const sit = K.situacaoCobranca(g, hoje);
    return h('tr', {}, td('Gasto', h('b', {}, g.descricao), h('small', {}, CATEGORIAS[g.categoria] || g.categoria)), td('Valor', K.reais(K.centavos(g.valor))), td('Vencimento', K.dataBR(g.vencimento)),
      td('Situação', h('span', { class: `selo-sit s-${sit}` }, SIT_GASTO[sit]), h('small', {}, g.pago_em ? `em ${K.dataBR(g.pago_em)}` : K.prazo(g.vencimento, hoje).replace('atrasada', 'atrasado'))),
      td('Ações', h('div', { class: 'botoes' },
        g.pago_em ? h('button', { type: 'button', class: 'btn mini', onclick: () => desfazerGasto(g) }, 'Desfazer') : h('button', { type: 'button', class: 'btn mini principal', onclick: () => pagarGasto(g) }, 'Marcar como pago'),
        h('button', { type: 'button', class: 'btn mini', onclick: () => formGasto(g) }, 'Editar'), h('button', { type: 'button', class: 'btn mini', onclick: () => excluirGasto(g) }, 'Excluir'))));
  }));
}

const pagarGasto = (g) => abrirJanela('Marcar como pago', [h('p', {}, h('b', {}, g.descricao), ` · ${K.reais(K.centavos(g.valor))}`), campo('Quando pagou', { name: 'pago_em', type: 'date', value: K.hojeSP(), max: K.hojeSP(), required: true })],
  { salvar: 'Marcar como pago', aoSalvar: async (v) => { await dados.editarGasto(g.id, { pago_em: v.pago_em }); gravou('Gasto pago'); } });
const desfazerGasto = (g) => abrirJanela('Desfazer pagamento', h('p', {}, `"${g.descricao}" volta a ficar em aberto.`), { salvar: 'Desfazer pagamento', aoSalvar: async () => { await dados.editarGasto(g.id, { pago_em: null }); gravou('Pagamento desfeito'); } });
const excluirGasto = (g) => abrirJanela('Excluir gasto', h('p', {}, `Excluir "${g.descricao}", de ${K.reais(K.centavos(g.valor))}, com vencimento em ${K.dataBR(g.vencimento)}?`, g.pago_em ? ' Ele já foi pago e vai sair do gasto total.' : ''),
  { salvar: 'Excluir', perigo: true, aoSalvar: async () => { await dados.excluirGasto(g); gravou('Gasto excluído'); } });
const cancelarFixo = (f) => abrirJanela('Cancelar gasto', [h('p', {}, h('b', {}, f.descricao), ' não será mais lançado. O que ainda não venceu é apagado.'), h('p', { class: 'info' }, 'O que você já pagou continua no gasto total.')],
  { salvar: 'Cancelar gasto', voltar: 'Voltar', perigo: true, aoSalvar: async () => { await dados.editarFixo(f.id, { ativo: false }, K.hojeSP()); gravou('Gasto cancelado'); } });
const excluirFixo = (f) => abrirJanela('Excluir gasto que se repete', h('p', {}, `Excluir "${f.descricao}" e tudo dele que está em aberto, inclusive atrasado? O que já foi pago continua nos lançamentos.`),
  { salvar: 'Excluir', perigo: true, aoSalvar: async () => { await dados.excluirFixo(f.id); gravou('Gasto excluído'); } });

// g = lançamento em edição; f = gasto que se repete em edição; nenhum = cadastro novo
function formGasto(g, f) {
  const hoje = K.hojeSP(); const x = g || f; const novo = !x;
  const repete = h('select', { name: 'repete' }, [['', 'Não, foi uma vez só'], ['mensal', 'Sim, todo mês'], ['anual', 'Sim, todo ano']].filter(([v]) => !f || v).map(([v, t]) => h('option', { value: v, selected: v === (f?.periodo || '') }, t)));
  const data = campo('Data', { name: 'data', type: 'date', required: true, value: g?.vencimento || (f?.ativo ? f.inicio : hoje) });
  const pago = h('label', {}, 'Já pagou?', h('select', { name: 'pago' }, h('option', { value: '1' }, 'Sim'), h('option', { value: '' }, 'Ainda não')));
  const frase = h('p', { class: 'info largo', 'aria-live': 'polite' });
  const quadro = h('div', { class: 'campos' },
    campo('O que é', { name: 'descricao', required: true, maxlength: 160, value: x?.descricao, placeholder: 'Ex.: domínio do site' }), escolha('Categoria', 'categoria', Object.entries(CATEGORIAS), x?.categoria || 'ferramentas'),
    campo('Valor (R$)', { name: 'valor', required: true, inputmode: 'decimal', value: paraCampo(x?.valor), placeholder: '0,00' }),
    !g && h('label', {}, 'Repete?', repete), data, novo && pago,
    g?.pago_em && campo('Pago em', { name: 'pago_em', type: 'date', max: hoje, required: true, value: g.pago_em }), !g && frase);
  const ver = () => {
    if (g) { data.firstChild.data = 'Vencimento'; return; }
    const r = repete.value; const d = $('input', data).value; const v = K.lerValor($('[name=valor]', quadro).value);
    data.firstChild.data = r ? (f && !f.ativo ? 'Volta a pagar em' : 'Primeiro pagamento') : 'Data do gasto';
    if (novo) { pago.hidden = !d || d > hoje; pago.firstChild.data = r ? 'Já pagou os que venceram?' : 'Já pagou?'; }
    frase.hidden = !(r && d && v); if (!frase.hidden) frase.textContent = r === 'anual' ? `Todo ano, em ${K.diaMes(d)}, você paga ${K.reais(v)}.` : `Todo mês, no dia ${Number(d.slice(8))}, você paga ${K.reais(v)}.`;
  };
  quadro.addEventListener('input', ver); ver();
  abrirJanela(novo ? 'Novo gasto' : f && !f.ativo ? 'Reativar gasto' : 'Editar gasto', quadro, { salvar: f && !f.ativo ? 'Reativar' : 'Salvar', aoSalvar: async (v) => {
    exigir(v.descricao.trim(), 'Escreva o que é o gasto.');
    const base = { descricao: v.descricao.trim(), categoria: v.categoria, valor: emReais(valorDe(v.valor, 'o valor')) };
    if (g) await dados.editarGasto(g.id, { ...base, vencimento: v.data, ...(g.pago_em ? { pago_em: v.pago_em } : {}) });
    else if (f) await dados.editarFixo(f.id, { ...base, periodo: v.repete, inicio: v.data, ativo: true }, hoje);
    else if (v.repete) {
      const criado = await dados.criarFixo({ ...base, periodo: v.repete, inicio: v.data });
      if (v.pago && v.data <= hoje) { gravou(await quitar('gastos', 'fixo_id', criado.id, 'Gasto salvo')); return; }
    } else await dados.criarGasto({ ...base, vencimento: v.data, pago_em: v.pago && v.data <= hoje ? v.data : null });
    gravou('Gasto salvo');
  } });
}
