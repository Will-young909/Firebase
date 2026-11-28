const { normalizeActivityQuestions, isAnswerCorrect } = require('../../utils/activityNormalizer');

describe('normalizeActivityQuestions', () => {
  test('converte options array com correct 1-based para letras corretas', () => {
    const activity = {
      questions: [
        {
          text: '5 + 3?',
          options: ['8', '6', '9', '7'],
          correct: '1'
        },
        {
          text: '2 * 4?',
          options: ['6', '8', '10', '12'],
          correct: '2'
        }
      ]
    };

    const normalized = normalizeActivityQuestions(activity);
    expect(normalized[0].correct).toBe('A');
    expect(normalized[0].options.A).toBe('8');
    expect(normalized[1].correct).toBe('B');
    expect(normalized[1].options.B).toBe('8');
  });

  test('mantem corretos que ja sao letras', () => {
    const activity = {
      questions: [
        {
          text: 'x?',
          options: { A: '1', B: '2' },
          correct: 'B'
        }
      ]
    };

    const normalized = normalizeActivityQuestions(activity);
    expect(normalized[0].correct).toBe('B');
  });

  test('converte options objeto com correct numerico 1-based', () => {
    const activity = {
      questions: [
        {
          text: 'x?',
          options: { '1': '1', '2': '2', '3': '3' },
          correct: '2'
        }
      ]
    };

    const normalized = normalizeActivityQuestions(activity);
    expect(normalized[0].correct).toBe('B');
    expect(normalized[0].options['2']).toBe('2');
  });

  test('nao quebra com correct invalido', () => {
    const activity = {
      questions: [
        {
          text: 'x?',
          options: ['a', 'b'],
          correct: '99'
        }
      ]
    };

    const normalized = normalizeActivityQuestions(activity);
    expect(normalized[0].correct).toBe('99');
  });

  test('trata options vazio ([]) como questao escrita e preserva correctAnswer', () => {
    const activity = {
      questions: [
        {
          text: 'Qual o resultado?',
          type: 'short_text',
          options: [],
          correctAnswer: 'R$ 120,00.'
        },
        {
          text: 'Disserte sobre frações.',
          type: 'long_text',
          options: [],
          correctAnswer: 'a) 84 alunos; b) 60 alunos; c) 96 alunos.'
        }
      ]
    };

    const normalized = normalizeActivityQuestions(activity);
    expect(normalized[0].options).toBeNull();
    expect(normalized[0].type).toBe('short_text');
    expect(normalized[0].correctAnswer).toBe('R$ 120,00.');
    expect(normalized[1].options).toBeNull();
    expect(normalized[1].type).toBe('long_text');
    expect(normalized[1].correctAnswer).toBe('a) 84 alunos; b) 60 alunos; c) 96 alunos.');
  });

  test('trata options objeto vazio como questao escrita', () => {
    const activity = {
      questions: [
        {
          text: 'Escreva sua resposta.',
          options: {},
          correctAnswer: 'Resposta esperada aqui'
        }
      ]
    };

    const normalized = normalizeActivityQuestions(activity);
    expect(normalized[0].options).toBeNull();
    expect(normalized[0].type).toBe('short_text');
    expect(normalized[0].correctAnswer).toBe('Resposta esperada aqui');
  });
});

describe('isAnswerCorrect', () => {
  test('aceita letra correta para correct numerico 1-based', () => {
    const question = { options: { A: '8', B: '6' }, correct: '1' };
    expect(isAnswerCorrect(question, 'A')).toBe(true);
    expect(isAnswerCorrect(question, 'B')).toBe(false);
  });

  test('aceita letra correta para correct letra', () => {
    const question = { options: { A: '8', B: '6' }, correct: 'B' };
    expect(isAnswerCorrect(question, 'B')).toBe(true);
    expect(isAnswerCorrect(question, 'A')).toBe(false);
  });

  test('case-insensitive para letras', () => {
    const question = { options: { A: '8', B: '6' }, correct: 'a' };
    expect(isAnswerCorrect(question, 'A')).toBe(true);
  });

  test('retorna false para resposta vazia', () => {
    const question = { options: { A: '8' }, correct: '1' };
    expect(isAnswerCorrect(question, null)).toBe(false);
    expect(isAnswerCorrect(question, '')).toBe(false);
    expect(isAnswerCorrect(question, undefined)).toBe(false);
  });

  test('corrige questao escrita comparando com correctAnswer (case-insensitive)', () => {
    const question = { type: 'short_text', options: null, correctAnswer: 'Pikachu' };
    expect(isAnswerCorrect(question, 'Pikachu')).toBe(true);
    expect(isAnswerCorrect(question, 'pikachu')).toBe(true);
    expect(isAnswerCorrect(question, 'Charmander')).toBe(false);
    expect(isAnswerCorrect(question, '')).toBe(false);
  });

  test('corrige questao long_text com numeric correctAnswer', () => {
    const question = { type: 'long_text', options: null, correctAnswer: '120' };
    expect(isAnswerCorrect(question, '120')).toBe(true);
    expect(isAnswerCorrect(question, '150')).toBe(false);
  });
});
