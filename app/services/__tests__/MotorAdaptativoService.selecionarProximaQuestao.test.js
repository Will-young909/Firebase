'use strict';

/**
 * Regressão do ReferenceError em `selecionarProximaQuestao`.
 *
 * Essa função é o caminho que monta o pacote `{ formatosRecentes }` para
 * escolher a questão do banco. Um identificador escrito de duas maneiras
 * diferentes (uma letra trocada entre a declaração e o uso) não dá erro de
 * sintaxe nem quebra os outros testes — só estoura em runtime, quando a
 * trilha chega nesse ponto. Aqui o caminho inteiro é exercitado.
 */

jest.mock('../../../config/pool', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../../utils/internalFetch', () => ({ postJson: jest.fn() }));

const pool = require('../../../config/pool');
const MotorAdaptativoService = require('../MotorAdaptativoService');

const ALUNO = 7;

const LINHA_SKILL = {
  habilidade_id: 1,
  descricao: 'Soma',
  ano_escolar: 3,
  percentual_dominio: 0,
  status_dominio: 'nao_iniciado',
  ultima_vez_praticado: null
};

const LINHA_HISTORICO = {
  acertou: 1,
  tempo_resposta_seg: 10,
  data_resposta: '2026-01-01 10:00:00',
  habilidade_id: 1,
  dificuldade: 'facil',
  tempo_esperado_seg: 30,
  formato: 'multipla_escolha',
  status_validacao: 'aprovado'
};

/**
 * Pool mínimo para atravessar `selecionarProximaQuestao` até devolver a questão.
 * `comHistorico` liga o histórico real, que é o que alimenta `formatosRecentes`.
 */
function mockPool({ anoEscolar = 3, comHistorico = false, semCurriculo = false } = {}) {
  pool.query.mockImplementation(async (sql) => {
    const s = String(sql);
    // A consulta de questão tem `NOT EXISTS (SELECT 1 FROM historico_questoes ...)`
    // no meio do texto, então precisa ser testada ANTES do histórico.
    if (s.includes('SELECT q.*')) {
      return [[{
        id: 55,
        enunciado: 'Quanto e 10 + 20?',
        formato: comHistorico ? 'dissertativa' : 'multipla_escolha',
        dificuldade: 'facil'
      }]];
    }
    if (s.includes('FROM curriculo_aluno')) return [[semCurriculo ? [] : { id: 1, aluno_id: ALUNO, ano_escolar: anoEscolar }]];
    if (s.includes('FROM habilidades_curriculo')) return [[{ id: 1, ordem: 0 }]];
    if (s.includes('FROM habilidades h')) return [[{ ...LINHA_SKILL }]];
    // PRIMEIRO a consulta com alias `hp` (pré-requisitos), depois a de arestas,
    // que é `FROM habilidade_prerequisitos WHERE ...`. A ordem importa.
    if (s.includes('FROM habilidade_prerequisitos hp')) return [[]];
    if (s.includes('FROM habilidade_prerequisitos')) return [[]];
    if (s.includes('FROM historico_questoes')) return [[comHistorico ? { ...LINHA_HISTORICO } : []]];
    return [[]];
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('selecionarProximaQuestao', () => {
  test('monta o pacote de formatos sem ReferenceError e devolve a questão', async () => {
    mockPool({ anoEscolar: 3 });

    const next = await MotorAdaptativoService.selecionarProximaQuestao(ALUNO);

    expect(next).not.toBeNull();
    expect(next.questao.id).toBe(55);
    expect(['facil', 'medio', 'dificil']).toContain(next.decisao.difficulty);
  });

  test('o pacote de formatos é um array, senão o `.includes` seguinte estoura', async () => {
    mockPool({ anoEscolar: 10 });
    const spy = jest.spyOn(MotorAdaptativoService, 'selecionarQuestaoInedita');

    await MotorAdaptativoService.selecionarProximaQuestao(ALUNO);

    expect(spy).toHaveBeenCalled();
    const opcoes = spy.mock.calls[0][3];
    expect(opcoes).toHaveProperty('formatosRecentes');
    expect(Array.isArray(opcoes.formatosRecentes)).toBe(true);
  });

  test('com histórico, os formatos recentes chegam preenchidos e evitam repetição', async () => {
    mockPool({ anoEscolar: 3, comHistorico: true });
    const spy = jest.spyOn(MotorAdaptativoService, 'selecionarQuestaoInedita');

    const next = await MotorAdaptativoService.selecionarProximaQuestao(ALUNO);

    expect(next.questao.id).toBe(55);
    expect(spy.mock.calls[0][3].formatosRecentes).toEqual(['multipla_escolha']);
  });

  test('sem currículo cai na distribuição equilibrada sem quebrar', async () => {
    mockPool({ semCurriculo: true });

    const next = await MotorAdaptativoService.selecionarProximaQuestao(ALUNO);

    expect(next.questao.id).toBe(55);
  });

  test('aluno sem habilidades devolve null em vez de estourar', async () => {
    pool.query.mockImplementation(async (sql) => {
      if (String(sql).includes('FROM habilidades h')) return [[]];
      return [[]];
    });

    await expect(MotorAdaptativoService.selecionarProximaQuestao(ALUNO)).resolves.toBeNull();
  });
});
