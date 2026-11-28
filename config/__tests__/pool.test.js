/**
 * Testes do wrapper de resiliência do pool (config/pool.js).
 *
 * O pool real conecta no MySQL no require — aqui o mysql2 é mockado de forma
 * que nenhum socket é aberto. Cobre o retry de leitura: conexão morta (o
 * "read ECONNRESET" que derrubava a tela da trilha) pode ser repetida UMA vez,
 * mas só quando o statement é idempotente.
 */
jest.mock('mysql2/promise', () => {
  // O pool.js sobrescreve pool.query com o wrapper; guardamos a função original
  // em separado para o teste poder programar as falhas dela.
  const queryOriginal = jest.fn();
  const poolFake = {
    query: queryOriginal,
    getConnection: jest.fn(() => Promise.resolve({ release: jest.fn() }))
  };
  return {
    createPool: jest.fn(() => poolFake),
    __queryOriginal: queryOriginal
  };
});

const mysql = require('mysql2/promise');

// Silencia o log de conexão do require.
jest.spyOn(console, 'log').mockImplementation(() => {});
jest.spyOn(console, 'warn').mockImplementation(() => {});

const erroDeConexao = (code) => Object.assign(new Error(`read ${code}`), { code, fatal: true });

describe('pool.query — retry de leitura em conexão morta', () => {
  let pool;
  let queryOriginal;

  beforeEach(() => {
    // Requer em cache: o wrapper do pool.js capturou o jest.fn original via
    // bind no require, então resetações aqui afetam a mesma instância.
    pool = require('../../config/pool');
    queryOriginal = mysql.__queryOriginal;
    queryOriginal.mockReset();
    console.warn.mockClear();
  });

  test('SELECT com ECONNRESET é repetido uma vez e devolve o resultado', async () => {
    queryOriginal
      .mockRejectedValueOnce(erroDeConexao('ECONNRESET'))
      .mockResolvedValueOnce([[{ id: 1 }], []]);

    const [rows] = await pool.query('SELECT id FROM trilhas LIMIT 1');

    expect(rows).toEqual([{ id: 1 }]);
    expect(queryOriginal).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  test('INSERT com ECONNRESET NÃO é repetido (evitaria duplicar dados)', async () => {
    queryOriginal.mockRejectedValue(erroDeConexao('ECONNRESET'));

    await expect(pool.query('INSERT INTO trilha_itens (trilha_id) VALUES (1)')).rejects.toMatchObject({
      code: 'ECONNRESET'
    });
    expect(queryOriginal).toHaveBeenCalledTimes(1);
  });

  test('erro não-transiente (ex.: constraint) nunca é repetido', async () => {
    queryOriginal.mockRejectedValue(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }));

    await expect(pool.query('SELECT 1 FROM trilhas')).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
    expect(queryOriginal).toHaveBeenCalledTimes(1);
  });

  test('falha na repetição propaga o erro original', async () => {
    queryOriginal
      .mockRejectedValueOnce(erroDeConexao('ECONNRESET'))
      .mockRejectedValueOnce(erroDeConexao('ETIMEDOUT'));

    await expect(pool.query('SELECT 1')).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    expect(queryOriginal).toHaveBeenCalledTimes(2);
  });

  test('encaminha sql e parâmetros sem alterar a chamada original', async () => {
    queryOriginal.mockResolvedValue([[], []]);

    await pool.query('SELECT * FROM trilhas WHERE aluno_id = ?', ['abc']);

    expect(queryOriginal).toHaveBeenCalledWith('SELECT * FROM trilhas WHERE aluno_id = ?', ['abc']);
  });

  test('escritas e leituras passam direto quando não há erro', async () => {
    queryOriginal.mockResolvedValue([{ insertId: 7 }, []]);

    const [result] = await pool.query('UPDATE trilhas SET status = ? WHERE id = ?', ['concluida', 1]);

    expect(result.insertId).toBe(7);
    expect(queryOriginal).toHaveBeenCalledTimes(1);
  });
});
