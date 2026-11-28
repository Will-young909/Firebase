'use strict';

/**
 * Testa o ciclo completo de geração + validação + regeneração do
 * MotorAdaptativoService, sem tocar no banco e sem chamar a IA real.
 */

jest.mock('../../../config/pool', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../../utils/internalFetch', () => ({ postJson: jest.fn() }));

const pool = require('../../../config/pool');
const { postJson } = require('../../utils/internalFetch');
const MotorAdaptativoService = require('../MotorAdaptativoService');
const C = require('../../constants/trilha');

const HABILIDADE = { habilidade_id: 1, descricao: 'Soma' };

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

/** Configura o pool para simular a persistência da questão aprovada. */
function mockPoolComSucesso() {
  pool.query.mockImplementation(async (sql) => {
    if (String(sql).includes('INSERT INTO questoes')) return [{ insertId: 999 }];
    if (String(sql).includes('SELECT q.*')) return [[{ id: 999, resposta: 'B', enunciado: 'Quanto e 10 + 20?' }]];
    return [{ insertId: 1 }];
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('Regeneração de questões geradas por IA', () => {
  test('tentativa 1 inválida, tentativa 2 válida → questão aprovada', async () => {
    postJson
      .mockResolvedValueOnce({ ok: true, json: async () => ({ description: 'x', questions: [INVALIDA] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ description: 'x', questions: [VALIDA] }) });
    mockPoolComSucesso();

    const resultado = await MotorAdaptativoService.gerarQuestaoComplementarComIA({
      habilidade: HABILIDADE, dificuldade: 'dificil'
    });

    expect(postJson).toHaveBeenCalledTimes(2);
    expect(resultado).not.toBeNull();
    expect(resultado.resposta).toBe('B');

    // A questão inválida NUNCA foi salva: só houve 1 INSERT em `questoes`.
    const inserts = pool.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO questoes'));
    expect(inserts).toHaveLength(1);

    // Persistida com o gabarito CALCULADO e já aprovada.
    expect(inserts[0][1]).toContain('B');
    expect(inserts[0][1]).toContain(C.VALIDACION_QUESTAO.APROVADO);
    expect(inserts[0][1]).toContain(C.ORIGEN_QUESTAO.IA_APROVADO);
  });

  test('3 tentativas inválidas → falha controlada e NADA é salvo', async () => {
    postJson.mockResolvedValue({ ok: true, json: async () => ({ description: 'x', questions: [INVALIDA] }) });
    mockPoolComSucesso();

    const resultado = await MotorAdaptativoService.gerarQuestaoComplementarComIA({
      habilidade: HABILIDADE, dificuldade: 'dificil'
    });

    expect(resultado).toBeNull();
    expect(postJson).toHaveBeenCalledTimes(C.IA_VALIDACAO.MAX_TENTATIVAS);
    expect(pool.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO'))).toHaveLength(0);
  });

  test('o limite de tentativas impede laço infinito', async () => {
    postJson.mockResolvedValue({ ok: true, json: async () => ({ questions: [INVALIDA] }) });
    mockPoolComSucesso();

    await MotorAdaptativoService.gerarQuestaoComplementarComIA({ habilidade: HABILIDADE, dificuldade: 'facil' });

    expect(postJson).toHaveBeenCalledTimes(C.IA_VALIDACAO.MAX_TENTATIVAS);
    expect(C.IA_VALIDACAO.MAX_TENTATIVAS).toBeLessThanOrEqual(5);
  });

  test('registra o motivo da falha com o cálculo e as alternativas', async () => {
    postJson.mockResolvedValue({ ok: true, json: async () => ({ questions: [INVALIDA] }) });
    mockPoolComSucesso();

    await MotorAdaptativoService.gerarQuestaoComplementarComIA({ habilidade: HABILIDADE, dificuldade: 'dificil' });

    const mensagens = console.error.mock.calls.map(args => args.join(' ')).join('\n');
    expect(mensagens).toMatch(/VALIDATION_FAILED/);
    expect(mensagens).toMatch(/142990/);
    expect(mensagens).toMatch(/não está entre as alternativas/);
  });

  test('falha de comunicação com a IA também respeita o limite e não salva', async () => {
    postJson.mockRejectedValue(new Error('ECONNREFUSED'));
    mockPoolComSucesso();

    const resultado = await MotorAdaptativoService.gerarQuestaoComplementarComIA({
      habilidade: HABILIDADE, dificuldade: 'facil'
    });

    expect(resultado).toBeNull();
    expect(postJson).toHaveBeenCalledTimes(C.IA_VALIDACAO.MAX_TENTATIVAS);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('gabarito salvo vem do cálculo do backend, não do campo correct da IA', async () => {
    const correctErrado = { ...VALIDA, correct: '3' }; // IA aponta para 40, mas a correta é 30 (B)
    postJson.mockResolvedValue({ ok: true, json: async () => ({ questions: [correctErrado] }) });
    mockPoolComSucesso();

    const resultado = await MotorAdaptativoService.gerarQuestaoComplementarComIA({
      habilidade: HABILIDADE, dificuldade: 'facil'
    });

    // Questão rejeitada por incoerência do `correct` e regenerada até esgotar.
    expect(resultado).toBeNull();
    expect(C.IA_VALIDACAO.MAX_TENTATIVAS).toBe(3);
  });

  test('sem conferencia, aceita por DOMINANCIA e salva com o gabarito da IA', async () => {
    // O backend nao resolve esta conta (minutos x segundos por segundo), mas a
    // alternativa apontada e a unica negativa: as outras tres foram decoradas
    // do enunciado. E o resgate por dominancia.
    const porDominancia = {
      title: 'Um servidor atendeu 7 requisicoes por segundo durante 9 minutos. '
        + 'Quantas requisicoes ele atendeu ao todo?',
      habilidade: 'Funcoes do 1 Grau',
      dificuldade: 'dificil',
      options: { 1: '4', 2: '10', 3: '21', 4: '-4' },
      correct: '4'
    };
    postJson.mockResolvedValue({ ok: true, json: async () => ({ description: 'x', questions: [porDominancia] }) });
    mockPoolComSucesso();

    const resultado = await MotorAdaptativoService.gerarQuestaoComplementarComIA({
      habilidade: { habilidade_id: 1, descricao: 'Funcoes do 1 Grau' },
      dificuldade: 'dificil'
    });

    // Aceita, e o gabarito gravado e o da alternativa dominante - nunca nulo.
    expect(resultado).not.toBeNull();
    const inserts = pool.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO questoes'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1]).toContain('D');
  });

  test('sem conferencia e SEM dominancia, continua rejeitando', async () => {
    // Todas as alternativas sao inteiros positivos: nada separa uma das outras.
    const semDominancia = {
      title: 'Um servidor atendeu 7 requisicoes por segundo durante 9 minutos. '
        + 'Quantas requisicoes ele atendeu ao todo?',
      habilidade: 'Funcoes do 1 Grau',
      dificuldade: 'dificil',
      options: { 1: '3', 2: '7', 3: '12', 4: '21' },
      correct: '1'
    };
    postJson.mockResolvedValue({ ok: true, json: async () => ({ description: 'x', questions: [semDominancia] }) });
    mockPoolComSucesso();

    const resultado = await MotorAdaptativoService.gerarQuestaoComplementarComIA({
      habilidade: { habilidade_id: 1, descricao: 'Funcoes do 1 Grau' },
      dificuldade: 'dificil'
    });

    expect(resultado).toBeNull();
    expect(pool.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO questoes'))).toHaveLength(0);
  });
});
