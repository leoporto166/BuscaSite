import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../public/painel/js/calculos.js';

const g = (situacao, n, extra = {}) => ({ canal: 'whatsapp', nicho: 'Bar', cidade: 'X', situacao, chamado: null, respondeu: null, fim: null, n, ...extra });

test('funil: quem recusou ou fechou conta como resposta', () => {
  const r = K.resumo([g('aguardando', 210), g('conversando', 14), g('recusou', 11)]);
  assert.equal(r.chamados, 235); assert.equal(r.responderam, 25);
  assert.equal(K.pctTexto(r.responderam, r.chamados), '10,6%');
  assert.equal(K.pctTexto(r.recusou, r.responderam), '44%');
  assert.equal(K.pctTexto(r.recusou, r.chamados), '4,7%');
  assert.equal(K.pctTexto(r.fechou, r.responderam), '0%');
  assert.equal(K.pctTexto(0, 0), '—');
});

test('filtro de período só pega quem tem data; canal vazio vira "sem"', () => {
  const gs = [g('aguardando', 5), g('aguardando', 2, { chamado: '2026-12-22' }), g('recusou', 1, { canal: null })];
  assert.equal(K.resumo(K.filtrar(gs, { de: '2026-12-20', ate: '2026-12-23' })).chamados, 2);
  assert.equal(K.resumo(K.filtrar(gs, { canal: 'sem' })).chamados, 1);
});

test('a mesma cidade escrita de jeitos diferentes vira uma linha', () => {
  const l = K.porChave(K.juntarCidades([['Goiania, GO', 58], ['Goiânia, GO', 97], ['Goiânia, Goiás', 52], ['São Paulo, SP', 1], ['Setor Bueno, Goiânia', 2], [null, 3]].map(([cidade, n]) => g('aguardando', n, { cidade }))), 'cidade');
  assert.deepEqual(l.map((x) => [x.nome, x.chamados]), [['Goiânia, GO', 207], ['', 3], ['Setor Bueno, Goiânia', 2], ['São Paulo, SP', 1]]);
});

test('série por dia e por semana não perde ninguém', () => {
  const gs = [g('aguardando', 2, { chamado: '2026-01-01' }), g('aguardando', 3, { chamado: '2026-04-30' })];
  assert.equal(K.serie(gs, 'chamado', '2026-01-01', '2026-01-03').length, 3);
  assert.equal(K.serie(gs, 'chamado', '2026-01-01', '2026-04-30').reduce((t, p) => t + p.n, 0), 5);
});

test('frases', () => {
  assert.equal(K.deCada(25, 235, 'chamados', ['respondeu', 'responderam']), 'De cada 10 chamados, cerca de 1 respondeu.');
  assert.equal(K.deCada(0, 25, 'que responderam', ['fechou', 'fecharam']), 'Dos 25 que responderam, nenhum fechou ainda.');
});

test('valores em reais', () => {
  for (const [t, v] of [['1.200', 120000], ['1.200,50', 120050], ['459,99', 45999], ['459.99', 45999], ['R$ 350', 35000], ['0', 0]]) assert.equal(K.lerValor(t), v, t);
  for (const t of ['', 'abc', '-5', '1,234,5']) assert.equal(K.lerValor(t), null, t);
});

test('parcelas somam o total e respeitam o fim do mês', () => {
  const p = K.parcelas(10000, 3, '2027-01-31');
  assert.equal(p.reduce((t, x) => t + x.valor, 0), 10000);
  assert.deepEqual(p.map((x) => x.vencimento), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.equal(K.somaMeses('2026-12-15', 1), '2027-01-15');
});

test('ganho total, gasto total e sobra só contam o que foi pago', () => {
  const t = K.totais([{ valor: 59.9, pago_em: '2025-03-10' }, { valor: 990, pago_em: '2026-12-01' }, { valor: 500, pago_em: null }], [{ valor: 40, pago_em: '2024-12-14' }, { valor: 9, pago_em: null }]);
  assert.deepEqual(t, { ganho: 104990, nGanho: 2, gasto: 4000, nGasto: 1, sobra: 100990, desde: '2024-12-14' });
  assert.equal(K.totais([], []).ganho, 0);
});

test('gastos do mês e custo fixo com o anual dividido por 12', () => {
  const g = [{ valor: 100, vencimento: '2026-12-05', pago_em: '2026-12-05' }, { valor: 20, vencimento: '2026-12-30', pago_em: null }, { valor: 7, vencimento: '2026-11-30', pago_em: null }];
  const r = K.resumoGastos(g, [{ ativo: true, periodo: 'mensal', valor: 100 }, { ativo: true, periodo: 'anual', valor: 40 }, { ativo: false, periodo: 'mensal', valor: 5 }], '2026-12-22');
  assert.equal(r.pago, 10000); assert.equal(r.aPagar, 2000); assert.equal(r.atrasado, 700); assert.equal(r.fixoMensal, 10333); assert.equal(r.nFixos, 2);
});

test('finanças do mês', () => {
  const hoje = '2026-12-22';
  const cob = [
    { valor: 100.1, vencimento: '2026-11-30', pago_em: '2026-12-01' }, { valor: 0.2, vencimento: '2026-12-10', pago_em: '2026-12-10' },
    { valor: 50, vencimento: '2026-12-22', pago_em: null }, { valor: 30, vencimento: '2026-11-10', pago_em: null }, { valor: 9, vencimento: '2027-01-10', pago_em: null }];
  const cli = [{ recorrente: true, situacao: 'ativo', valor_mensal: 59.9 }, { recorrente: true, situacao: 'pausado', valor_mensal: 10 }];
  const f = K.financas(cob, cli, hoje);
  assert.equal(f.recebido, 10030); assert.equal(f.aReceber, 5000); assert.equal(f.atrasado, 3000); assert.equal(f.recorrente, 5990);
  assert.equal(K.situacaoCobranca(cob[2], hoje), 'hoje'); assert.equal(K.prazo('2026-12-21', hoje), 'atrasada há 1 dia');
  assert.equal(K.proximas(cob, hoje).length, 3);
  assert.deepEqual(K.recebidoPorMes(cob, '2026-12', 2), [{ mes: '2026-11', valor: 0 }, { mes: '2026-12', valor: 10030 }]);
});
