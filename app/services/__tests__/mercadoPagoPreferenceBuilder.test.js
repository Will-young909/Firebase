const {
  buildMercadoPagoPreference,
  buildMercadoPagoBackUrls,
} = require('../mercadoPagoPreferenceBuilder');

describe('mercadoPagoPreferenceBuilder', () => {
  test('não envia auto_return quando a URL de sucesso for inválida', () => {
    const preference = buildMercadoPagoPreference({
      items: [{ title: 'Teste', quantity: 1, currency_id: 'BRL', unit_price: 10 }],
      siteUrl: '',
      external_reference: 'abc',
    });

    expect(preference.back_urls).toBeUndefined();
    expect(preference.auto_return).toBeUndefined();
  });

  test('monta back_urls válidas e ativa auto_return apenas quando success estiver definido', () => {
    const backUrls = buildMercadoPagoBackUrls('https://example.com');
    const preference = buildMercadoPagoPreference({
      items: [{ title: 'Teste', quantity: 1, currency_id: 'BRL', unit_price: 10 }],
      siteUrl: 'https://example.com',
      external_reference: 'abc',
    });

    expect(backUrls.success).toBe('https://example.com/pagamento/sucesso');
    expect(preference.back_urls.success).toBe('https://example.com/pagamento/sucesso');
    expect(preference.auto_return).toBe('approved');
  });
});
