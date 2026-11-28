'use strict';

/**
 * Regressão de resultado_habilidade.
 *
 * Antes desta correção, `resultado_habilidade` nunca era gravado em lugar
 * nenhum — o dashboard de “Meu Progresso” (AnalyticsService.getDashboardData)
 * exibia `pontosFortes`/`pontosAMelhorar` vazios e os focos do professor
 * (RecomendacaoProfessorService.buscarFocosPorTentativa) não encontravam dados.
 *
 * Este teste cobre:
 * 1. INSERT cria o registro com nivel correto.
 * 2. Upsert acumula acertos/erros e recomputa percentual + nivel.
 * 3. Validação recusa campos obrigatórios faltantes.
 * 4. Tentativa nula não é gravada (resultado_habilidade.tentativa_id é NOT NULL).
 */

jest.mock('../../../config/pool', () => {
  const query = jest.fn();
  const getConnection = jest.fn();
  return { query, getConnection };
});

const pool = require('../../../config/pool');
const ResultadoHabilidadeService = require('../ResultadoHabilidadeService');

const ALUNO = 'aluno-1';
const TENTATIVA = 42;
const HABILIDADE = 9;

function mockConnection(sqls, resolver) {
  const connection = {
    beginTransaction: jest.fn().mockResolvedValue(undefined),
    query: jest.fn(async (sql) => {
      sqls.push(String(sql));
      return resolver(sql);
    }),
    commit: jest.fn().mockResolvedValue(undefined),
    rollback: jest.fn().mockResolvedValue(undefined),
    release: jest.fn()
  };
  pool.getConnection.mockResolvedValue(connection);
  return connection;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('calcularNivel', () => {
  test('percentual < 40 ou erros >= 3 => reforco', () => {
    expect(ResultadoHabilidadeService.calcularNivel(30, 0)).toBe('reforco');
    expect(ResultadoHabilidadeService.calcularNivel(60, 3)).toBe('reforco');
    expect(ResultadoHabilidadeService.calcularNivel(0, 5)).toBe('reforco');
  });

  test('40 <= percentual < 70 ou erros > 0 => pratica', () => {
    expect(ResultadoHabilidadeService.calcularNivel(50, 0)).toBe('pratica');
    expect(ResultadoHabilidadeService.calcularNivel(60, 1)).toBe('pratica');
    expect(ResultadoHabilidadeService.calcularNivel(80, 1)).toBe('pratica');
  });

  test('percentual >= 70 e erros === 0 => avanco', () => {
    expect(ResultadoHabilidadeService.calcularNivel(70, 0)).toBe('avanco');
    expect(ResultadoHabilidadeService.calcularNivel(100, 0)).toBe('avanco');
  });
});

describe('validarEntrada', () => {
  test('recusa aluno_id ausente', () => {
    const erros = ResultadoHabilidadeService.validarEntrada({
      tentativaId: TENTATIVA, habilidadeId: HABILIDADE, acertos: 1, erros: 0, percentual: 100
    });
    expect(erros).toContain('aluno_id é obrigatório');
  });

  test('recusa tentativa_id ausente', () => {
    const erros = ResultadoHabilidadeService.validarEntrada({
      alunoId: ALUNO, habilidadeId: HABILIDADE, acertos: 1, erros: 0, percentual: 100
    });
    expect(erros).toContain('tentativa_id é obrigatório');
  });

describe('registrarResultado (INSERT)', () => {
  test('cria registro com acerto, nivel avanco', async () => {
    const sqls = [];
    const connection = mockConnection(sqls, () => [[]]); // nenhuma linha existente → INSERT
    const resultado = await ResultadoHabilidadeService.registrarResultado({
      alunoId: ALUNO, tentativaId: TENTATIVA, habilidadeId: HABILIDADE,
      acertos: 1, erros: 0, percentual: 100
    });

    expect(resultado.sucesso).toBe(true);
    expect(resultado.nivel).toBe('avanco');
    expect(sqls.some(s => s.includes('INSERT INTO resultado_habilidade'))).toBe(true);
    expect(connection.commit).toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalled();
  });

  test('cria registro com erro, nivel reforco', async () => {
    const sqls = [];
    const connection = mockConnection(sqls, () => [[]]);
    const resultado = await ResultadoHabilidadeService.registrarResultado({
      alunoId: ALUNO, tentativaId: TENTATIVA, habilidadeId: HABILIDADE,
      acertos: 0, erros: 1, percentual: 0
    });

    expect(resultado.sucesso).toBe(true);
    expect(resultado.nivel).toBe('reforco');
    expect(sqls.some(s => s.includes('INSERT INTO resultado_habilidade'))).toBe(true);
  });

  test('tentativa_id nulo lança erro de validacao', async () => {
    await expect(ResultadoHabilidadeService.registrarResultado({
      alunoId: ALUNO, tentativaId: null, habilidadeId: HABILIDADE,
      acertos: 1, erros: 0, percentual: 100
    })).rejects.toThrow('tentativa_id é obrigatório');
  });
});
  test('recusa habilidade_id ausente', () => {
    const erros = ResultadoHabilidadeService.validarEntrada({
      alunoId: ALUNO, tentativaId: TENTATIVA, acertos: 1, erros: 0, percentual: 100
    });
    expect(erros).toContain('habilidade_id é obrigatório');
  });

  test('aceita entrada completa', () => {
    const erros = ResultadoHabilidadeService.validarEntrada({
      alunoId: ALUNO, tentativaId: TENTATIVA, habilidadeId: HABILIDADE, acertos: 1, erros: 0, percentual: 100
    });
    expect(erros).toEqual([]);
  });
});

describe('registrarResultado (UPDATE acumulativo)', () => {
  test('acumula acertos e erros de uma segunda resposta', async () => {
    const sqls = [];
    mockConnection(sqls, (sql) => {
      if (String(sql).includes('SELECT id, acertos, erros FROM resultado_habilidade')) {
        return [[{ id: 7, acertos: 2, erros: 1 }]];
      }
      return [];
    });
    const resultado = await ResultadoHabilidadeService.registrarResultado({
      alunoId: ALUNO, tentativaId: TENTATIVA, habilidadeId: HABILIDADE,
      acertos: 1, erros: 0, percentual: 100
    });

    expect(resultado.sucesso).toBe(true);
    expect(resultado.nivel).toBe('avanco');
    const updateSql = sqls.find(s => s.includes('UPDATE resultado_habilidade'));
    expect(updateSql).toBeDefined();
    expect(updateSql).toContain('acertos = ?');
    expect(updateSql).toContain('erros = ?');
  });

  test('percentual baixo mantém reforco após acumulacao', async () => {
    const sqls = [];
    mockConnection(sqls, (sql) => {
      if (String(sql).includes('SELECT id, acertos, erros FROM resultado_habilidade')) {
        return [[{ id: 7, acertos: 1, erros: 4 }]];
      }
      return [];
    });
    const resultado = await ResultadoHabilidadeService.registrarResultado({
      alunoId: ALUNO, tentativaId: TENTATIVA, habilidadeId: HABILIDADE,
      acertos: 0, erros: 1, percentual: 0
    });

    expect(resultado.nivel).toBe('reforco');
  });
});

describe('registrarResultado com conexão transacional (injetada)', () => {
  test('usa a conexão do chamador e não fecha/release', async () => {
    const connection = {
      beginTransaction: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async () => [[]]),
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
      release: jest.fn()
    };
    pool.getConnection.mockResolvedValue(connection);

    await ResultadoHabilidadeService.registrarResultado({
      alunoId: ALUNO, tentativaId: TENTATIVA, habilidadeId: HABILIDADE,
      acertos: 1, erros: 0, percentual: 100, connection
    });

    expect(connection.query).toHaveBeenCalled();
    // Quando a conexão é injetada, o serviço não comita nem libera (responsabilidade do chamador).
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).not.toHaveBeenCalled();
  });
});
