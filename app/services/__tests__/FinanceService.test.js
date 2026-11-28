jest.mock('../../../config/pool', () => ({ query: jest.fn() }));

const pool = require('../../../config/pool');
const FinanceService = require('../FinanceService');

describe('FinanceService.getProfessorEarnings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('includes released earnings without requiring an admin-marked paid payout', async () => {
    const rows = [{
      valor: '100.00',
      taxa_plataforma: '20.00',
      valor_liquido: '80.00',
      aluno_nome: 'Aluno',
      liberado_em: '2026-11-17T03:00:00.000Z'
    }];
    pool.query.mockResolvedValueOnce([rows]);

    await expect(FinanceService.getProfessorEarnings('teacher-1', '2026-11-01 00:00:00'))
      .resolves.toEqual(rows);

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain("r.status IN ('pendente', 'pago')");
    expect(sql).toContain("ag.status = 'concluido'");
    expect(sql).toContain("p.status = 'pago'");
    expect(sql).toContain('p.liberado_em IS NOT NULL');
    expect(params).toEqual(['teacher-1', '2026-11-01 00:00:00']);
  });
});
