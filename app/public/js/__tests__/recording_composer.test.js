'use strict';

/**
 * Testes das funções de composição da gravação do RegiMath.
 *
 * Validamos o enquadramento (contain) e o layout dos participantes:
 *  - preservação de proporção (nunca distorcer)
 *  - detecção de orientação vertical/horizontal
 *  - tiles dentro dos limites do canvas, lado a lado, sem sobreposição
 *  - participante único centralizado
 */

const {
  RegiMathRecordingComposer,
  regimathComputeLayout,
  regimathContainRect,
  regimathCoverRect
} = require('../recording_composer.js');

describe('regimathContainRect — enquadramento sem distorção', () => {
  test('preserva a proporção de vídeo horizontal (1280x720) dentro do tile', () => {
    const fit = regimathContainRect(1280, 720, 608, 568);
    expect(fit.w / fit.h).toBeCloseTo(1280 / 720, 5);
    // Não corta: em contain, o retângulo ocupa 100% do eixo mais restritivo.
    expect(Math.max(fit.w / 608, fit.h / 568)).toBeCloseTo(1, 5);
  });

  test('preserva a proporção de vídeo vertical (720x1280) dentro do tile', () => {
    const fit = regimathContainRect(720, 1280, 608, 568);
    expect(fit.w / fit.h).toBeCloseTo(720 / 1280, 5);
    // Cabe inteiro: nenhum eixo fica maior que a área.
    expect(fit.w).toBeLessThanOrEqual(608 + 0.0001);
    expect(fit.h).toBeLessThanOrEqual(568 + 0.0001);
  });

  test('retorna x/y centralizados', () => {
    const fit = regimathContainRect(100, 200, 400, 400);
    expect(fit.x + fit.w / 2).toBeCloseTo(200, 5);
    expect(fit.y + fit.h / 2).toBeCloseTo(200, 5);
  });

  test('cover cobre a área por completo (usado no fundo desfocado)', () => {
    const cover = regimathCoverRect(720, 1280, 608, 568);
    expect(cover.w).toBeGreaterThanOrEqual(608 - 0.0001);
    expect(cover.h).toBeGreaterThanOrEqual(568 - 0.0001);
  });
});

describe('regimathComputeLayout — composição 1280x720 (16:9)', () => {
  const W = 1280;
  const H = 720;

  test('participante único fica centralizado no conteúdo', () => {
    const layout = regimathComputeLayout([{ key: 'a' }], W, H);
    expect(layout.tiles).toHaveLength(1);
    const tile = layout.tiles[0];
    // Proporção 16:9.
    expect(tile.w / tile.h).toBeCloseTo(16 / 9, 5);
    // Centralizado na área de conteúdo (entre faixa superior e rodapé).
    expect(tile.x + tile.w / 2).toBeCloseTo(W / 2, 5);
    expect(tile.y + tile.h / 2).toBeCloseTo(layout.content.y + layout.content.h / 2, 5);
    // Dentro dos limites.
    expect(tile.x).toBeGreaterThanOrEqual(0);
    expect(tile.y).toBeGreaterThanOrEqual(0);
    expect(tile.x + tile.w).toBeLessThanOrEqual(W);
    expect(tile.y + tile.h).toBeLessThanOrEqual(H);
  });

  test('dois participantes ficam lado a lado, com espaço entre eles', () => {
    const layout = regimathComputeLayout([{ key: 'prof' }, { key: 'aluno' }], W, H);
    expect(layout.tiles).toHaveLength(2);

    const [a, b] = layout.tiles;
    // Mesma altura (linha única).
    expect(a.y).toBeCloseTo(b.y, 5);
    expect(a.h).toBeCloseTo(b.h, 5);
    // Não se sobrepõem: existe gap horizontal.
    expect(b.x - (a.x + a.w)).toBeGreaterThan(8);
    // Ambos dentro dos limites.
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(W);
    expect(a.y + a.h).toBeLessThanOrEqual(H - 30); // reserva para o rodapé
  });

  test('funciona com câmera vertical e horizontal (PC + celular)', () => {
    const layout = regimathComputeLayout(
      [{ key: 'prof', orientation: 'landscape' }, { key: 'aluno', orientation: 'portrait' }],
      W,
      H
    );
    // Independe da orientação: os tiles não deformam e o contain resolve o resto.
    const [a, b] = layout.tiles;
    expect(a.w / a.h).toBeCloseTo(b.w / b.h, 5);
  });

  test('nenhum tile ultrapassa as margens para celular + celular', () => {
    const layout = regimathComputeLayout([{ key: 'a' }, { key: 'b' }], W, H);
    layout.tiles.forEach((t) => {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.x + t.w).toBeLessThanOrEqual(W + 0.0001);
      expect(t.y + t.h).toBeLessThanOrEqual(H + 0.0001);
    });
  });

  test('sem participantes não gera tiles', () => {
    const layout = regimathComputeLayout([], W, H);
    expect(layout.tiles).toHaveLength(0);
  });
});

describe('RegiMathRecordingComposer — contrato do stream composto', () => {
  test('getComposedStream é null antes de iniciar', () => {
    const r = new RegiMathRecordingComposer({ participants: [] });
    expect(r.getComposedStream()).toBeNull();
  });

  test('createComposedStream expõe stub em Node e stop limpa o estado', () => {
    const r = new RegiMathRecordingComposer({ participants: [] });
    const s = r.createComposedStream([]);
    expect(s).toBeTruthy();
    expect(r.getComposedStream()).toBe(s);
    r.stop();
    expect(r.getComposedStream()).toBeNull();
  });
});
