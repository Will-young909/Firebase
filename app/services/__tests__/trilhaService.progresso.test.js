'use strict';

/**
 * Regressão do painel de progresso.
 *
 * `obterProgresso` listava `habilidades` inteira, sem WHERE. A tabela é global,
 * então o painel mostrava as habilidades de menor `id` do banco: "Soma" e
 * "Frações" apareciam para um aluno de 1º ano do médio enquanto "Teorema de
 * Pitágoras", recém-praticada, nunca entrava no corte. O filtro por aluno estava
 * no `ON` do LEFT JOIN, que acerta o percentual mas não filtra linhas.
 *
 * Agora a fonte de verdade é o currículo do aluno — o mesmo critério que
 * `selecionarProximaQuestao` já usa.
 */

jest.mock('../../../config/pool', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../../models/CurriculoAlunoModel', () => ({
  findByAluno: jest.fn(),
  listHabilidades: jest.fn()
}));
jest.mock('../RevisaoService', () => ({
  getQuestoesParaRevisar: jest.fn(),
  contarPresentadasHoy: jest.fn()
}));

const pool = require('../../../config/pool');
const CurriculoAlunoModel = require('../../models/CurriculoAlunoModel');
const RevisaoService = require('../RevisaoService');
const TrilhaService = require('../trilhaService');

const ALUNO = 'aluno-1';

// Espelha o currículo real do banco: 1º ano do médio, sem "Soma"/"Frações".
const CURRICULO = { id: 1, aluno_id: ALUNO, ano_escolar: 10 };

const semPratica = (id, nome) => ({
  habilidade_id: id, habilidade_nome: nome,
  percentual_dominio: 0, status_dominio: 'nao_iniciado', n_tentativas: 0
});

const LINHAS = [
  { habilidade_id: 7, habilidade_nome: 'Teorema de Pitágoras', percentual_dominio: 100, status_dominio: 'dominada', n_tentativas: 3 },
  semPratica(9, 'Sistemas Lineares'),
  semPratica(12, 'Teoria dos Conjuntos'),
  semPratica(13, 'Inequações'),
  semPratica(4, 'Equações do 2º Grau'),
  semPratica(5, 'Funções do 1º Grau'),
  semPratica(6, 'Expressões Numéricas'),
  semPratica(8, 'Geometria Plana'),
  semPratica(10, 'Progressão Aritmética')
];

/**
 * Pool falso: devolve a trilha ativa, a contagem de revisões e as habilidades do
 * currículo. Registra os SQL para o teste poder inspecionar o WHERE.
 */
function mockPool({ curriculo = CURRICULO, linhas = LINHAS } = {}) {
  const sqls = [];
  CurriculoAlunoModel.findByAluno.mockResolvedValue(curriculo);
  RevisaoService.getQuestoesParaRevisar.mockResolvedValue([]);
  pool.query.mockImplementation(async (sql) => {
    const texto = String(sql);
    sqls.push(texto);
    if (texto.includes('FROM trilhas')) return [[{ id: 1, aluno_id: ALUNO, status: 'ativa' }]];
    if (texto.includes('habilidade_atual_id FROM trilhas')) return [[{ habilidade_atual_id: 7 }]];
    if (texto.includes('FROM usuario_habilidades')) return [[{ status_dominio: 'dominada' }]];
    if (texto.includes('FROM revisao_agendada')) return [[{ pendentes: 2 }]];
    if (texto.includes('COUNT(*) AS total FROM trilha_itens')) return [[{ total: 0 }]];
    if (texto.includes('habilidades_curriculo')) return [linhas];
    return [[]];
  });
  return { sqls };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('obterProgresso filtra pelo currículo do aluno', () => {
  test('a query de habilidades filtra pelo curriculo_id (não lista o banco inteiro)', async () => {
    const { sqls } = mockPool();

    await TrilhaService.obterProgresso(ALUNO);

    const query = sqls.find(s => s.includes('habilidades_curriculo'));
    expect(query).toBeDefined();
    expect(query).toContain('WHERE hc.curriculo_id = ?');
    expect(query).not.toContain('FROM habilidades h LEFT JOIN');
  });

  test('habilidades de fora do currículo (Soma, Frações) não aparecem', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    const nomes = progresso.habilidades.map(h => h.habilidade_nome);
    expect(nomes).not.toContain('Soma');
    expect(nomes).not.toContain('Frações');
    expect(nomes).toContain('Teorema de Pitágoras');
  });

  test('a habilidade recém-praticada entra na amostra', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    // É a única com n_tentativas > 0, portanto a primeira da ordenação.
    expect(progresso.habilidades[0].habilidade_nome).toBe('Teorema de Pitágoras');
    expect(progresso.habilidades[0].percentual_dominio).toBe(100);
  });

  test('progressoGeral mede sobre o currículo, não sobre o banco', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    // 1 dominada de 9 do currículo = 11,1%. Antes dividia pelas habilidades do
    // banco inteiro, o que inflava o número.
    expect(progresso.totalSkills).toBe(9);
    expect(progresso.mastered).toBe(1);
    expect(progresso.progressoGeral).toBe(11.1);
  });

  test('limita a exibição a 5 e informa quantas ficaram de fora', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.habilidades).toHaveLength(5);
    expect(progresso.habilidadesOmitidas).toBe(4);
  });

  test('expõe n_tentativas para a view distinguir "não praticada" de "0%"', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.habilidades[0].n_tentativas).toBe(3);
    expect(progresso.habilidades[1].n_tentativas).toBe(0);
  });

  test('status_dominio sai normalizado', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.habilidades[0].status_dominio).toBe('dominada');
  });
});

describe('aluno sem currículo', () => {
  test('sinaliza semCurriculo e não consulta habilidades globais', async () => {
    const { sqls } = mockPool({ curriculo: null });

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.semCurriculo).toBe(true);
    expect(progresso.habilidades).toEqual([]);
    expect(progresso.totalSkills).toBe(0);
    expect(progresso.progressoGeral).toBe(0);
    // Sem currículo não há id para filtrar: a query de habilidades nem roda.
    expect(sqls.some(s => s.includes('habilidades_curriculo'))).toBe(false);
  });

  test('com currículo, semCurriculo é false', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.semCurriculo).toBe(false);
  });
});

describe('currículo vazio', () => {
  test('totalSkills 0 não é confundido com painel global', async () => {
    mockPool({ linhas: [] });

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.semCurriculo).toBe(false);
    expect(progresso.totalSkills).toBe(0);
    expect(progresso.habilidades).toEqual([]);
    expect(progresso.habilidadesOmitidas).toBe(0);
    expect(progresso.progressoGeral).toBe(0);
  });
});

describe('revisões pendentes', () => {
  test('continuam sendo contadas', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.revisoesPendentes).toBe(2);
  });
});

describe('progresso diário (cota de questões)', () => {
  test('expose questoesHoje, cotaDiaria e progressoDiario', async () => {
    mockPool();

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso).toHaveProperty('questoesHoje');
    expect(progresso).toHaveProperty('cotaDiaria');
    expect(progresso).toHaveProperty('progressoDiario');
    // Com 0 concluídas hoje e cota mínima de 3, progresso diário é 0%.
    expect(progresso.questoesHoje).toBe(0);
    expect(progresso.cotaDiaria).toBe(3);
    expect(progresso.progressoDiario).toBe(0);
  });

  test('progresso diário reflete questões concluídas hoje', async () => {
    // Sobrescreve a resposta de COUNT para simular 2 questões concluídas hoje.
    const sqls = [];
    CurriculoAlunoModel.findByAluno.mockResolvedValue(CURRICULO);
    RevisaoService.getQuestoesParaRevisar.mockResolvedValue([]);
    pool.query.mockImplementation(async (sql) => {
      const texto = String(sql);
      sqls.push(texto);
      if (texto.includes('FROM trilhas')) return [[{ id: 1, aluno_id: ALUNO, status: 'ativa' }]];
      if (texto.includes('habilidade_atual_id FROM trilhas')) return [[{ habilidade_atual_id: 7 }]];
      if (texto.includes('FROM usuario_habilidades')) return [[{ status_dominio: 'dominada' }]];
      if (texto.includes('FROM revisao_agendada')) return [[{ pendentes: 2 }]];
      if (texto.includes('COUNT(*) AS total FROM trilha_itens')) return [[{ total: 2 }]];
      if (texto.includes('habilidades_curriculo')) return [LINHAS];
      return [[]];
    });

    const progresso = await TrilhaService.obterProgresso(ALUNO);

    expect(progresso.questoesHoje).toBe(2);
    expect(progresso.cotaDiaria).toBe(3);
    // 2/3 * 100 = 66.7
    expect(progresso.progressoDiario).toBe(66.7);
  });
});

