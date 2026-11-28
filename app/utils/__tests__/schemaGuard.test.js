'use strict';

const Guard = require('../schemaGuard');

/** Nomes das colunas extraídas (sem repetir). */
const colunas = sql => [...new Set(Guard.extrairColunas(sql).map(u => u.coluna))].sort();
const tabelas = sql => Guard.extrairColunas(sql).filter(u => u.tabela).map(u => `${u.tabela}.${u.coluna}`);

describe('schemaGuard — limpeza', () => {
  test('remove comentários e literais de texto', () => {
    const limpo = Guard.limpar("SELECT a FROM t WHERE b = 'valor' -- comentário\n");
    expect(limpo).not.toContain('valor');
    expect(limpo).not.toContain('comentário');
  });

  test('remove aspas escapadas de strings JS (senão o literal vaza como coluna)', () => {
    const limpo = Guard.limpar("SELECT id, \\'aluno\\' as tipo FROM x WHERE id = ?");
    expect(limpo).not.toContain('aluno');
  });

  test('neutraliza interpolação ${...}', () => {
    expect(Guard.limpar('SELECT * FROM ${tabela}')).toContain('__DINAMICO__');
  });
});

describe('schemaGuard — extração de colunas', () => {
  test('SELECT com JOIN e alias qualificado', () => {
    const sql = `SELECT hq.acertou, q.dificuldade, q.status_validacao
      FROM historico_questoes hq JOIN questoes q ON q.id = hq.questao_id
      WHERE hq.aluno_id = ? ORDER BY hq.data_resposta ASC`;
    expect(colunas(sql)).toEqual(expect.arrayContaining(['acertou', 'dificuldade', 'status_validacao']));
    expect(tabelas(sql)).toContain('questoes.status_validacao');
    expect(tabelas(sql)).toContain('historico_questoes.acertou');
  });

  test('UPDATE: extrai a coluna atribuída', () => {
    const sql = 'UPDATE sessoes_adaptativas SET ultima_atividade_em = NOW() WHERE id = ?';
    expect(colunas(sql)).toContain('ultima_atividade_em');
    expect(tabelas(sql)).toContain('sessoes_adaptativas.ultima_atividade_em');
  });

  test('INSERT: extrai a lista explícita de colunas', () => {
    const sql = 'INSERT INTO questoes (atividade_id, resposta, status_validacao) VALUES (?, ?, ?)';
    expect(colunas(sql)).toEqual(['atividade_id', 'resposta', 'status_validacao']);
  });

  test('ignora alias de projeção (AS)', () => {
    const sql = 'SELECT COUNT(*) as total FROM revisao_agendada';
    expect(colunas(sql)).not.toContain('total');
  });

  test('ignora alias usado em HAVING/ORDER BY', () => {
    const sql = `SELECT professor_id, COUNT(*) as cancelamentos FROM agendamentos
      WHERE status = 'x' GROUP BY professor_id HAVING cancelamentos > 10`;
    expect(colunas(sql)).not.toContain('cancelamentos');
  });

  test('ignora curinga * e alias.*', () => {
    expect(colunas('SELECT * FROM questoes WHERE id = ?')).not.toContain('*');
    expect(colunas('SELECT q.*, h.nome FROM questoes q JOIN habilidades h ON h.id = q.habilidade_id'))
      .not.toContain('*');
  });

  test('ignora nomes de função e palavras SQL', () => {
    const sql = 'SELECT COALESCE(MAX(ordem), 0) AS proximo FROM trilha_itens WHERE trilha_id = ?';
    expect(colunas(sql)).toEqual(expect.arrayContaining(['ordem', 'trilha_id']));
    ['count', 'coalesce', 'max', 'as', 'from', 'where'].forEach(p => {
      expect(colunas(sql)).not.toContain(p);
    });
  });

  test('ignora colunas dinâmicas (interpolação)', () => {
    // Tabela/colunas por variável: não dá para resolver, logo não é verificável.
    expect(Guard.extrairColunas('UPDATE ${tabela} SET ${itens} WHERE id = ?')).toEqual([]);
    // Interpolação aninhada (template dentro de template) também.
    expect(Guard.extrairColunas('UPDATE denuncias SET ${itens.map(x => `${x} = ?`)} WHERE id = ?')).toEqual([]);
  });

  test('resolve subquery sem inventar coluna', () => {
    const sql = `SELECT q.id FROM questoes q WHERE NOT EXISTS (
      SELECT 1 FROM historico_questoes hq WHERE hq.questao_id = q.id)`;
    expect(colunas(sql)).toEqual(expect.arrayContaining(['id', 'questao_id']));
  });
});

describe('schemaGuard — comparação com o schema', () => {
  const schema = Guard.carregarSchemaDeSql(`
    CREATE TABLE questoes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      enunciado TEXT NOT NULL,
      status_validacao VARCHAR(20) NOT NULL DEFAULT 'aprovado'
    ) ENGINE=InnoDB;
  `);

  test('lê colunas do CREATE TABLE', () => {
    expect(schema.get('questoes')).toEqual(new Set(['id', 'enunciado', 'status_validacao']));
  });

  test('lê colunas de ALTER TABLE ADD COLUMN', () => {
    const s = Guard.carregarSchemaDeSql('ALTER TABLE questoes ADD COLUMN nova_coluna INT NULL;');
    expect(s.get('questoes').has('nova_coluna')).toBe(true);
  });

  test('detecta coluna inexistente (o bug do projeto)', () => {
    const usos = Guard.extrairColunas('SELECT q.status_validacao FROM questoes q');
    expect(Guard.compararComSchema(usos, schema)).toHaveLength(0);

    const usosRuins = Guard.extrairColunas('SELECT q.coluna_que_nao_existe FROM questoes q');
    const div = Guard.compararComSchema(usosRuins, schema);
    expect(div).toHaveLength(1);
    expect(div[0].coluna).toBe('coluna_que_nao_existe');
  });

  test('detecta tabela inexistente', () => {
    const usos = Guard.extrairColunas('SELECT p.id FROM tabela_inexistente p');
    const div = Guard.compararComSchema(usos, schema);
    expect(div).toHaveLength(1);
    expect(div[0].motivo).toMatch(/tabela/);
  });

  test('não reporta nada para colunas válidas', () => {
    const usos = Guard.extrairColunas('INSERT INTO questoes (enunciado, status_validacao) VALUES (?, ?)');
    expect(Guard.compararComSchema(usos, schema)).toHaveLength(0);
  });
});
