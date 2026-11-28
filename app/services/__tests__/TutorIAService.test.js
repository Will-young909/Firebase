'use strict';

/**
 * TutorIAService: política de revelação e trava de integridade do gabarito.
 *
 * O teste central é o de NÃO-REVELAÇÃO na dica: a trilha tem repetição de 3
 * tentativas, então uma dica que entregue a resposta (ou a letra do gabarito)
 * anularia a repetição. Por isso o prompt da dica é inspecionado, não só o
 * resultado.
 */

jest.mock('../../utils/internalFetch', () => ({ postJson: jest.fn() }));
jest.mock('../GabaritoConferenceService', () => ({ conferenceGabarito: jest.fn() }));

const { postJson } = require('../../utils/internalFetch');
const { conferenceGabarito } = require('../GabaritoConferenceService');
const TutorIAService = require('../TutorIAService');

const QUESTAO = {
  text: 'João tem 10 figurinhas e ganhou mais 20 do seu aniversário. Com quantas ficou no total?',
  habilidade: 'Soma',
  dificuldade: 'facil',
  options: { A: '30', B: '40', C: '50', D: '60' },
  correct: 'A'
};

/** Resposta de sucesso do endpoint de IA, no contrato {"description": "..."}. */
function okIA(texto) {
  return { ok: true, status: 200, json: async () => ({ description: texto }), text: async () => '' };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  conferenceGabarito.mockReturnValue({ ok: true, motivo: '' });
});

afterEach(() => jest.restoreAllMocks());

describe('Dica não revela a resposta', () => {
  test('o prompt proíbe gabarito, letra e resultado', async () => {
    postJson.mockResolvedValue(okIA('Que operação liga esses dois números?'));

    await TutorIAService.pedirDica({ questao: QUESTAO, tentativaAtual: 1 });

    const instrucao = postJson.mock.calls[0][1].instrucao;
    expect(instrucao).toContain('NÃO diga qual é a alternativa correta');
    expect(instrucao).toContain('NÃO mencione a letra da resposta');
    expect(instrucao).toContain('NÃO entregue o resultado final');
    expect(instrucao).toContain('NÃO resolva a questão');
  });

  test('o gabarito NÃO é incluído no prompt da dica', async () => {
    postJson.mockResolvedValue(okIA('Pense na operação.'));

    await TutorIAService.pedirDica({ questao: QUESTAO, tentativaAtual: 1 });

    const instrucao = postJson.mock.calls[0][1].instrucao;
    // As 4 alternativas são listadas, mas a MARCAÇÃO de qual é certa não aparece.
    expect(instrucao).not.toContain('Resposta correta');
    expect(instrucao).not.toContain('gabarito');
  });

  test('as alternativas são listadas sem indicar a correta', async () => {
    postJson.mockResolvedValue(okIA('Dica.'));

    await TutorIAService.pedirDica({ questao: QUESTAO });

    const instrucao = postJson.mock.calls[0][1].instrucao;
    expect(instrucao).toContain('A) 30');
    expect(instrucao).toContain('D) 60');
  });

  test('devolve o texto com tipo dica', async () => {
    postJson.mockResolvedValue(okIA('  Tente somar as duas quantidades.  '));

    const r = await TutorIAService.pedirDica({ questao: QUESTAO, tentativaAtual: 2 });

    expect(r.ok).toBe(true);
    expect(r.tipo).toBe('dica');
    expect(r.texto).toBe('Tente somar as duas quantidades.');
  });
});

describe('Explicação entrega a resposta', () => {
  test('o prompt inclui gabarito e resposta do aluno', async () => {
    postJson.mockResolvedValue(okIA('Você errou porque...'));

    await TutorIAService.explicarErro({ questao: QUESTAO, respostaDada: 'B' });

    const instrucao = postJson.mock.calls[0][1].instrucao;
    expect(instrucao).toContain('Resposta correta');
    expect(instrucao).toContain('"A"');
    expect(instrucao).toContain('alternativa "B"');
  });

  test('sem resposta do aluno, o prompt segue válido', async () => {
    postJson.mockResolvedValue(okIA('Explicação.'));

    const r = await TutorIAService.explicarErro({ questao: QUESTAO });

    expect(r.ok).toBe(true);
    expect(postJson.mock.calls[0][1].instrucao).toContain('não identificada');
  });

  test('devolve o texto com tipo explicacao', async () => {
    postJson.mockResolvedValue(okIA('Passo 1: some 10 e 20.'));
    const r = await TutorIAService.explicarErro({ questao: QUESTAO, respostaDada: 'B' });
    expect(r.tipo).toBe('explicacao');
    expect(r.texto).toContain('Passo 1');
  });
});

describe('Trava de integridade do gabarito', () => {
  test('dica é bloqueada quando o gabarito é incoerente', async () => {
    conferenceGabarito.mockReturnValue({ ok: false, motivo: 'correct aponta para B mas a correta é A' });

    const r = await TutorIAService.pedirDica({ questao: QUESTAO });

    expect(r.ok).toBe(false);
    expect(r.bloqueado).toBe(true);
    expect(r.motivo).toContain('a correta é A');
    // Não chamou a IA: não geramos dica sobre gabarito falso.
    expect(postJson).not.toHaveBeenCalled();
  });

  test('explicação é bloqueada quando o gabarito é incoerente', async () => {
    conferenceGabarito.mockReturnValue({ ok: false, motivo: 'gabarito falso' });

    const r = await TutorIAService.explicarErro({ questao: QUESTAO, respostaDada: 'B' });

    expect(r.ok).toBe(false);
    expect(r.bloqueado).toBe(true);
    expect(postJson).not.toHaveBeenCalled();
  });

  test('gabarito não validável é liberado (política vigente)', async () => {
    conferenceGabarito.mockReturnValue({ ok: true, motivo: 'não validável' });
    postJson.mockResolvedValue(okIA('Dica possível.'));

    const r = await TutorIAService.pedirDica({ questao: QUESTAO });

    expect(r.ok).toBe(true);
    expect(postJson).toHaveBeenCalled();
  });
});

describe('Falhas de comunicação', () => {
  test('timeout/erro de rede devolve ok false sem estourar', async () => {
    postJson.mockRejectedValue(new Error('Tempo esgotado (60000ms)'));

    const r = await TutorIAService.pedirDica({ questao: QUESTAO });

    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('Tempo esgotado');
  });

  test('IA responde erro HTTP devolve ok false', async () => {
    postJson.mockResolvedValue({ ok: false, status: 500, json: async () => ({}), text: async () => 'boom' });

    const r = await TutorIAService.explicarErro({ questao: QUESTAO, respostaDada: 'B' });

    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('500');
  });

  test('JSON inválido devolve ok false', async () => {
    postJson.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new Error('nao é json'); }, text: async () => '' });

    const r = await TutorIAService.pedirDica({ questao: QUESTAO });

    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('JSON');
  });

  test('description vazia devolve ok false', async () => {
    postJson.mockResolvedValue(okIA('   '));

    const r = await TutorIAService.pedirDica({ questao: QUESTAO });

    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('não retornou texto');
  });

  test('o timeout do tutor é maior que o default do internalFetch', async () => {
    postJson.mockResolvedValue(okIA('Dica.'));
    await TutorIAService.pedirDica({ questao: QUESTAO });
    expect(postJson.mock.calls[0][2].timeoutMs).toBe(60000);
  });
});

describe('Questão sem alternativas', () => {
  test('prompt informa que é dissertativa', async () => {
    postJson.mockResolvedValue(okIA('Dica.'));
    await TutorIAService.pedirDica({ questao: { ...QUESTAO, options: null, correct: '42' } });
    expect(postJson.mock.calls[0][1].instrucao).toContain('dissertativa');
  });
});

