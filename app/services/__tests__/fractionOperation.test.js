'use strict';

/**
 * Testes do solver `fraction_operation`.
 *
 * Foco na SEMÃ‚NTICA das duas bases diferentes:
 *   - fraÃ§Ã£o do VOLUME ATUAL  -> multiplica pelo que hÃ¡ no reservatÃ³rio;
 *   - fraÃ§Ã£o da CAPACIDADE    -> soma/retira o valor absoluto (capacidade = 1).
 * Confundir as duas foi o que produzia respostas erradas.
 */

const M = require('../MathValueService');
const Solvers = require('../ProblemSolverService');
const Factory = require('../QuestionFactoryService');

const resolver = data => Solvers.solveStructuredProblem({ type: 'fraction_operation', data });

/** Monta o fluxo completo: enunciado real + data, como a IA devolveria. */
const viaFluxo = (enunciado, data) => Factory.construirQuestao({
  bruto: { question: enunciado, problem: { type: 'fraction_operation', data } },
  habilidade: 'FraÃ§Ãµes', dificuldade: 'medio', semente: 42
});

const ENUNCIADO_15_32 =
  'Um reservatÃ³rio de Ã¡gua possui inicialmente 7/12 de sua capacidade total preenchida. ' +
  'Em seguida, sÃ£o retirados 5/8 do volume que havia no reservatÃ³rio. ' +
  'Por fim, sÃ£o adicionados 3/12 da capacidade total do reservatÃ³rio. ' +
  'Qual Ã© a fraÃ§Ã£o final da capacidade total que o reservatÃ³rio contÃ©m?';

const ENUNCIADO_62_105 =
  'Um reservatÃ³rio possui inicialmente 3/5 da capacidade preenchida. ' +
  'SÃ£o retirados 4/7 do volume presente. Depois sÃ£o adicionados 1/3 da capacidade total.';

describe('fraction_operation â€” os dois casos exigidos', () => {
  test('7/12, remove 5/8 do ATUAL, add 3/12 do TOTAL => 15/32', () => {
    const r = resolver({
      initial: '7/12',
      steps: [
        { op: 'remove_fraction_of_current', value: '5/8' },
        { op: 'add_fraction_of_total', value: '3/12' }
      ]
    });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('15/32');
    // 7/12 - 35/96 = 7/32 ; 7/32 + 1/4 = 15/32
    expect(M.iguais(r.detalhe.fractionOfTotal, M.rat(15n, 32n))).toBe(true);
  });

  test('3/5, remove 4/7 do ATUAL, add 1/3 do TOTAL => 62/105', () => {
    const r = resolver({
      initial: '3/5',
      steps: [
        { op: 'remove_fraction_of_current', value: '4/7' },
        { op: 'add_fraction_of_total', value: '1/3' }
      ]
    });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('62/105');
  });

  test('fluxo completo com o enunciado real produz 15/32 e gabarito coerente', () => {
    const r = viaFluxo(ENUNCIADO_15_32, {
      initial: '7/12',
      steps: [
        { op: 'remove_fraction_of_current', value: '5/8' },
        { op: 'add_fraction_of_total', value: '3/12' }
      ]
    });
    expect(r.ok).toBe(true);
    expect(r.solucao.exactAnswer).toBe('15/32');

    // O gabarito aponta exatamente para 15/32 e nÃ£o hÃ¡ alternativa equivalente.
    expect(r.question.options[r.question.correct]).toBe('15/32');
    Object.entries(r.question.options).forEach(([chave, texto]) => {
      if (chave === r.question.correct) return;
      expect(M.iguais(M.lerValor(texto), M.rat(15n, 32n))).toBe(false);
    });
  });

  test('fluxo completo do segundo caso produz 62/105', () => {
    const r = viaFluxo(ENUNCIADO_62_105, {
      initial: '3/5',
      steps: [
        { op: 'remove_fraction_of_current', value: '4/7' },
        { op: 'add_fraction_of_total', value: '1/3' }
      ]
    });
    expect(r.ok).toBe(true);
    expect(r.solucao.exactAnswer).toBe('62/105');
    expect(r.question.options[r.question.correct]).toBe('62/105');
  });
});

describe('fraction_operation â€” semÃ¢ntica: atual x capacidade', () => {
  const base = { initial: '7/12' };

  test('remove do ATUAL multiplica pelo volume que hÃ¡', () => {
    // 7/12 * (1 - 5/8) = 7/12 * 3/8 = 21/96 = 7/32
    const r = resolver({ ...base, steps: [{ op: 'remove_fraction_of_current', value: '5/8' }] });
    expect(r.exactAnswer).toBe('7/32');
  });

  test('remove da CAPACIDADE Ã© absoluto (7/12 - 5/8 fica negativo => recusado)', () => {
    const r = resolver({ ...base, steps: [{ op: 'remove_fraction_of_total', value: '5/8' }] });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('invalid_data');
  });

  test('add da CAPACIDADE Ã© absoluto; add do ATUAL multiplica', () => {
    const daCapacidade = resolver({ ...base, steps: [{ op: 'add_fraction_of_total', value: '3/12' }] });
    // 7/12 + 1/4 = 7/12 + 3/12 = 10/12 = 5/6
    expect(daCapacidade.exactAnswer).toBe('5/6');

    const doAtual = resolver({ ...base, steps: [{ op: 'add_fraction_of_current', value: '3/12' }] });
    // 7/12 + 7/12 * 1/4 = 7/12 * 5/4 = 35/48
    expect(doAtual.exactAnswer).toBe('35/48');
  });

  test('remove e add encadeados mantÃªm a ordem dos passos', () => {
    const r = resolver({
      initial: '1/2',
      steps: [
        { op: 'add_fraction_of_total', value: '1/4' },

        { op: 'remove_fraction_of_current', value: '1/2' }
      ]
    });
    // 1/2 + 1/4 = 3/4 ; 3/4 - 3/4 * 1/2 = 3/8
    expect(r.exactAnswer).toBe('3/8');
  });

  test('`total` converte a fraÃ§Ã£o do total em volume absoluto', () => {
    const r = resolver({
      initial: '3/5', total: 1350,
      steps: [
        { op: 'remove_fraction_of_total', value: '1/3' },
        { op: 'add_fraction_of_total', value: '2/9' }
      ]
    });
    // 3/5 - 1/3 + 2/9 = 22/45 ; 22/45 * 1350 = 660  (nunca 1365)
    expect(r.exactAnswer).toBe('660');
    expect(r.detalhe.fractionOfTotal).toEqual(M.rat(22n, 45n));
  });
});

describe('fraction_operation — aritmética racional exata', () => {
  test('multiplicação de frações', () => {
    expect(M.formatar(M.multiplica(M.rat(3n, 5n), M.rat(4n, 7n)))).toBe('12/35');
  });

  test('soma de frações com denominadores diferentes', () => {
    expect(M.formatar(M.soma(M.rat(7n, 32n), M.rat(1n, 4n)))).toBe('15/32');
  });

  test('subtração de frações com denominadores diferentes', () => {
    expect(M.formatar(M.subtrai(M.rat(7n, 12n), M.rat(35n, 96n)))).toBe('7/32');
  });

  test('simplificação por MDC (3/12 = 1/4, 62/105 é irredutível)', () => {
    expect(M.formatar(M.rat(3n, 12n))).toBe('1/4');
    expect(M.formatar(M.rat(62n, 105n))).toBe('62/105');
  });

  test('fração equivalente é reconhecida como igual (0,6 = 3/5 = LaTeX)', () => {
    const alvo = M.rat(3n, 5n);
    expect(M.iguais(M.lerValor('0,6'), alvo)).toBe(true);
    expect(M.iguais(M.lerValor('0.6'), alvo)).toBe(true);
    expect(M.iguais(M.lerValor('\\frac{3}{5}'), alvo)).toBe(true);
    expect(M.iguais(M.lerValor('3/5'), alvo)).toBe(true);
  });

  test('comparação não depende de ponto flutuante', () => {
    // 1/10 + 2/10 = 3/10 exato; em float daria 0.30000000000000004
    const soma = M.soma(M.rat(1n, 10n), M.rat(2n, 10n));
    expect(M.formatar(soma)).toBe('3/10');
    expect(M.iguais(soma, M.lerValor('0,3'))).toBe(true);
  });
});

describe('fraction_operation — dados malformados são recusados', () => {
  test('fração inicial ausente', () => {
    expect(resolver({ steps: [] }).success).toBe(false);
  });

  test('fração inicial inteira é recusada', () => {
    expect(resolver({ initial: '1350', steps: [] }).reason).toBe('invalid_data');
  });

  test('operação desconhecida é recusada (não é adivinhada)', () => {
    const r = resolver({ initial: '7/12', steps: [{ op: 'multiplica_por', value: '3/4' }] });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('unsupported_operation');
  });

  test('resultado negativo é recusado', () => {
    const r = resolver({ initial: '1/2', steps: [{ op: 'remove_fraction_of_total', value: '3/4' }] });
    expect(r.success).toBe(false);
  });
});

describe('Coerência enunciado x problem.data (origem do 31/32)', () => {
  const dataDivergente = {
    initial: '7/12',
    steps: [
      { op: 'remove_fraction_of_current', value: '5/8' },
      { op: 'add_fraction_of_total', value: '3/4' }
    ]
  };

  test('REPRODUZ O BUG: data com 3/4 gerava 31/32 para um enunciado que diz 3/12', () => {
    // Documenta a causa raiz: o solver estava certo; o `data` é que divergia.
    expect(resolver(dataDivergente).exactAnswer).toBe('31/32');
  });

  test('esse data divergente agora é REJEITADO antes de gerar a questão', () => {
    const r = viaFluxo(ENUNCIADO_15_32, dataDivergente);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('invalid_structure');
    expect(r.erros.join(' ')).toMatch(/3\/4/);
  });

  test('número que está no data e não no enunciado é apontado', () => {
    const c = Factory.verificarCoerenciaTextoDados(ENUNCIADO_15_32, { type: 'fraction_operation', data: dataDivergente });
    expect(c.ok).toBe(false);
    expect(c.erros.join(' ')).toMatch(/não aparece no enunciado/);
  });

  test('fração citada no enunciado e ausente do data é apontada', () => {
    const c = Factory.verificarCoerenciaTextoDados(ENUNCIADO_15_32, {
      type: 'fraction_operation',
      data: { initial: '7/12', steps: [{ op: 'remove_fraction_of_current', value: '5/8' }] }
    });
    expect(c.ok).toBe(false);
    expect(c.erros.join(' ')).toMatch(/ausente de problem\.data/);
  });

  test('enunciado e data coerentes passam', () => {
    const c = Factory.verificarCoerenciaTextoDados(ENUNCIADO_62_105, {
      type: 'fraction_operation',
      data: { initial: '3/5', steps: [{ op: 'remove_fraction_of_current', value: '4/7' }, { op: 'add_fraction_of_total', value: '1/3' }] }
    });
    expect(c.ok).toBe(true);
    expect(c.erros).toEqual([]);
  });

  test('LaTeX no enunciado é normalizado e não acusa falso erro', () => {
    const c = Factory.verificarCoerenciaTextoDados(
      'Inicialmente \\frac{7}{12} da capacidade. Retira-se \\frac{5}{8} do volume e soma-se \\frac{3}{12} do total.',
      { type: 'fraction_operation', data: { initial: '7/12', steps: [{ op: 'remove_fraction_of_current', value: '5/8' }, { op: 'add_fraction_of_total', value: '3/12' }] } }
    );
    expect(c.ok).toBe(true);
  });

  test('decimal equivalente à fração não acusa falso erro (0,25 = 3/12 = 1/4)', () => {
    const c = Factory.verificarCoerenciaTextoDados(
      'Começa com 7/12, tira-se 5/8 do volume atual e soma-se 0,25 da capacidade total.',
      { type: 'fraction_operation', data: { initial: '7/12', steps: [{ op: 'remove_fraction_of_current', value: '5/8' }, { op: 'add_fraction_of_total', value: '0,25' }] } }
    );
    expect(c.ok).toBe(true);
  });

  test('enunciado sem números não é julgado (não há o que comparar)', () => {
    const c = Factory.verificarCoerenciaTextoDados('Enunciado genérico sem qualquer medida.', {
      type: 'addition', data: { values: [1, 2] }
    });
    expect(c.semTexto).toBe(true);
    expect(c.ok).toBe(true);
  });
});
