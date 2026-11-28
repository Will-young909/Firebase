'use strict';

/**
 * Tutor de IA na trilha: consumo de passe, cache e política de revelação.
 *
 * As regras que estes testes travam:
 *
 * 1. A dica NÃO pode revelar o gabarito enquanto há tentativa — senão anularia a
 *    repetição de 3 tentativas já implementada na trilha.
 * 2. A explicação completa só na resolução definitiva (item concluído).
 * 3. Passe `quantidade` consome 1 unidade; passe de tempo (`diario`/`semanal`)
 *    é ilimitado no período e NÃO consome.
 * 4. Sem passe => 402 com os tipos disponíveis para a tela oferecer compra.
 * 5. O segundo pedido no MESMO item não cobra de novo (cache em meta_json).
 * 6. Item de outro aluno não é acessível.
 */

jest.mock('../../../config/pool', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../../services/trilhaService', () => ({
  buscarItemComQuestao: jest.fn(),
  obterTutorCache: jest.fn(),
  gravarTutorCache: jest.fn()
}));
jest.mock('../../services/TutorIAService', () => ({
  pedirDica: jest.fn(),
  explicarErro: jest.fn()
}));
jest.mock('../../services/PasseEstudoService', () => ({
  verificarPasseAtivo: jest.fn(),
  consumirAtividadePasse: jest.fn()
}));

const pool = require('../../../config/pool');
const TrilhaService = require('../../services/trilhaService');
const TutorIAService = require('../../services/TutorIAService');
const PasseEstudoService = require('../../services/PasseEstudoService');
const Controller = require('../TrilhaAdaptativaController');
const C = require('../../constants/trilha');

const ALUNO = 'aluno-1';
const ITEM_ID = 77;

const ITEM_PENDENTE = {
  item_id: ITEM_ID,
  status: C.ITEM_STATUS.PENDENTE,
  tentativa: 1,
  questao_id: 301,
  resposta_aluno: null,
  text: 'João tem 10 figurinhas e ganhou mais 20 do seu aniversário. Com quantas ficou?',
  habilidade: 'Soma',
  options: { A: '30', B: '40', C: '50', D: '60' },
  correct: 'A'
};

const ITEM_CONCLUIDO = { ...ITEM_PENDENTE, status: C.ITEM_STATUS.CONCLUIDO, resposta_aluno: 'B' };

/** Monta req/res falsos e captura o status e o corpo devolvidos. */
function mockRes(body = {}) {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
  const req = { session: { user_aluno: { id: ALUNO } }, body };
  return { req, res };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  TrilhaService.obterTutorCache.mockResolvedValue(null);
  TrilhaService.gravarTutorCache.mockResolvedValue(undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('Dica — política de revelação', () => {
  test('item pendente permite dica e consome passe de quantidade', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'quantidade', atividadesRestantes: 10 });
    TutorIAService.pedirDica.mockResolvedValue({ ok: true, texto: 'Que operação liga 10 e 20 aqui?', tipo: 'dica' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.dica).toContain('10 e 20');
    expect(res.body.cache).toBe(false);
    expect(res.body.restantes).toBe(9);
    expect(PasseEstudoService.consumirAtividadePasse).toHaveBeenCalledWith(ALUNO);
  });

  test('a dica é pedida com a questão no formato do tutor', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'diario' });
    TutorIAService.pedirDica.mockResolvedValue({ ok: true, texto: 'Pense na operação.', tipo: 'dica' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    const argumento = TutorIAService.pedirDica.mock.calls[0][0];
    expect(argumento.questao.options).toBeDefined();
    expect(argumento.tentativaAtual).toBe(1);
  });

  test('item já respondido não oferece dica (deve pedir explicação)', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_CONCLUIDO);

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toContain('explicação');
    expect(TutorIAService.pedirDica).not.toHaveBeenCalled();
    expect(PasseEstudoService.consumirAtividadePasse).not.toHaveBeenCalled();
  });

  test('sem itemId devolve 400', async () => {
    const { req, res } = mockRes({});
    await Controller.pedirDica(req, res);
    expect(res.statusCode).toBe(400);
  });

  test('item inexistente devolve 404', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(null);
    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);
    expect(res.statusCode).toBe(404);
  });
});

describe('Explicação — política de revelação', () => {
  test('só é liberada para item já resolvido', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.explicarErro(req, res);

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toContain('depois que você responder');
    expect(TutorIAService.explicarErro).not.toHaveBeenCalled();
  });

  test('item concluído gera explicação completa e consome passe', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_CONCLUIDO);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'quantidade', atividadesRestantes: 3 });
    TutorIAService.explicarErro.mockResolvedValue({ ok: true, texto: 'Você somou quando era preciso multiplicar.', tipo: 'explicacao' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.explicarErro(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.explicacao).toContain('multiplicar');
    expect(res.body.restantes).toBe(2);

    // Aqui a resposta do aluno PODE ir ao prompt: não há tentativa em jogo.
    const argumento = TutorIAService.explicarErro.mock.calls[0][0];
    expect(argumento.respostaDada).toBe('B');
  });
});

describe('Consumo de passe', () => {
  test('passe de tempo libera sem consumir', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'semanal' });
    TutorIAService.pedirDica.mockResolvedValue({ ok: true, texto: 'Dica.', tipo: 'dica' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(200);
    expect(PasseEstudoService.consumirAtividadePasse).not.toHaveBeenCalled();
    expect(res.body.restantes).toBeNull();
  });

  test('sem passe devolve 402 com os tipos disponíveis', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: false, tipo: null });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(402);
    expect(res.body.tiposDisponiveis).toContain('diario');
    expect(TutorIAService.pedirDica).not.toHaveBeenCalled();
  });

  test('passe de quantidade esgotado devolve 402', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'quantidade', atividadesRestantes: 0 });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(402);
    expect(res.body.message).toContain('acabou');
    expect(PasseEstudoService.consumirAtividadePasse).not.toHaveBeenCalled();
  });

  test('falha da IA devolve 502 e não grava cache', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'diario' });
    TutorIAService.pedirDica.mockResolvedValue({ ok: false, motivo: 'timeout' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(502);
    expect(TrilhaService.gravarTutorCache).not.toHaveBeenCalled();
  });

  test('gabarito inconsistente bloqueia com 409', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'diario' });
    TutorIAService.pedirDica.mockResolvedValue({ ok: false, bloqueado: true, motivo: 'correct incoerente' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toContain('inconsistente');
  });
});

describe('Cache por item', () => {
  test('segunda dica no mesmo item não consome passe', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    TrilhaService.obterTutorCache.mockResolvedValue({ dica: 'Dica já gerada antes.', restantes: 9 });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.cache).toBe(true);
    expect(res.body.dica).toBe('Dica já gerada antes.');
    // O ponto do cache: nem consulta passe, nem chama a IA.
    expect(PasseEstudoService.verificarPasseAtivo).not.toHaveBeenCalled();
    expect(TutorIAService.pedirDica).not.toHaveBeenCalled();
  });

  test('segunda explicação no mesmo item não consome passe', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_CONCLUIDO);
    TrilhaService.obterTutorCache.mockResolvedValue({ explicacao: 'Explicação já gerada.', restantes: 2 });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.explicarErro(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.cache).toBe(true);
    expect(PasseEstudoService.verificarPasseAtivo).not.toHaveBeenCalled();
    expect(TutorIAService.explicarErro).not.toHaveBeenCalled();
  });

  test('dica e explicação têm chaves separadas no cache', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(ITEM_PENDENTE);
    PasseEstudoService.verificarPasseAtivo.mockResolvedValue({ passeAtivo: true, tipo: 'diario' });
    TutorIAService.pedirDica.mockResolvedValue({ ok: true, texto: 'Dica nova.', tipo: 'dica' });

    const { req, res } = mockRes({ itemId: ITEM_ID });
    await Controller.pedirDica(req, res);

    const gravado = TrilhaService.gravarTutorCache.mock.calls[0][2];
    expect(gravado).toHaveProperty('dica');
    expect(gravado).not.toHaveProperty('explicacao');
  });
});

describe('Autenticação e propriedade do item', () => {
  test('sem aluno na sessão devolve 401', async () => {
    const res = { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(p) { this.body = p; return this; } };
    await Controller.pedirDica({ session: {}, body: { itemId: ITEM_ID } }, res);
    expect(res.statusCode).toBe(401);
  });

  test('a busca do item é sempre escopada pelo aluno da sessão', async () => {
    TrilhaService.buscarItemComQuestao.mockResolvedValue(null);
    const { req, res } = mockRes({ itemId: 999 });
    await Controller.pedirDica(req, res);
    expect(res.statusCode).toBe(404);
    expect(TrilhaService.buscarItemComQuestao).toHaveBeenCalledWith(ALUNO, 999);
  });
});
