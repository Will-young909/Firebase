'use strict';

const Validacao = require('../QuestionValidationService');

const Q = (enunciado, options, correct, habilidade = 'Soma', dificuldade = 'facil') => ({
  title: enunciado, habilidade, dificuldade, options, correct
});

describe('QuestionValidationService', () => {
  describe('normalizarNumero (formato brasileiro)', () => {
    const valor = texto => {
      const r = Validacao.normalizarNumero(texto);
      return r.ok ? Validacao.paraDecimal(r.fracao) : `ERRO:${r.motivo}`;
    };

    test.each([
      ['142.990', '142990'],
      ['142990', '142990'],
      ['142 990', '142990'],
      ['142,990', '142990'],
      ['R$ 142.990,00', '142990'],
      ['142.990 kg', '142990'],
      ['142.990,00 kg', '142990'],
      ['1.234,56', '1234.56'],
      ['1,234', '1234'],
      ['0,5', '0.5'],
      ['1.234.567,89', '1234567.89'],
      ['-15,5', '-15.5'],
      ['1/2', '0.5'],
      ['3/4', '0.75'],
      ['-1/2', '-0.5']
    ])('normaliza %s para %s', (entrada, esperado) => {
      expect(valor(entrada)).toBe(esperado);
    });

    test('não converte indevidamente números pequenos com vírgula', () => {
      expect(valor('0,75')).toBe('0.75');
      expect(valor('1,5')).toBe('1.5');
    });

    test('rejeita valores não numéricos', () => {
      expect(Validacao.normalizarNumero('banana').ok).toBe(false);
      expect(Validacao.normalizarNumero('').ok).toBe(false);
      expect(Validacao.normalizarNumero(null).ok).toBe(false);
    });
  });

  describe('avaliarExpressao (sem eval)', () => {
    test('respeita precedência de operadores', () => {
      const f = Validacao.avaliarExpressao('48.756 + 39.845 + 54.389');
      expect(Validacao.paraDecimal(f)).toBe('142990');
    });

    test('calcula divisão e frações exatas', () => {
      expect(Validacao.paraDecimal(Validacao.avaliarExpressao('100/4'))).toBe('25');
      expect(Validacao.paraDecimal(Validacao.avaliarExpressao('2*3+4'))).toBe('10');
    });
  });

  describe('Casos obrigatórios do enunciado', () => {
    test('Caso 1 — questão válida (10 + 20 = 30)', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '30', 3: '40', 4: '50' }, '2'));
      expect(r.valid).toBe(true);
      expect(r.errors).toEqual([]);
      expect(r.calculatedAnswer).toBe('30');
      expect(r.correctOption).toBe('B');
    });

    test('Caso 2 — resposta correta não existe entre as alternativas', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '29', 3: '40', 4: '50' }, '2'));
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toMatch(/não está entre as alternativas/);
      expect(r.calculatedAnswer).toBe('30');
    });

    test('Caso 3 — campo correct aponta para alternativa incorreta', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '30', 2: '40', 3: '50', 4: '60' }, '2'));
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toMatch(/correct/);
      expect(r.correctOption).toBe('A');
    });

    test('Caso 4 — duas alternativas corretas', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '30', 2: '40', 3: '30', 4: '50' }, '1'));
      expect(r.valid).toBe(false);
      expect(r.errors.length).toBeGreaterThan(0);
    });

    test('Caso 5 — exemplo real 48.756 + 39.845 + 54.389', () => {
      const enunciado = 'Em uma grande campanha, tres armazens registraram as quantidades: o primeiro possui 48.756 kg, o segundo possui 39.845 kg e o terceiro possui 54.389 kg. Qual e o total exato de quilogramas?';
      const r = Validacao.validar(Q(enunciado, {
        1: '142.980 kg', 2: '143.990 kg', 3: '142.890 kg', 4: '144.090 kg'
      }, '2', 'Soma', 'dificil'));

      expect(r.valid).toBe(false);
      expect(r.calculatedAnswer).toBe('142990');
      expect(r.errors.join(' ')).toMatch(/não está entre as alternativas/);
    });
  });

  describe('Validação estrutural', () => {
    test('rejeita quantidade incorreta de alternativas', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '30', 3: '40' }, '2'));
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toMatch(/quantidade de alternativas/);
    });

    test('rejeita alternativa vazia', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '', 3: '40', 4: '50' }, '2'));
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toMatch(/vazia/);
    });

    test('rejeita duplicatas mesmo com grafias diferentes (30 vs 30,00)', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '30', 2: '30,00', 3: '40', 4: '50' }, '1'));
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toMatch(/duplicadas/);
    });

    test('rejeita enunciado vazio ou curto demais', () => {
      expect(Validacao.validar(Q('', { 1: '1', 2: '2', 3: '3', 4: '4' }, '1')).valid).toBe(false);
      expect(Validacao.validar(Q('Soma', { 1: '1', 2: '2', 3: '3', 4: '4' }, '1')).valid).toBe(false);
    });

    test('rejeita correct ausente ou fora da faixa', () => {
      expect(Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '30', 3: '40', 4: '50' }, '')).errors.join(' ')).toMatch(/correct/);
      expect(Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '30', 3: '40', 4: '50' }, '9')).errors.join(' ')).toMatch(/correct/);
    });

    test('rejeita dificuldade inválida', () => {
      const r = Validacao.validar(Q('Quanto é 10 + 20?', { 1: '20', 2: '30', 3: '40', 4: '50' }, '2', 'Soma', 'impossivel'));
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toMatch(/dificuldade/);
    });
  });

  describe('Tipos de habilidade existentes no projeto', () => {
    test.each([
      ['Soma', 'Qual o total de 1.250 + 980?', { 1: '2.230', 2: '2.320', 3: '1.230', 4: '2.210' }, '1'],
      ['Subtração', 'Quanto é 50 menos 18?', { 1: '32', 2: '30', 3: '38', 4: '68' }, '1'],
      ['Multiplicação', 'Quanto é 7 vezes 8?', { 1: '54', 2: '56', 3: '15', 4: '64' }, '2'],
      ['Divisão', 'Quanto é 100 dividido por 4?', { 1: '20', 2: '25', 3: '40', 4: '400' }, '2'],
      ['Frações', 'Qual e a metade de 10?', { 1: '0,5', 2: '5', 3: '20', 4: '4' }, '2'],
      ['Porcentagem', 'Quanto e 10 por cento de 200?', { 1: '20', 2: '200', 3: '10', 4: '210' }, '1']
    ])('valida questão de %s', (habilidade, enunciado, options, correct) => {
      const r = Validacao.validar(Q(enunciado, options, correct, habilidade));
      expect(r.errors).toEqual([]);
      expect(r.valid).toBe(true);
    });
  });

  describe('Questões que não podem ser validadas com segurança', () => {
    test('figura sem números nem fórmula fechada é rejeitada', () => {
      const r = Validacao.validar(Q('Quantas arestas tem essa figura?', { 1: '5', 2: '6', 3: '7', 4: '8' }, '2', 'Geometria'));
      expect(r.valid).toBe(false);
      expect(r.validavel).toBe(false);
      expect(r.errors.length).toBeGreaterThan(0);
    });

    test('enunciado sem números suficientes é rejeitado', () => {
      const r = Validacao.validar(Q('Qual o dobro de um número qualquer?', { 1: '2', 2: '3', 3: '4', 4: '5' }, '1', 'Multiplicação'));
      expect(r.valid).toBe(false);
      expect(r.validavel).toBe(false);
    });
  });

  describe('Geometria — regras por figura e grandeza', () => {
    // O enunciado abaixo é a questão de Geometria que já existe no banco.
    const enunciadoPerimetroBanco =
      'Qual é o perímetro de um campo de futebol retangular que mede 40 metros de largura e 90 metros de comprimento?';

    test.each([
      ['perímetro de retângulo (questão real do banco)', enunciadoPerimetroBanco, '260'],
      ['área de retângulo', 'Qual é a área de um retângulo de 5 cm e 8 cm?', '40'],
      ['área de quadrado', 'Qual é a área de um quadrado de lado 9 cm?', '81'],
      ['perímetro de quadrado', 'Qual é o perímetro de um quadrado de lado 7 cm?', '28'],
      ['perímetro de triângulo', 'Qual o perímetro de um triângulo de lados 3 cm, 4 cm e 5 cm?', '12'],
      ['área de triângulo', 'Qual a área de um triângulo de base 10 cm e altura 6 cm?', '30'],
      ['volume de cubo (aresta)', 'Qual o volume de um cubo de aresta 5 cm?', '125'],
      ['volume de cubo (lado)', 'Qual o volume de um cubo de lado 4 cm?', '64'],
      ['volume de paralelepípedo', 'Qual o volume de um paralelepípedo de 2 cm, 3 cm e 4 cm?', '24'],
      ['lados de hexágono', 'Quantos lados tem um hexágono?', '6'],
      ['lados de triângulo', 'Quantos lados tem um triângulo?', '3'],
      ['diagonais de hexágono', 'Quantas diagonais tem um hexágono?', '9'],
      ['diagonais de quadrado', 'Quantas diagonais tem um quadrado?', '2'],
      ['soma dos ângulos de pentágono', 'Qual a soma dos ângulos internos de um pentágono?', '540'],
      ['soma dos ângulos de hexágono', 'Qual é a soma dos ângulos internos de um hexágono?', '720']
    ])('calcula %s', (_caso, enunciado, esperado) => {
      const r = Validacao.determinarResposta(enunciado, 'Geometria');
      expect(r.ok).toBe(true);
      expect(r.calculatedAnswer ?? r.valor).toBe(esperado);
      expect(r.fonte).toMatch(/^geometria_/);
    });

    test('detecta gabarito errado na questão de Geometria já existente no banco', () => {
      // No banco, resposta = 'B' (220), mas 2*(40+90) = 260, que está na alternativa C.
      const r = Validacao.validar({
        title: enunciadoPerimetroBanco,
        habilidade: 'Geometria',
        dificuldade: 'dificil',
        options: { 1: '130 metros', 2: '220 metros', 3: '260 metros', 4: '3600 metros' },
        correct: 'B'
      });
      expect(r.valid).toBe(false);
      expect(r.calculatedAnswer).toBe('260');
      expect(r.correctOption).toBe('C');
      expect(r.errors.join(' ')).toMatch(/correct/);
    });

    test('aprova a mesma questão quando o gabarito aponta para a alternativa certa', () => {
      const r = Validacao.validar({
        title: enunciadoPerimetroBanco,
        habilidade: 'Geometria',
        dificuldade: 'dificil',
        options: { 1: '130 metros', 2: '220 metros', 3: '260 metros', 4: '3600 metros' },
        correct: '3' // 260 metros
      });
      expect(r.valid).toBe(true);
      expect(r.calculatedAnswer).toBe('260');
    });

    test('figuras sem fórmula fechada continuam não validáveis', () => {
      const semPi = Validacao.determinarResposta('Qual a área de um círculo de raio 5 cm?', 'Geometria');
      expect(semPi.ok).toBe(false);

      const vaga = Validacao.determinarResposta('Quantas arestas tem essa figura?', 'Geometria');
      expect(vaga.ok).toBe(false);
    });
  });

  describe('Resgate por dominância (backend não sabe conferir)', () => {
    // Enunciado que o validador não resolve: sem "total", sem expressão explícita.
    const semFormula = 'Numa corrida, o primeiro colocado deu 12 voltas e o segundo deu 9. '
      + 'Quantas voltas de vantagem o primeiro teve?';

  test('raizInteiraExata só devolve raiz quadrada perfeita', () => {
    expect(Validacao.raizInteiraExata({ n: 144n, d: 1n })).toEqual({ n: 12n, d: 1n });
    expect(Validacao.raizInteiraExata({ n: 225n, d: 1n })).toEqual({ n: 15n, d: 1n });
    expect(Validacao.raizInteiraExata({ n: 193n, d: 1n })).toBeNull(); // não é quadrado perfeito
    expect(Validacao.raizInteiraExata({ n: -4n, d: 1n })).toBeNull();
    expect(Validacao.raizInteiraExata({ n: 4n, d: 2n })).toBeNull(); // fração não inteira
  });

  test('hipotenusa tem precedência sobre a área (o 12*5=60 do log)', () => {
    const r = Validacao.validar({
      title: 'Uma rampa de acesso retangular tem base de 12 metros e altura de 5 metros. '
        + 'Qual deve ser o comprimento total da superfície inclinada da rampa?',
      habilidade: 'Teorema de Pitágoras',
      dificuldade: 'medio',
      options: { 1: '17 metros', 2: '13 metros', 3: '169 metros', 4: '7 metros' },
      correct: '2'
    });
    expect(r.calculatedAnswer).toBe('13');
    expect(r.correctOption).toBe('B');
    expect(r.valid).toBe(true);
    expect(r.detalhes.fonte).toBe('geometria_hipotenusa');
  });

  test('hipotenusa funciona mesmo sem a palavra "hipotenusa"', () => {
    const r = Validacao.validar({
      title: 'Um cabo está preso a 12 metros de altura do solo e sua base fica a 9 metros '
        + 'da torre. Qual é o comprimento exato do cabo?',
      habilidade: 'Teorema de Pitágoras',
      dificuldade: 'medio',
      options: { 1: '15 metros', 2: '21 metros', 3: '10,5 metros', 4: '144 metros' },
      correct: '1'
    });
    expect(r.calculatedAnswer).toBe('15');
    expect(r.valid).toBe(true);
  });

  test('aceita por dominância quando a alternativa se separa das demais', () => {
    const r = Validacao.validar({
      title: 'Um servidor respondeu a 7 requisicoes por segundo durante 9 minutos. '
        + 'Quantas requisicoes ele atendeu ao todo?',
      habilidade: 'Funções do 1º Grau',
      dificuldade: 'dificil',
      options: { 1: '4', 2: '10', 3: '21', 4: '-4' },
      correct: '4'
    });
    expect(r.detalhes.aceitoPorDominancia).toBeTruthy();
    expect(r.valid).toBe(true);
    // Continua marcado como NÃO conferido: a distinção é a informação honesta.
    expect(r.validavel).toBe(false);
    expect(r.correctOption).toBe('D');
  });

  test('NÃO aceita por dominância quando não há separação clara', () => {
    const r = Validacao.validar({
      title: semFormula,
      habilidade: 'Funções do 1º Grau',
      dificuldade: 'dificil',
      options: { 1: '3', 2: '7', 3: '12', 4: '21' },
      correct: '1'
    });
    expect(r.detalhes.aceitoPorDominancia).toBeFalsy();
    expect(r.valid).toBe(false);
    expect(r.validavel).toBe(false);
  });

  test('NÃO aceita quando o `correct` aponta para nada', () => {
    const r = Validacao.validar({
      title: semFormula,
      habilidade: 'Funções do 1º Grau',
      dificuldade: 'dificil',
      options: { 1: '3', 2: '7', 3: '12', 4: '-4' },
      correct: 'Z'
    });
    expect(r.detalhes.aceitoPorDominancia).toBeFalsy();
    expect(r.valid).toBe(false);
  });

  test('alternativas repetidas bloqueiam o resgate', () => {
    const r = Validacao.validar({
      title: semFormula,
      habilidade: 'Funções do 1º Grau',
      dificuldade: 'dificil',
      options: { 1: '7', 2: '7', 3: '-4', 4: '12' },
      correct: '3'
    });
    expect(r.detalhes.aceitoPorDominancia).toBeFalsy();
    expect(r.valid).toBe(false);
  });

  test('enunciado sem números não sustenta dominância', () => {
    const r = Validacao.validar({
      title: 'Qual figura possui mais lados entre estas opções?',
      habilidade: 'Geometria',
      dificuldade: 'medio',
      options: { 1: '3', 2: '5', 3: '6', 4: '-1' },
      correct: '4'
    });
    expect(r.detalhes.aceitoPorDominancia).toBeFalsy();
    expect(r.valid).toBe(false);
  });

  test('quando o backend CONSEGUE conferir, a dominância não é usada', () => {
    // Soma verificável: o cálculo tem prioridade e um gabarito errado reprova.
    const r = Validacao.validar({
      title: 'Some 10 + 20 + 30',
      habilidade: 'Soma',
      dificuldade: 'facil',
      options: { 1: '50', 2: '60', 3: '70', 4: '80' },
      correct: '1'
    });
    expect(r.valid).toBe(false);        // a soma dá 60; `correct` aponta para 50
    expect(r.validavel).toBe(true);    // e aqui HÁ prova do erro
  });
});

describe('Determinismo e segurança', () => {
    test('a mesma questão sempre produz o mesmo resultado', () => {
      const q = Q('Quanto é 10 + 20?', { 1: '20', 2: '30', 3: '40', 4: '50' }, '2');
      expect(Validacao.validar(q)).toEqual(Validacao.validar(q));
    });

    test('não executa código vindo da IA (sem eval)', () => {
      const malicioso = Q('process.exit(1) + 1', { 1: '1', 2: '2', 3: '3', 4: '4' }, '1');
      expect(() => Validacao.validar(malicioso)).not.toThrow();
      expect(Validacao.validar(malicioso).valid).toBe(false);
    });
  });
});
