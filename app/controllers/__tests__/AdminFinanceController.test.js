jest.mock('../../../config/pool', () => ({ query: jest.fn() }));

const pool = require('../../../config/pool');
const AdminFinanceController = require('../AdminFinanceController');

describe('AdminFinanceController.getTransactionHistory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('excludes checkout placeholders without a payment or linked lesson', async () => {
    pool.query
      .mockResolvedValueOnce([[{ pagamento_id: 2, status: 'pago' }]])
      .mockResolvedValueOnce([[{ total: 1 }]]);
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; }
    };

    await AdminFinanceController.getTransactionHistory(
      { query: { page: '1', limit: '15' } },
      res
    );

    expect(pool.query.mock.calls[0][0]).toContain(
      'WHERE p.payment_id IS NOT NULL OR p.sala IS NOT NULL'
    );
    expect(pool.query.mock.calls[1][0]).toContain(
      'WHERE p.payment_id IS NOT NULL OR p.sala IS NOT NULL'
    );
    expect(res.body.transactions).toEqual([{ pagamento_id: 2, status: 'pago' }]);
    expect(res.body.pagination.totalItems).toBe(1);
  });
});

describe('AdminFinanceController.markRepasseAsPaid', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('only records payment for a completed and released lesson with matching net amount', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      send(message) { this.body = message; return this; }
    };

    await AdminFinanceController.markRepasseAsPaid({ params: { id: '8' } }, res);

    expect(pool.query.mock.calls[0][0]).toContain("ag.status = 'concluido'");
    expect(pool.query.mock.calls[0][0]).toContain("p.status = 'pago'");
    expect(pool.query.mock.calls[0][0]).toContain('p.liberado_em IS NOT NULL');
    expect(pool.query.mock.calls[0][0]).toContain('r.valor = p.valor_liquido');
    expect(res.statusCode).toBe(200);
  });

  test('returns not found when the repasse is ineligible or already processed', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      send(message) { this.body = message; return this; }
    };

    await AdminFinanceController.markRepasseAsPaid({ params: { id: '8' } }, res);

    expect(res.statusCode).toBe(404);
  });
});
