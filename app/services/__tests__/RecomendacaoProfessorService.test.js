'use strict';

/**
 * Teste: RecomendacaoProfessorService deve excluir professores não aprovados
 * (aprovacao_status <> 'approved') das recomendações e buscas públicas.
 */

jest.mock('../../../config/pool', () => ({
  query: jest.fn(),
}));

const pool = require('../../../config/pool');
const { recomendarProfessoresParaAluno } = require('../RecomendacaoProfessorService');
const { getSaoPauloDateTime } = require('../../utils/brasiliaTime');

const ALUNO = 'aluno-1';

function setupMock(rows) {
  // Simula o banco: quando a query contém o filtro de aprovacao_status, retorna
  // apenas os professores aprovados. Demais queries (tentativa/focos) retornam vazio.
  pool.query.mockImplementation((sql) => {
    if (typeof sql === 'string' && sql.includes('aprovacao_status')) {
      return Promise.resolve([rows.filter((r) => r.aprovacao_status === 'approved')]);
    }
    return Promise.resolve([[]]);
  });
}

describe('RecomendacaoProfessorService - filtro de aprovação', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('deve retornar apenas professores aprovados (exclui pending, rejected e suspended)', async () => {
    const rows = [
      {
        id: 'prof-aprovado',
        nome: 'Prof. Aprovado',
        foto: null,
        foto_perfil: 'data:image/png;base64,professor',
        descricao: 'Matemática',
        status: 'disponivel',
        aprovacao_status: 'approved',
      },
      {
        id: 'prof-pendente',
        nome: 'Prof. Pendente',
        foto: null,
        descricao: 'Física',
        status: 'disponivel',
        aprovacao_status: 'pending',
      },
      {
        id: 'prof-rejeitado',
        nome: 'Prof. Rejeitado',
        foto: null,
        descricao: 'Química',
        status: 'disponivel',
        aprovacao_status: 'rejected',
      },
      {
        id: 'prof-suspenso',
        nome: 'Prof. Suspenso',
        foto: null,
        descricao: 'Biologia',
        status: 'disponivel',
        aprovacao_status: 'suspended',
      },
    ];

    setupMock(rows);

    const resultado = await recomendarProfessoresParaAluno(ALUNO, { limite: 10 });

    // A query do serviço seleciona apenas aprovados; pending/rejected/suspended devem ficar de fora.
    const idsRecomendados = resultado.recomendacoes.map((r) => r.id);
    expect(idsRecomendados).toContain('prof-aprovado');
    expect(idsRecomendados).not.toContain('prof-pendente');
    expect(idsRecomendados).not.toContain('prof-rejeitado');
    expect(idsRecomendados).not.toContain('prof-suspenso');
    expect(resultado.recomendacoes.find((r) => r.id === 'prof-aprovado').foto_perfil)
      .toBe('data:image/png;base64,professor');

    // Verifica que o SQL enviado ao pool contém o filtro de aprovacao_status
    const sqlChamado = pool.query.mock.calls.map((c) => c[0]).join(' ');
    expect(sqlChamado).toContain("aprovacao_status = 'approved'");
    expect(sqlChamado).toContain('COALESCE(p.foto_perfil, p.foto) AS foto_perfil');
    const horariosQuery = pool.query.mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('horarios_proximos')
    );
    const hojeEmSaoPaulo = getSaoPauloDateTime().slice(0, 10);
    expect(horariosQuery[1]).toEqual([hojeEmSaoPaulo, hojeEmSaoPaulo, hojeEmSaoPaulo]);
  });

  it('deve retornar lista vazia quando não há professores aprovados', async () => {
    const rows = [
      {
        id: 'prof-pendente',
        nome: 'Prof. Pendente',
        foto: null,
        descricao: 'Física',
        status: 'disponivel',
        aprovacao_status: 'pending',
      },
    ];

    setupMock(rows);

    const resultado = await recomendarProfessoresParaAluno(ALUNO, { limite: 3 });
    expect(resultado.recomendacoes).toEqual([]);
  });
});
