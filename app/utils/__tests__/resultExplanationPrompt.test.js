'use strict';

const buildResultExplanationPrompt = require('../resultExplanationPrompt');

describe('buildResultExplanationPrompt', () => {
  test('pede uma explicação matemática sem presumir o raciocínio do aluno', () => {
    const prompt = buildResultExplanationPrompt({
      question: 'Resolva x² - 5x + 6 = 0.',
      optionsText: 'A) x=1 e x=6, B) x=2 e x=3, C) x=-2 e x=-3',
      correctAnswer: 'B',
      selectedAnswer: 'C'
    });

    expect(prompt).toContain('não teve acesso ao raciocínio ou aos cálculos do aluno');
    expect(prompt).toContain('Não invente a causa do erro');
    expect(prompt).toContain('Resposta Correta: Alternativa "B"');
    expect(prompt).toContain('Resposta do Aluno: Alternativa "C"');
  });
});
