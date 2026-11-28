'use strict';

const M = require('../MathValueService');
const Solvers = require('../ProblemSolverService');

const resolver = p => Solvers.solveStructuredProblem(p);

describe('MathValueService — valores exatos', () => {
  test('decimal pt-BR e en-US produzem o mesmo racional', () => {
    expect(M.iguais(M.lerValor('1.234,56'), M.lerValor('1234.56'))).toBe(true);
    expect(M.iguais(M.lerValor('142.990'), M.lerValor('142990'))).toBe(true);
  });

  test('0,6 e 3/5 são equivalentes (exigido pelo enunciado)', () => {
    expect(M.iguais(M.lerValor('0,6'), M.lerValor('3/5'))).toBe(true);
  });

  test('radicais: equivalência, simplificação e rejeição de inteiros', () => {
    expect(M.iguais(M.lerValor('3∛3'), M.lerValor('3raiz cubica de 3'))).toBe(true);
    expect(M.iguais(M.lerValor('3∛3'), M.lerValor('3√3'))).toBe(false);
    expect(M.iguais(M.lerValor('3∛3'), M.lerValor('4,3267'))).toBe(false);
    expect(M.formatar(M.raizDe(M.rat(81), 3))).toBe('3∛3');
    expect(M.lerValor('√9')).toEqual(M.rat(3));
  });

  test('aritmética não sofre erro de vírgula flutuante', () => {
    expect(M.iguais(M.soma(M.lerValor('0,1'), M.lerValor('0,2')), M.lerValor('0,3'))).toBe(true);
  });
});

describe('Solucionador — casos do enunciado', () => {
  test('soma 48756 + 39845 + 54389 = 142990', () => {
    const r = resolver({ type: 'addition', data: { values: [48756, 39845, 54389] } });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('142990');
    expect(r.answerType).toBe('rational');
  });

  test('3/5 · 3/7 + 1/3 = 62/105', () => {
    const r = resolver({
      type: 'fraction_operation',
      data: {
        initial: '3/5',
        steps: [
          { op: 'remove_fraction_of_current', value: '4/7' },
          { op: 'add_fraction_of_total', value: '1/3' }
        ]
      }
    });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('62/105');
    expect(r.answerType).toBe('fraction');
  });

  test('cilindro r=3 h=12 e esfera de mesmo volume => 3∛3', () => {
    const r = resolver({ type: 'equal_volume_cylinder_sphere', data: { cylinder_radius: 3, cylinder_height: 12 } });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('3∛3');
    expect(r.answerType).toBe('radical');
  });

  test('reservatório de 1350 L com 3/5, tira 1/3, soma 2/9 => 660', () => {
    const r = resolver({
      type: 'fraction_operation',
      data: { initial: '3/5', total: 1350, steps: [{ op: 'remove_fraction_of_total', value: '1/3' }, { op: 'add_fraction_of_total', value: '2/9' }] }
    });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('660');
  });

  test('tipos aritméticos, fração, porcentagem, equação e geometria', () => {
    expect(resolver({ type: 'subtraction', data: { minuend: 8500, subtrahends: [1320, 890] } }).exactAnswer).toBe('6290');
    expect(resolver({ type: 'multiplication', data: { values: [25, 40, 12] } }).exactAnswer).toBe('12000');
    expect(resolver({ type: 'division', data: { dividend: 8400, divisor: 35 } }).exactAnswer).toBe('240');
    expect(resolver({ type: 'fraction_arithmetic', data: { operation: 'add', a: '1/2', b: '1/4' } }).exactAnswer).toBe('3/4');
    expect(resolver({ type: 'percentage', data: { operation: 'increase', percent: 20, base: 850 } }).exactAnswer).toBe('1020');
    expect(resolver({ type: 'linear_equation', data: { a: 3, b: 7, c: 100 } }).exactAnswer).toBe('31');
    expect(resolver({ type: 'area', data: { shape: 'triangle', a: 14, h: 9 } }).exactAnswer).toBe('63');
    expect(resolver({ type: 'perimeter', data: { shape: 'rectangle', a: 12, b: 7 } }).exactAnswer).toBe('38');
    expect(resolver({ type: 'volume', data: { shape: 'cuboid', a: 8, b: 5, h: 3 } }).exactAnswer).toBe('120');
  });

  test('tipo NÃO suportado devolve unsupported_problem_type e nunca adivinha', () => {
    const r = resolver({ type: 'tronco_de_piramide', data: {} });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('unsupported_problem_type');
    expect(r.answer).toBeUndefined();
  });

  test('dados inválidos são recusados com invalid_data', () => {
    expect(resolver({ type: 'addition', data: { values: ['abc'] } }).reason).toBe('invalid_data');
    expect(resolver({ type: 'linear_equation', data: { a: 0, b: 7, c: 100 } }).reason).toBe('invalid_data');
    expect(resolver({ type: 'division', data: { dividend: 10, divisor: 0 } }).reason).toBe('invalid_data');
    expect(resolver({ type: 'equal_volume_cylinder_sphere', data: { cylinder_radius: 3, cylinder_height: 0 } }).reason).toBe('invalid_data');
  });

  test('frac inicial inteira é recusada (evita tratar capacidade como fração)', () => {
    const r = resolver({ type: 'fraction_operation', data: { initial: '1350', steps: [] } });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('invalid_data');
  });
});

describe('Registo de tipos suportados', () => {
  test('expõe a lista usada para restringir a geração', () => {
    const tipos = Solvers.tiposSuportados();
    ['addition', 'subtraction', 'multiplication', 'division', 'fraction_operation',
      'percentage', 'linear_equation', 'area', 'perimeter', 'volume',
      'equal_volume_cylinder_sphere'].forEach(t => expect(tipos).toContain(t));
  });

  test('mapeia habilidades para tipos e cai no catálogo completo', () => {
    expect(Solvers.tiposParaHabilidade('Frações')).toContain('fraction_operation');
  });

  /**
   * Regressão: a comparação parcial do mapa estava INVERTIDA
   * (tagDoTipo inclui nomeDaHabilidade). Só funcionava com tags idênticas ao
   * nome (Soma / Frações / Geometria) e fazia toda habilidade criada pela IA
   * receber o catálogo inteiro — com `addition` na tentativa 1, o que gerava
   * uma simples soma rotulada como "Equações do 2º Grau".
   */
  test('nome que CONTÉM a tag do tipo casa (Geometria Plana -> area)', () => {
    expect(Solvers.tiposParaHabilidade('Geometria Plana')).toContain('area');
  });

  test('Equações do 2º Grau NÃO pede linear_equation (grau incompatível)', () => {
    // `linear_equation` só faz x = (c-b)/a. Servi-lo aqui fazia a IA traduzir a
    // quadrática para {a,b,c} e o backend confirmar x=11 para x²-5x+6=0 — uma
    // resposta errada com aparência de conferência. Melhor recusar o tipo.
    expect(Solvers.tiposParaHabilidade('Equações do 2º Grau')).toEqual([]);
    expect(Solvers.tiposParaHabilidade('Equação do segundo grau')).toEqual([]);
  });

  test('linear_equation continua disponível para habilidades de 1º grau', () => {
    expect(Solvers.tiposParaHabilidade('Equações de 1º Grau')).toEqual(['linear_equation']);
  });

  test('linear_equation recusa equação de grau que ele não sabe resolver', () => {
    // x = (c-b)/a devolveria 11 para x²-5x+6=0: plausível e errado.
    const r = Solvers.solveStructuredProblem({
      type: 'linear_equation',
      data: { a: 1, b: -5, c: 6 },
      enunciado: 'Resolva x² - 5x + 6 = 0'
    });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('unsupported_operation');
  });

  test('a recusa de grau cobre as notações x², x^2 e x**2', () => {
    for (const enunciado of ['Resolva x² - 5x + 6 = 0', 'Resolva x^2 - 5x + 6 = 0', 'Resolva x**2 - 5x + 6 = 0', 'Calcule x³ - 8 = 0']) {
      const r = Solvers.solveStructuredProblem({ type: 'linear_equation', data: { a: 1, b: -5, c: 6 }, enunciado });
      expect(r.success).toBe(false);
    }
  });

  test('equação de 1º grau continua sendo resolvida normalmente', () => {
    const r = Solvers.solveStructuredProblem({
      type: 'linear_equation',
      data: { a: 3, b: 7, c: 25 },
      enunciado: 'Qual é o valor de x em 3x + 7 = 25?'
    });
    expect(r.success).toBe(true);
    expect(r.exactAnswer).toBe('6');
  });

  test('Progressão Aritmética pede arithmetic_progression, não addition', () => {
    expect(Solvers.tiposParaHabilidade('Progressão Aritmética')).toEqual(['arithmetic_progression']);
  });

  test('Soma e Frações continuam exatos', () => {
    expect(Solvers.tiposParaHabilidade('Soma')).toEqual(['addition']);
    expect(Solvers.tiposParaHabilidade('Frações')).toContain('fraction_operation');
  });

  test('habilidade sem tipo relacionado devolve VAZIO, não o catálogo todo', () => {
    // Vazio faz o gerador determinístico recusar e deixar o caminho legado
    // responder, em vez de inventar um tipo e errar a etiqueta.
    expect(Solvers.tiposParaHabilidade('Logaritmos')).toEqual([]);
    expect(Solvers.tiposParaHabilidade('Sistemas Lineares')).toEqual([]);
    expect(Solvers.tiposParaHabilidade('inexistente xyz')).toEqual([]);
  });

  test('catalogoTipos([]) devolve VAZIO: lista vazia é decisão, não falta de filtro', () => {
    // Se vazio caísse no catálogo inteiro, a recusa acima seria anulada.
    expect(Solvers.catalogoTipos([])).toEqual([]);
    expect(Solvers.catalogoTipos(null).length).toBeGreaterThan(0);
  });
});
