const { getSaoPauloDateTime } = require('../brasiliaTime');

describe('getSaoPauloDateTime', () => {
  test('converts an instant to the Brasilia wall-clock value without changing its date semantics', () => {
    expect(getSaoPauloDateTime(new Date('2026-11-17T00:15:30.000Z')))
      .toBe('2026-11-16 21:15:30');
  });
});
