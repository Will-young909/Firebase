'use strict';

/**
 * Regressão: as queries do código não podem usar colunas inexistentes.
 *
 * Esta é a verificação que teria pegado, antes de ir para produção, os três
 * bugs "Unknown column ... in 'field list'" que o projeto sofreu.
 *
 * Compara contra `config/database.sql` (não precisa de banco). Para checar
 * contra o banco real, use `npm run db:check`.
 */

const fs = require('fs');
const path = require('path');
const Guard = require('../schemaGuard');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
const IGNORAR = /node_modules|__tests__|\.backup$|jest_out/;

function listarFontes() {
  const arquivos = [];
  const percorrer = dir => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const completo = path.join(dir, entrada.name);
      if (IGNORAR.test(completo)) continue;
      if (entrada.isDirectory()) percorrer(completo);
      else if (entrada.name.endsWith('.js')) arquivos.push(completo);
    }
  };
  ['app', 'config', 'migrations'].forEach(dir => {
    const p = path.join(RAIZ, dir);
    if (fs.existsSync(p)) percorrer(p);
  });
  return arquivos;
}

describe('deriva de schema entre o código e config/database.sql', () => {
  const arquivoSchema = path.join(RAIZ, 'config', 'database.sql');

  test('config/database.sql existe', () => {
    expect(fs.existsSync(arquivoSchema)).toBe(true);
  });

  test('nenhuma query do código usa coluna inexistente no schema', () => {
    const schema = Guard.carregarSchemaDeSql(fs.readFileSync(arquivoSchema, 'utf8'));
    expect(schema.size).toBeGreaterThan(0);

    const divergencias = [];
    let totalUsos = 0;

    for (const arquivo of listarFontes()) {
      const codigo = fs.readFileSync(arquivo, 'utf8');
      const relativo = path.relative(RAIZ, arquivo).replace(/\\/g, '/');
      for (const { sql } of Guard.extrairQueries(codigo)) {
        const usos = Guard.extrairColunas(sql)
          .filter(u => u.tabela && u.tabela.toUpperCase() !== '__DINAMICO__');
        totalUsos += usos.length;
        for (const d of Guard.compararComSchema(usos, schema)) {
          divergencias.push(`${relativo}: ${d.motivo} (${d.tabela}.${d.coluna})`);
        }
      }
    }

    // Garante que a verificação realmente analisou algo (evita falso verde).
    expect(totalUsos).toBeGreaterThan(100);

    const unicas = [...new Set(divergencias)];
    if (unicas.length) {
      throw new Error(
        `Deriva de schema detectada (${unicas.length}):\n  - ${unicas.slice(0, 25).join('\n  - ')}`
      );
    }
  });
});
