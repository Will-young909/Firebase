jest.mock('../../../config/pool', () => ({
  getConnection: jest.fn(),
  query: jest.fn()
}));

const pool = require('../../../config/pool');
const RefundService = require('../RefundService');

describe('RefundService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('only searches active lessons whose date and time have passed', async () => {
    pool.query.mockResolvedValue([[]]);
    const refundClient = { list: jest.fn(), total: jest.fn() };

    await expect(RefundService.processarAulasNaoRealizadas({
      userType: 'aluno',
      userId: 'aluno-1',
      refundClient,
      paymentClient: { get: jest.fn() }
    })).resolves.toEqual([]);

    expect(pool.query.mock.calls[0][0]).toContain("status = 'ativo'");
    expect(pool.query.mock.calls[0][0]).toContain('TIMESTAMP(ag.data, h.hora_fim) < ?');
    expect(pool.query.mock.calls[0][1][0]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(pool.query.mock.calls[0][0]).toContain(
      'NOT (ag.aluno_entrou_em IS NOT NULL AND ag.professor_entrou_em IS NOT NULL)'
    );
    expect(refundClient.total).not.toHaveBeenCalled();
  });

  test('fully refunds every approved charge before cancelling the lesson', async () => {
    const appointment = {
      id: 8,
      sala_id: 'room-8',
      aluno_id: 'student-1',
      professor_id: 'teacher-1'
    };
    const payments = [
      { id: 14, payment_id: 'mp-14', valor: '100.00' },
      { id: 15, payment_id: 'mp-15', valor: '100.00' }
    ];
    const firstConnection = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      query: jest.fn(async sql => {
        if (sql.startsWith('SELECT ag.*')) return [[appointment]];
        if (sql.startsWith('SELECT MIN(id) as id, payment_id, MAX(valor) as valor')) return [payments];
        if (sql.startsWith('SELECT id FROM reembolsos')) return [[]];
        if (sql.startsWith('INSERT INTO reembolsos')) return [{ insertId: 20 }];
        if (sql.startsWith('SELECT id FROM reembolso_pagamentos')) return [[]];
        if (sql.startsWith('INSERT INTO reembolso_pagamentos')) return [{}];
        throw new Error(`Unexpected reservation query: ${sql}`);
      })
    };
    const finalConnection = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      query: jest.fn().mockResolvedValue([{}])
    };
    pool.getConnection
      .mockResolvedValueOnce(firstConnection)
      .mockResolvedValueOnce(finalConnection);
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.startsWith('SELECT * FROM reembolso_pagamentos')) {
        const alreadyCreated = params[0] === 'mp-14';
        return [[{
          id: alreadyCreated ? 21 : 22,
          status: alreadyCreated ? 'processando' : 'pendente',
          mercadopago_refund_id: alreadyCreated ? '98' : null
        }]];
      }
      if (sql.startsWith('UPDATE reembolso_pagamentos')) return [{}];
      if (sql.startsWith('UPDATE repasses')) return [{}];
      throw new Error(`Unexpected query: ${sql}`);
    });

    const refundClient = {
      list: jest.fn().mockResolvedValue([]),
      total: jest.fn().mockImplementation(({ payment_id }) =>
        Promise.resolve({ id: 99, payment_id, status: 'approved', amount: 100 })
      )
    };
    const paymentClient = {
      get: jest.fn().mockImplementation(({ id }) =>
        Promise.resolve({
          refunds: id === 'mp-14'
            ? [{ id: 98, payment_id: id, status: 'approved', amount: 100 }]
            : []
        })
      )
    };

    const result = await RefundService.processarAgendamento(8, refundClient, paymentClient);

    expect(paymentClient.get).toHaveBeenNthCalledWith(1, { id: 'mp-14' });
    expect(paymentClient.get).toHaveBeenNthCalledWith(2, { id: 'mp-15' });
    expect(refundClient.total).toHaveBeenCalledWith({
      payment_id: 'mp-15',
      requestOptions: { idempotencyKey: 'refund-8-mp-15-10000' }
    });
    expect(refundClient.list).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      agendamentoId: 8,
      cancelada: true,
      valorReembolso: 200,
      status: 'concluido'
    });
    expect(finalConnection.query.mock.calls.some(([sql]) => sql.includes("status = 'cancelado'"))).toBe(true);
    expect(firstConnection.release).toHaveBeenCalledTimes(1);
    expect(finalConnection.release).toHaveBeenCalledTimes(1);
  });
});
