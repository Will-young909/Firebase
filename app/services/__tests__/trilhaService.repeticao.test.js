'use strict';

/**
 * Repetição do item: errar NÃO encerra a questão.
 *
 * Regra sob teste: enquanto sobrarem tentativas (`ITEM_MAX_TENTATIVAS`), o item
 * continua `pendente` e NENHUM efeito colateral roda — proficiência, streak,
 * revisão e histórico só recebem a resolução definitiva. Punir cada tentativa
 * penalizaria um erro que o aluno corrige sozinho na seguinte.
 *
 * O gabarito também não pode voltar ao aluno durante a repetição, senão a nova
 * tentativa perde o sentido.
 */

jest.mock('../../../config/pool', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../MotorAdaptativoService', () => ({
  atualizarProficiencia: jest.fn(),
  registrarAplicacaoQuestao: jest.fn(),
  registrarActividadSesion: jest.fn(),
  obterHistorico: jest.fn().mockResolvedValue([]),
  selecionarProximaQuestao: jest.fn().mockResolvedValue(null)
}));
jest.mock('../RevisaoService', () => ({ agendarProximaRevisao: jest.fn() }));
jest.mock('../AnalisePedagogicaService', () => ({ analisarAposResposta: jest.fn() }));
jest.mock('../GamificationService', () => ({ registrarResultado: jest.fn() }));

const pool = require('../../../config/pool');
const MotorAdaptativoService = require('../MotorAdaptativoService');
const GamificationService = require('../GamificationService');
const TrilhaService = require('../trilhaService');
const C = require('../../constants/trilha');
const { feedbackFor } = require('../../utils/trilhaHelpers');

const ITEM = {
  id: 77,
  sessao_id: 12,
  trilha_id: 5,
  questao_id: 301,
  habilidade_id: 9,
  bloco: C.ITEM_BLOCO.PRATICA,
  status: C.ITEM_STATUS.PENDENTE,
  resposta: 'B',
  explicacao: 'Some os termos semelhantes e iguale a zero.',
  distrator_a: 'Você esqueceu de passar o termo para o outro lado.',
  distrator_b: null,
  distrator_c: null,
  distrator_d: null,
  dificuldade: 'medio'
};

/**
 * Conexão transacional falsa que registra os SQL executados, para o teste
 * afirmar o que NÃO aconteceu (nenhum INSERT em historico_questoes, nenhum
 * UPDATE marcando concluido durante a repetição).
 */
function mockConexao(item) {
  const sqls = [];
  const connection = {
    beginTransaction: jest.fn().mockResolvedValue(undefined),
    query: jest.fn(async (sql) => {
      sqls.push(String(sql));
      if (String(sql).includes('FOR UPDATE')) return [[item]];
      return [{ insertId: 1 }];
    }),
    commit: jest.fn().mockResolvedValue(undefined),
    rollback: jest.fn().mockResolvedValue(undefined),
    release: jest.fn()
  };
  pool.getConnection.mockResolvedValue(connection);
  return { connection, sqls };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  // Evita que o teste dependa da seleção da questão seguinte.
  jest.spyOn(TrilhaService, 'iniciarTrilhaParaAluno').mockResolvedValue({ tarefaTipo: 'QUESTAO', etapa: C.ITEM_BLOCO.PRATICA });
  MotorAdaptativoService.atualizarProficiencia.mockResolvedValue({
    percentual: 40,
    status: C.DOMINIO_STATUS.PRECISA_REFORCO,
    sessao: { acertos: 1 },
    atividadeConcluida: false
  });
  // Espelha o serviço real: acerto dá XP e sobe a sequência; erro zera a
  // sequência e devolve `streakAnterior` para a tela avisar a perda.
  GamificationService.registrarResultado.mockImplementation(async (_alunoId, acertou) => (
    acertou
      ? { xpGanho: 10, novoStreak: 3 }
      : { xpGanho: 0, novoStreak: 0, streakAnterior: 5 }
  ));
  // `pool.query` (fora da transação) é usado na resolução definitiva para ler o
  // início da sessão; devolve a forma [rows] que o serviço desestrutura.
  pool.query.mockResolvedValue([[{ inicio_em: new Date('2026-01-01T10:00:00Z') }]]);
});

afterEach(() => jest.restoreAllMocks());

describe('Repetição: errar ainda não encerra a questão', () => {
  test('constante expõe o limite de tentativas do item', () => {
    expect(C.ITEM_MAX_TENTATIVAS).toBe(3);
  });

  test('1º erro devolve podeTentarNovamente e mantém o item pendente', async () => {
    const { connection, sqls } = mockConexao({ ...ITEM, tentativa: 1 });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(resultado.feedback.podeTentarNovamente).toBe(true);
    expect(resultado.feedback.tentativasRestantes).toBe(2);
    expect(resultado.proximaTarefa).toBeNull();

    const update = sqls.find(s => s.includes('UPDATE trilha_itens'));
    // Continua pendente: só tentativa/resposta/acertou mudam, nunca o status.
    expect(update).not.toContain('status');
    expect(update).toContain('tentativa = ?');
    expect(connection.commit).toHaveBeenCalled();
  });

  test('repetição zera o streak de acertos (motivação, sem tocar na proficiência)', async () => {
    GamificationService.registrarResultado.mockResolvedValue({ xpGanho: 0, novoStreak: 0, streakAnterior: 5 });
    mockConexao({ ...ITEM, tentativa: 1 });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(GamificationService.registrarResultado).toHaveBeenCalledWith(1, false);
    expect(resultado.feedback.streakAnterior).toBe(5);
    expect(resultado.feedback.novoStreak).toBe(0);
    expect(resultado.feedback.xpGanho).toBe(0);

    // O streak é motivacional: zerar no erro NÃO pode arrastar o modelo de
    // proficiência junto, senão puniria quem corrige na tentativa seguinte.
    expect(MotorAdaptativoService.atualizarProficiencia).not.toHaveBeenCalled();
  });

  test('repetição não grava em historico_questoes (evita queimar a questão)', async () => {
    const { sqls } = mockConexao({ ...ITEM, tentativa: 1 });

    await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(sqls.some(s => s.includes('INSERT INTO historico_questoes'))).toBe(false);
  });

  test('repetição não registra aplicação nem busca a próxima questão', async () => {
    mockConexao({ ...ITEM, tentativa: 1 });

    await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(MotorAdaptativoService.registrarAplicacaoQuestao).not.toHaveBeenCalled();
    expect(TrilhaService.iniciarTrilhaParaAluno).not.toHaveBeenCalled();
  });

  test('repetição não entrega o gabarito nem XP ao aluno', async () => {
    GamificationService.registrarResultado.mockResolvedValue({ xpGanho: 0, novoStreak: 0, streakAnterior: 0 });
    mockConexao({ ...ITEM, tentativa: 1 });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(resultado.feedback.gabarito).toBeNull();
    expect(resultado.feedback.acertou).toBe(false);
    expect(resultado.feedback.xpGanho).toBe(0);
    expect(resultado.feedback.novoStreak).toBe(0);
  });

  test('repetição dá o feedback do distrator sem vazar a explicação geral', async () => {
    mockConexao({ ...ITEM, tentativa: 1 });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(resultado.feedback.explicacao).toContain('Sua resposta não é correta porque');
    expect(resultado.feedback.explicacao).not.toContain(ITEM.explicacao);
  });
});

describe('Resolução definitiva', () => {
  test('erro na última tentativa conclui o item e aplica os efeitos', async () => {
    const { sqls } = mockConexao({ ...ITEM, tentativa: C.ITEM_MAX_TENTATIVAS });

    // 'C' não tem distrator cadastrado, então vem a explicação geral da questão:
    // é ela que comprova que a ocultação vale só para a repetição.
    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'C');

    expect(resultado.feedback.podeTentarNovamente).toBe(false);
    expect(resultado.feedback.tentativasRestantes).toBe(0);
    expect(resultado.feedback.acertou).toBe(false);
    expect(resultado.feedback.gabarito).toBe('b');
    expect(resultado.feedback.explicacao).toContain(ITEM.explicacao);
    expect(sqls.some(s => s.includes('INSERT INTO historico_questoes'))).toBe(true);
    expect(sqls.some(s => s.includes('status = ?'))).toBe(true);
    expect(GamificationService.registrarResultado).toHaveBeenCalledWith(1, false);
    expect(MotorAdaptativoService.atualizarProficiencia).toHaveBeenCalled();
  });

  test('resolução definitiva mantém o distrator específico do aluno', async () => {
    mockConexao({ ...ITEM, tentativa: C.ITEM_MAX_TENTATIVAS });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(resultado.feedback.podeTentarNovamente).toBe(false);
    expect(resultado.feedback.explicacao).toContain('Sua resposta não é correta porque');
  });

  test('acerto na 1ª tentativa conclui direto, sem oferecer repetição', async () => {
    const { sqls } = mockConexao({ ...ITEM, tentativa: 1 });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'B');

    expect(resultado.feedback.acertou).toBe(true);
    expect(resultado.feedback.podeTentarNovamente).toBe(false);
    expect(resultado.feedback.gabarito).toBe('b');
    expect(GamificationService.registrarResultado).toHaveBeenCalledWith(1, true);
    expect(sqls.some(s => s.includes('INSERT INTO historico_questoes'))).toBe(true);
  });

  test('2º erro ainda oferece a 3ª tentativa e não grava histórico', async () => {
    const { sqls } = mockConexao({ ...ITEM, tentativa: 2 });

    const resultado = await TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A');

    expect(resultado.feedback.podeTentarNovamente).toBe(true);
    // Errou na 2ª: só a 3ª ainda vem (3 - 2).
    expect(resultado.feedback.tentativasRestantes).toBe(1);
    expect(sqls.some(s => s.includes('INSERT INTO historico_questoes'))).toBe(false);
  });

  test('item já resolvido continua sendo recusado', async () => {
    mockConexao({ ...ITEM, tentativa: 1, status: C.ITEM_STATUS.CONCLUIDO });

    await expect(TrilhaService.processarRespostaEProximaQuestao(1, ITEM.id, 'A'))
      .rejects.toThrow('Esta resposta já foi registrada.');
  });
});

describe('feedbackFor na repetição', () => {
  const questao = {
    explicacao: 'A resposta correta é B porque 2x = 10 implica x = 5.',
    distrator_a: 'Você somou ao invés de dividir.',
    distrator_b: null
  };

  test('oculta a explicação geral quando não há distrator específico', () => {
    const texto = feedbackFor(questao, false, 'B', { ocultarExplicacao: true });

    expect(texto).toBe('Ainda não é essa. Reveja o enunciado e tente novamente.');
    expect(texto).not.toContain('A resposta correta é B');
  });

  test('mantém o comportamento antigo sem a opção', () => {
    expect(feedbackFor(questao, false, 'B')).toBe(questao.explicacao);
  });

  test('ainda mostra o distrator específico da escolha do aluno', () => {
    expect(feedbackFor(questao, false, 'A', { ocultarExplicacao: true }))
      .toContain('Você somou ao invés de dividir.');
  });

  test('acerto sempre recebe a explicação, mesmo com a opção ligada', () => {
    expect(feedbackFor(questao, true, 'B', { ocultarExplicacao: true })).toBe(questao.explicacao);
  });
});

