jest.mock('../../../config/pool', () => ({
  getConnection: jest.fn()
}));
jest.mock('../PlatformConfigService', () => ({
  calcularTaxaPlataforma: jest.fn()
}));

const pool = require('../../../config/pool');
const PlatformConfigService = require('../PlatformConfigService');
const PaymentSettlementService = require('../PaymentSettlementService');

describe('PaymentSettlementService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('retains the gross payment once without releasing a professor payout', async () => {
    let payoutId = null;
    const payment = {
      id: 12,
      preference_id: 'pref-12',
      payment_id: null,
      professor_id: 'prof-1',
      valor: '100.00',
      taxa_plataforma: '0.00',
      valor_liquido: '0.00'
    };
    const connection = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      query: jest.fn(async (sql, params) => {
        if (sql.startsWith('SELECT * FROM pagamentos')) return [[payment]];
        if (sql.startsWith('SELECT id FROM repasses')) {
          return [payoutId ? [{ id: payoutId, status: 'retido' }] : []];
        }
        if (sql.startsWith('UPDATE pagamentos')) {
          payment.payment_id = params[0];
          payment.professor_id = params[2];
          payment.status = 'pago';
          return [{}];
        }
        if (sql.startsWith('INSERT INTO repasses')) {
          payoutId = 31;
          return [{ insertId: payoutId }];
        }
        throw new Error(`Unexpected query: ${sql}`);
      })
    };
    pool.getConnection.mockResolvedValue(connection);
    const params = { preferenceId: 'pref-12', paymentId: 'mp-12' };
    const first = await PaymentSettlementService.settleApprovedPayment(params);
    const second = await PaymentSettlementService.settleApprovedPayment(params);

    expect(first).toMatchObject({ repasseId: 31, valor_bruto: 100, alreadySettled: false });
    expect(second).toMatchObject({ repasseId: 31, valor_bruto: 100, alreadySettled: true });
    expect(connection.query.mock.calls.filter(([sql]) => sql.startsWith('INSERT INTO repasses'))).toHaveLength(1);
    expect(connection.query.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO repasses'))[0]).toContain("'retido'");
    expect(PlatformConfigService.calcularTaxaPlataforma).not.toHaveBeenCalled();
    expect(connection.commit).toHaveBeenCalledTimes(2);
  });

  test('releases the net payout only for a completed lesson', async () => {
    let payoutStatus = 'retido';
    const connection = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      query: jest.fn(async sql => {
        if (sql.startsWith('SELECT id, sala_id, professor_id')) return [[{ id: 8, sala_id: 'room-8', professor_id: 'prof-1' }]];
        if (sql.startsWith('SELECT p.*')) {
          return [[{
            id: 12, payment_id: 'mp-12', preference_id: 'pref-12',
            professor_id: 'prof-1', valor: '100.00', liberado_em: null
          }]];
        }
        if (sql.startsWith('SELECT id, status FROM repasses')) return [[{ id: 31, status: payoutStatus }]];
        if (sql.startsWith('UPDATE repasses')) {
          payoutStatus = 'pendente';
          return [{}];
        }
        if (sql.startsWith('UPDATE pagamentos')) return [{}];
        throw new Error(`Unexpected query: ${sql}`);
      })
    };
    pool.getConnection.mockResolvedValue(connection);
    PlatformConfigService.calcularTaxaPlataforma.mockResolvedValue({
      taxa_plataforma: 20,
      valor_liquido: 80
    });

    await expect(PaymentSettlementService.releaseCompletedAppointment(8)).resolves.toEqual([
      { pagamentoId: 12, repasseId: 31, taxa_plataforma: 20, valor_liquido: 80 }
    ]);
    expect(connection.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE repasses'))[1]).toEqual([80, 31]);
    expect(PlatformConfigService.calcularTaxaPlataforma).toHaveBeenCalledWith('100.00');
    expect(connection.commit).toHaveBeenCalledTimes(1);
  });
});
