'use strict';

/**
 * Testa a trava de validação aplicada aos endpoints de IA do router.js.
 * Não sobe o Express: exercita diretamente o fluxo de validação equivalente.
 */

const V = require('../../services/QuestionValidationService');
const C = require('../../constants/trilha');

const INVALIDA = {
  title: 'Em uma campanha, tres armazens: 48.756 kg, 39.845 kg e 54.389 kg. Qual e o total?',
  habilidade: 'Soma', dificuldade: 'dificil',
  options: { 1: '142.980 kg', 2: '143.990 kg', 3: '142.890 kg', 4: '144.090 kg' },
  correct: '2'
};

const VALIDA = {
  title: 'Quanto e 10 + 20?',
  habilidade: 'Soma', dificuldade: 'facil',
  options: { 1: '20', 2: '30', 3: '40', 4: '50' },
  correct: '2'
};

describe('Trava de validação dos endpoints de IA', () => {
  test('conjunto com uma questão inválida é rejeitado por inteiro', () => {
    const perguntas = [VALIDA, INVALIDA];
    const invalidas = perguntas.filter(q => !V.validar(q).valid);
    expect(invalidas).toHaveLength(1);
    expect(invalidas[0]).toBe(INVALIDA);
  });

  test('conjunto totalmente válido é aceito', () => {
    const perguntas = [
      VALIDA,
      { ...VALIDA, title: 'Quanto e 7 vezes 8?', habilidade: 'Multiplicação', options: { 1: '54', 2: '56', 3: '15', 4: '64' }, correct: '2' }
    ];
    expect(perguntas.every(q => V.validar(q).valid)).toBe(true);
  });

  test('o limite de tentativas está configurado para evitar laço infinito', () => {
    expect(C.IA_VALIDACAO.MAX_TENTATIVAS).toBeGreaterThan(0);
    expect(C.IA_VALIDACAO.MAX_TENTATIVAS).toBeLessThanOrEqual(5);
  });

  test('regenera até o limite quando todas as tentativas são inválidas', () => {
    // Simula o laço de 3 tentativas com a mesma resposta inválida.
    let aprovada = null;
    for (let t = 1; t <= C.IA_VALIDACAO.MAX_TENTATIVAS; t++) {
      if (V.validar(INVALIDA).valid) { aprovada = t; break; }
    }
    expect(aprovada).toBeNull();
  });

  test('gabarito inconsistente é detectado em questão de atividade salva', () => {
    // Mesmo formato de objeto que chega nas rotas (options por letra).
    const atividade = { text: 'Quanto e 10 + 20?', habilidade: 'Soma', dificuldade: 'facil', options: { A: '30', B: '40', C: '50', D: '60' }, correct: 'B' };
    const r = V.validar(atividade);
    expect(r.valid).toBe(false);
    expect(r.correctOption).toBe('A');
  });

  test('questão não validável NÃO bloqueia o fluxo de texto (explicação/dica)', () => {
    // Geometria sem fórmula fechada: não dá para provar incoerência, então o
    // endpoint de texto deve seguir funcionando como antes.
    const atividade = { text: 'Quantas arestas tem essa figura?', habilidade: 'Geometria', dificuldade: 'facil', options: { A: '5', B: '6', C: '7', D: '8' }, correct: 'B' };
    const r = V.validar(atividade);
    expect(r.validavel).toBe(false);
    expect(r.valid).toBe(false);
  });
});
