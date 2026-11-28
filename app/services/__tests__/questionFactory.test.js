'use strict';

const M = require('../MathValueService');
const Solvers = require('../ProblemSolverService');
const Distractors = require('../DistractorService');
const Factory = require('../QuestionFactoryService');

const montar = (problem, unidade = null, semente = 42) => {
  const solucao = Solvers.solveStructuredProblem(problem);
  return { solucao, alt: Distractors.montarAlternativas({ problem, tipo: solucao.tipo, answer: solucao.answer, unidade, semente }) };
};

const PROBLEMA_FRACOES = {
  type: 'fraction_operation',
  data: { initial: '3/5', steps: [{ op: 'remove_fraction_of_current', value: '4/7' }, { op: 'add_fraction_of_total', value: '1/3' }] }
};

describe('Distratores e gabarito', () => {
  test('as 4 alternativas são distintas entre si', () => {
    const { alt } = montar({ type: 'addition', data: { values: [48756, 39845, 54389] } });
    const textos = Object.values(alt.options);
    expect(textos).toHaveLength(4);
    expect(new Set(textos).size).toBe(4);
  });

  test('o gabarito aponta exatamente para a resposta calculada', () => {
    [
      { type: 'addition', data: { values: [48756, 39845, 54389] } },
      PROBLEMA_FRACOES,
      { type: 'equal_volume_cylinder_sphere', data: { cylinder_radius: 3, cylinder_height: 12 } },
      { type: 'area', data: { shape: 'triangle', a: 14, h: 9 } }
    ].forEach(problem => {
      const { solucao, alt } = montar(problem);
      expect(M.iguais(M.lerValor(alt.options[alt.correct]), solucao.answer)).toBe(true);
    });
  });

  test('o gabarito não fica sempre na mesma posição', () => {
    const posicoes = new Set();
    for (let s = 1; s <= 40; s++) {
      posicoes.add(Distractors.montarAlternativas({
        problem: { type: 'addition', data: { values: [48756, 39845, 54389] } },
        tipo: 'addition',
        answer: M.rat(142990),
        semente: s
      }).correct);
    }
    expect(posicoes.size).toBeGreaterThan(1);
  });

  test('distratores reproduzem erros típicos, não números aleatórios', () => {
    const problema = { type: 'addition', data: { values: [48756, 39845, 54389] } };
    const { alt } = montar(problema);
    const textos = Object.values(alt.options).map(t => M.lerValor(t));
    // Erros característicos: esqueceu a 3ª parcela (88601) e inverteu a ordem
    // (54389 - 39845 = 14544). Nada de valores aleatórios.
    expect(textos.some(v => M.iguais(v, M.rat(88601)))).toBe(true);
    expect(textos.some(v => M.iguais(v, M.rat(14544)))).toBe(true);
    // O produto de tudo (4.815.624.489) é barrado pelo filtro de plausibilidade.
    expect(textos.some(v => M.iguais(v, M.rat(88601 * 54389)))).toBe(false);
  });

  test('nenhuma alternativa repete a resposta correta', () => {
    const { solucao, alt } = montar(PROBLEMA_FRACOES);
    Object.entries(alt.options).forEach(([chave, texto]) => {
      if (chave === alt.correct) return;
      expect(M.iguais(M.lerValor(texto), solucao.answer)).toBe(false);
    });
  });

  test('com `total`, os distractors saem na MESMA unidade da resposta', () => {
    const problema = {
      type: 'fraction_operation',
      data: { initial: '3/5', total: 1350, steps: [{ op: 'remove_fraction_of_total', value: '1/3' }, { op: 'add_fraction_of_total', value: '2/9' }] }
    };
    const { solucao, alt } = montar(problema, 'litros');
    expect(solucao.exactAnswer).toBe('660');
    // Nenhuma alternativa pode ser uma fração crua quando a resposta é volume.
    Object.values(alt.options).forEach(texto => {
      expect(texto).toMatch(/litros/);
      expect(texto).not.toMatch(/\//);
    });
  });

  test('fração continua sendo fração quando não há `total`', () => {
    const { solucao, alt } = montar(PROBLEMA_FRACOES);
    expect(solucao.exactAnswer).toBe('62/105');
    expect(alt.options[alt.correct]).toBe('62/105');
  });
});

describe('Validação final contra a resposta do solucionador', () => {
  const Validacao = require('../QuestionValidationService');

  const comResposta = (problem, unidade) => {
    const r = Factory.construirQuestao({
      bruto: {
        title: 'T', description: 'D', question: 'Enunciado suficientemente longo para passar na validação de estrutura.',
        problem, unit: unidade
      },
      habilidade: 'Habilidade', dificuldade: 'dificil', semente: 11
    });
    return r;
  };

  test('questão do pipeline é APROVADA mesmo quando o texto não é re-interpretável', () => {
    const r = comResposta({
      type: 'equal_volume_cylinder_sphere', data: { cylinder_radius: 3, cylinder_height: 12 }
    }, 'cm');
    expect(r.ok).toBe(true);
    const v = Validacao.validar(r.question);
    expect(v.valid).toBe(true);
    expect(v.detalhes.fonte).toBe('solucionador:equal_volume_cylinder_sphere');
    expect(v.correctOption).toBe(r.question.resposta);
  });

  test('radical é reconhecido como resposta (o validador textual não fazia isso)', () => {
    const r = comResposta({ type: 'equal_volume_cylinder_sphere', data: { cylinder_radius: 3, cylinder_height: 12 } }, 'cm');
    expect(r.question.options[r.question.correct]).toBe('3∛3');
    expect(Validacao.validar(r.question).valid).toBe(true);
  });

  test('REJEITA quando a resposta calculada não está entre as alternativas', () => {
    const r = comResposta({ type: 'addition', data: { values: [10, 20, 30] } });
    // Sabota o gabarito: aponta para um distrator.
    const sabotado = { ...r.question, correct: String(((Number(r.question.correct)) % 4) + 1) };
    const v = Validacao.validar(sabotado);
    expect(v.valid).toBe(false);
    expect(v.errors.join(' ')).toMatch(/correct/);
  });

  test('REJEITA quando duas alternativas têm o mesmo valor', () => {
    const r = comResposta({ type: 'addition', data: { values: [10, 20, 30] } });
    const options = { ...r.question.options };
    const chaves = Object.keys(options);
    options[chaves[0]] = options[chaves[1]]; // duplica o valor
    const v = Validacao.validar({ ...r.question, options });
    expect(v.valid).toBe(false);
  });
});

describe('QuestionFactory — a IA não decide a resposta', () => {
  const brutoFractions = {
    title: 'Reservatório de água',
    description: 'Problema de frações sucessivas.',
    habilidade: 'Frações',
    dificuldade: 'dificil',
    problem: PROBLEMA_FRACOES,
    question: 'Um reservatório está com 3/5 da capacidade. Retiram-se 4/7 da água presente e adiciona-se 1/3 da capacidade total. Que fração da capacidade resta?'
  };

  test('monta a questão com gabarito do backend', () => {
    const r = Factory.construirQuestao({ bruto: brutoFractions, habilidade: 'Frações', dificuldade: 'dificil', semente: 3 });
    expect(r.ok).toBe(true);
    expect(r.solucao.exactAnswer).toBe('62/105');
    expect(r.question.options[r.question.correct]).toBe('62/105');
  });

  test('DESCARTA options e correct enviados pela IA (nunca confia neles)', () => {
    const IA = { ...brutoFractions, options: { 1: '19/35', 2: '8/35', 3: '4/7', 4: '11/21' }, correct: '3' };
    const r = Factory.construirQuestao({ bruto: IA, habilidade: 'Frações', dificuldade: 'dificil', semente: 3 });
    expect(r.ok).toBe(true);
    // Nenhuma alternativa da IA sobreviveu.
    expect(Object.values(r.question.options)).not.toContain('19/35');
    expect(Object.values(r.question.options)).not.toContain('4/7');
    // O gabarito aponta para 62/105, e não para o "3" que a IA mandou.
    expect(r.question.options[r.question.correct]).toBe('62/105');
  });

  test('`correct` incorreto da IA é substituído pelo valor calculado', () => {
    const r = Factory.construirQuestao({ bruto: { ...brutoFractions, correct: '1' }, habilidade: 'Frações', dificuldade: 'dificil', semente: 9 });
    expect(r.question.options[r.question.correct]).toBe('62/105');
  });

  test('tipo não suportado é rejeitado (regenera, não salva)', () => {
    const r = Factory.construirQuestao({
      bruto: { ...brutoFractions, problem: { type: 'tronco_de_piramide', data: {} } },
      habilidade: 'Geometria', dificuldade: 'dificil'
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('unsupported_problem_type');
    expect(r.question).toBeUndefined();
  });

  test('problema ausente é rejeitado por estrutura inválida', () => {
    const r = Factory.construirQuestao({ bruto: { question: 'Enunciado sem estrutura suficiente para o teste.' }, habilidade: 'Frações' });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('invalid_structure');
  });

  test('enunciado curto é rejeitado', () => {
    const r = Factory.construirQuestao({ bruto: { ...brutoFractions, question: '2+2' }, habilidade: 'Frações' });
    expect(r.ok).toBe(false);
    expect(r.erros.join(' ')).toMatch(/enunciado/i);
  });

  test('o prompt proíbe options/correct e declara o tipo permitido', () => {
    const prompt = Factory.montarPrompt({ habilidade: 'Frações', dificuldade: 'dificil', tipo: 'fraction_operation' });
    expect(prompt).toMatch(/NÃO escreva as alternativas/);
    expect(prompt).toMatch(/NÃO escreva a resposta correta/);
    expect(prompt).toMatch(/fraction_operation/);
    expect(prompt).toMatch(/único permitido/);
  });

  /**
   * Regressão: nada exigia que a IA devolvesse o tipo pedido. Pedindo
   * `linear_equation` e recebendo `addition`, a soma era aceita e entrava na
   * trilha rotulada "Equações do 2º Grau".
   */
  describe('tipo pedido x tipo devolvido', () => {
    const bruto = {
      question: 'Some os números 12, 15 e 20 e informe o total obtido.',
      problem: { type: 'addition', data: { values: [12, 15, 20] } }
    };

    test('REJEITA quando a IA devolve outro tipo suportado', () => {
      const r = Factory.construirQuestao({ bruto, habilidade: 'Equações do 2º Grau', semente: 1, tipoSolicitado: 'linear_equation' });
      expect(r.ok).toBe(false);
      expect(r.reason).toBe('tipo_divergente');
      expect(r.erros.join(' ')).toMatch(/linear_equation/);
    });

    test('ACEITA quando o tipo bate com o pedido', () => {
      const r = Factory.construirQuestao({ bruto, habilidade: 'Soma', semente: 1, tipoSolicitado: 'addition' });
      expect(r.ok).toBe(true);
    });

    test('sem tipoSolicitado o comportamento antigo é preservado', () => {
      const r = Factory.construirQuestao({ bruto, habilidade: 'Soma', semente: 1 });
      expect(r.ok).toBe(true);
    });
  });
});
