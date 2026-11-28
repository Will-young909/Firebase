const H = require('../../utils/trilhaHelpers');
const Engine = require('../AdaptiveTrailEngine');

describe('Nível escolar pondera a dificuldade (não é piso fixo)', () => {
  test('converte o nível escolhido em ano escolar', () => {
    expect(H.anoDoNivel('fundamental1')).toBe(1);
    expect(H.anoDoNivel('fundamental9')).toBe(9);
    expect(H.anoDoNivel('medio1')).toBe(10);
    expect(H.anoDoNivel('medio3')).toBe(12);
    expect(H.anoDoNivel('nada')).toBeNull();
  });

  test('a proporção muda com a série, mas as três dificuldades existem sempre', () => {
    const perfil = (ano) => {
      const c = { facil: 0, medio: 0, dificil: 0 };
      for (let s = 1; s <= 3000; s++) c[H.dificuldadePorPeso(ano, s)]++;
      return c;
    };
    const baixo = perfil(3);
    const medio = perfil(8);
    const alto = perfil(10);

    for (const c of [baixo, medio, alto]) {
      expect(c.facil).toBeGreaterThan(0);
      expect(c.medio).toBeGreaterThan(0);
      expect(c.dificil).toBeGreaterThan(0);
    }
    expect(baixo.facil).toBeGreaterThan(baixo.dificil);
    expect(alto.dificil).toBeGreaterThan(alto.facil);
    // o deslocamento é gradual, não um degrau
    expect(baixo.facil).toBeGreaterThan(medio.facil);
    expect(medio.dificil).toBeGreaterThan(baixo.dificil);
  });

  test('o sorteio é determinístico para não oscilar a cada recarga', () => {
    for (const ano of [3, 8, 10]) {
      expect(H.dificuldadePorPeso(ano, 77)).toBe(H.dificuldadePorPeso(ano, 77));
    }
  });

  test('sementes consecutivas não repetem a mesma dificuldade sempre', () => {
    const vistas = new Set();
    for (let s = 1; s <= 40; s++) vistas.add(H.dificuldadePorPeso(10, s));
    expect(vistas.size).toBeGreaterThan(1);
  });

  test('série sem ano informado usa a distribuição equilibrada', () => {
    expect(H.faixaDoAno(null)).toBe('desconhecido');
    const c = { facil: 0, medio: 0, dificil: 0 };
    for (let s = 1; s <= 3000; s++) c[H.dificuldadePorPeso(null, s)]++;
    expect(c.facil).toBeGreaterThan(c.facil * 0.25);
    expect(c.dificil).toBeGreaterThan(c.dificil * 0.25);
  });

  test('um aluno do 8º ano não fica preso em fácil depois de acertar muito', () => {
    const acertos = Array.from({ length: 6 }, () => ({ acertou: true, dificuldade: 'facil' }));
    let faceis = 0;
    const total = 300;
    for (let s = 1; s <= total; s++) {
      if (Engine.selectDifficulty({ history: acertos, anoEscolar: 8, semente: s }) === 'facil') faceis++;
    }
    expect(faceis / total).toBeLessThan(0.2);
  });
});

const attempt = (acertou, dificuldade = 'medio') => ({ acertou, dificuldade });

describe('Motor adaptativo determinístico', () => {
  test('bom desempenho sobe um passo a partir da preferência da série', () => {
    const h = [attempt(true), attempt(true)];
    // ano 9 + semente 9 sorteia 'medio'; dois acertos levam a 'dificil'
    expect(Engine.selectDifficulty({ history: h, anoEscolar: 9, semente: 9 })).toBe('dificil');
  });

  test('a série define o ponto de partida, não o histórico antigo', () => {
    // Mesmo com histórico difícil, um aluno do 1º ano não fica preso em difícil:
    // a preferência da série sorteia 'facil' e o bom desempenho soma um passo.
    const h = [attempt(true, 'dificil'), attempt(true, 'dificil'), attempt(true, 'dificil')];
    expect(Engine.selectDifficulty({ history: h, anoEscolar: 3, semente: 2 })).toBe('medio');
  });

  test('todas as séries alcançam as três dificuldades', () => {
    for (const ano of [3, 8, 10]) {
      const vistas = new Set();
      for (let semente = 1; semente <= 120; semente++) {
        vistas.add(Engine.selectDifficulty({ history: [], anoEscolar: ano, semente }));
      }
      expect(vistas.size).toBe(3);
    }
  });

  test('baixa série sorteia mais fácil do que difícil', () => {
    const contar = (ano) => {
      const c = { facil: 0, dificil: 0 };
      for (let semente = 1; semente <= 600; semente++) {
        const d = Engine.selectDifficulty({ history: [], anoEscolar: ano, semente });
        if (c[d] !== undefined) c[d]++;
      }
      return c;
    };
    const fund = contar(3);
    const med = contar(10);
    expect(fund.facil).toBeGreaterThan(fund.dificil); // anos 1-5: fácil domina
    expect(med.dificil).toBeGreaterThan(med.facil);   // médio: difícil domina
  });

  test('baixo desempenho reduz dificuldade e inicia reforço', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 1 }, history: [attempt(false, 'dificil'), attempt(false, 'medio')], anoEscolar: 9, semente: 2 });
    expect(decision.action).toBe('reforco');
    expect(decision.difficulty).toBe('facil'); // preferência 'medio' - 1 pelo erro
  });
  test('erros recorrentes levam a reforço', () => {
    expect(Engine.masteryState({ history: [attempt(true), attempt(false), attempt(false)] }).status).toBe('precisa_reforco');
  });
  test('pré-requisito não dominado tem prioridade', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 2 }, prerequisites: [{ habilidade_id: 1, status_dominio: 'em_desenvolvimento' }] });
    expect(decision.action).toBe('prerequisito');
  });
  test('habilidade dominada permite avanço', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 1 }, history: [attempt(true, 'dificil'), attempt(true, 'dificil'), attempt(true, 'medio'), attempt(true, 'medio')] });
    expect(decision.action).toBe('avancar');
  });
  test('revisão vencida tem prioridade', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 2 }, dueReview: { habilidade_id: 1 } });
    expect(decision.action).toBe('revisao');
  });
  test('o estado reconstruído do histórico preserva a decisão após retornar', () => {
    const input = { skill: { habilidade_id: 3 }, history: [attempt(true), attempt(false), attempt(false)], currentDifficulty: 'medio' };
    expect(Engine.determineNextStep(input)).toEqual(Engine.determineNextStep(JSON.parse(JSON.stringify(input))));
  });
  test('dois alunos podem receber caminhos diferentes com a mesma trilha', () => {
    const alunoComDominio = Engine.determineNextStep({ skill: { habilidade_id: 4 }, history: [attempt(true, 'dificil'), attempt(true, 'dificil'), attempt(true), attempt(true)] });
    const alunoComDificuldade = Engine.determineNextStep({ skill: { habilidade_id: 4 }, history: [attempt(false), attempt(false)] });
    expect(alunoComDominio.action).toBe('avancar');
    expect(alunoComDificuldade.action).toBe('reforco');
  });

  test('habilidade dominada encerra atividade automaticamente', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 1 }, history: [attempt(true, 'dificil'), attempt(true, 'dificil'), attempt(true, 'medio'), attempt(true, 'medio')] });
    expect(decision.action).toBe('avancar');
    expect(decision.endActivity).toBe(true);
  });

  test('atividade não encerra com poucas tentativas', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 1 }, history: [attempt(true), attempt(false)], currentDifficulty: 'facil' });
    expect(decision.endActivity).toBe(false);
  });

  test('normaliza estados legados a canónicos', () => {
    expect(Engine.normalizeStatus('dominado')).toBe('dominada');
    expect(Engine.normalizeStatus('reforco')).toBe('precisa_reforco');
    expect(Engine.normalizeStatus('em_progresso')).toBe('em_desenvolvimento');
    expect(Engine.normalizeStatus('dominada')).toBe('dominada');
    expect(Engine.isMastered('dominado')).toBe(true);
    expect(Engine.isMastered('reforco')).toBe(false);
  });

  test('diagnóstico: >=85% já não cai em em_desenvolvimento', () => {
    expect(Engine.clasificarDiagnostico(92, 3)).toBe('proficiente');
    expect(Engine.clasificarDiagnostico(92, 6)).toBe('dominada');
    expect(Engine.clasificarDiagnostico(60, 4)).toBe('em_desenvolvimento');
    expect(Engine.clasificarDiagnostico(30, 4)).toBe('precisa_reforco');
    expect(Engine.clasificarDiagnostico(0, 0)).toBe('nao_iniciado');
  });

  test('modelo probabilístico: respuestas viejas pesan menos que las recientes', () => {
    const hace40Dias = new Date(Date.now() - 40 * 86400000).toISOString();
    const ahora = new Date().toISOString();
    const estimacion = Engine.estimateProficiency({
      history: [
        { acertou: true, dificuldade: 'medio', data_resposta: hace40Dias },
        { acertou: false, dificuldade: 'dificil', data_resposta: ahora },
        { acertou: false, dificuldade: 'dificil', data_resposta: ahora }
      ]
    });
    expect(estimacion.status).toBe('precisa_reforco');
    expect(estimacion.probDominio).toBeLessThan(0.5);
  });

  test('modelo probabilístico: el tempo de respuesta (chute) reduce la evidencia', () => {
    const est1 = Engine.estimateProficiency({ history: [{ acertou: false, dificuldade: 'medio', tempo_resposta_seg: 1 }, { acertou: false, dificuldade: 'medio', tempo_resposta_seg: 1 }] });
    const est2 = Engine.estimateProficiency({ history: [{ acertou: false, dificuldade: 'medio', tempo_resposta_seg: 20 }, { acertou: false, dificuldade: 'medio', tempo_resposta_seg: 25 }] });
    expect(est1.incerteza).toBeGreaterThan(est2.incerteza);
  });

  test('el riesgo de olvido crece con los días sin practicar', () => {
    const hace45Dias = new Date(Date.now() - 45 * 86400000).toISOString();
    const estimacion = Engine.estimateProficiency({ history: [{ acertou: true, dificuldade: 'facil', data_resposta: hace45Dias }] });
    expect(estimacion.riscoEsquecimento).toBeGreaterThan(0.5);
    expect(estimacion.riscoEsquecimento).toBeLessThanOrEqual(1);
  });

  test('la actividad se cierra por la evidencia de la SESIÓN actual, no por el acumulado', () => {
    expect(Engine.shouldEndActivity({
      history: [{ acertou: false }, { acertou: true }, { acertou: false }],
      sessionHistory: [attempt(true), attempt(true), attempt(true)]
    })).toBe(true);
    expect(Engine.shouldEndActivity({
      history: [attempt(true), attempt(true), attempt(true), attempt(true), attempt(true)],
      sessionHistory: [attempt(true), attempt(false)]
    })).toBe(false);
  });

  test('la revisión pendiente NO interrumpe un objetivo de aprendizaje activo', () => {
    const decision = Engine.determineNextStep({
      skill: { habilidade_id: 2, descricao: 'Frações' },
      history: [attempt(true), attempt(false), attempt(false)],
      dueReview: { habilidade_id: 1, questao_id: 10, atraso_dias: 1 },
      currentDifficulty: 'medio'
    });
    expect(decision.action).not.toBe('revisao');
    expect(decision.action).toBe('reforco');
  });

  test('la revisión URGENTE (vencida >= 3 días) sí tiene prioridad', () => {
    const decision = Engine.determineNextStep({
      skill: { habilidade_id: 2, descricao: 'Frações' },
      history: [attempt(true), attempt(false), attempt(false)],
      dueReview: { habilidade_id: 1, questao_id: 10, atraso_dias: 5 },
      currentDifficulty: 'medio'
    });
    expect(decision.action).toBe('revisao');
    expect(decision.atrasoDias).toBe(5);
  });

  test('la revisión se sirve cuando no hay objetivo de aprendizaje activo', () => {
    const decision = Engine.determineNextStep({
      skill: { habilidade_id: 2 },
      history: [],
      dueReview: { habilidade_id: 1, questao_id: 10, atraso_dias: 0 }
    });
    expect(decision.action).toBe('revisao');
  });

  test('el grafo curricular elige la frontera respetando pre-requisitos y orden', () => {
    const skills = [
      { habilidade_id: 1, status_dominio: 'dominada', ordem: 1 },
      { habilidade_id: 2, status_dominio: 'em_desenvolvimento', ordem: 2 },
      { habilidade_id: 3, status_dominio: 'em_desenvolvimento', ordem: 3 },
      { habilidade_id: 4, status_dominio: 'nao_iniciado', ordem: 4 }
    ];
    const edges = [
      { habilidade_id: 4, prerequisito_id: 3 },
      { habilidade_id: 3, prerequisito_id: 2 }
    ];
    expect(Engine.selectNextObjective({ skills, edges }).skillId).toBe(2);
    const grafo = Engine.grafoCurricular({ skills, edges });
    expect(grafo.frontera.map(s => s.habilidade_id)).toContain(2);
    expect(grafo.bloqueadas.map(s => s.habilidade_id)).toEqual([3, 4]);
  });

  test('si nada está listo, se elige el pre-requisito que bloquea', () => {
    // Ciclo curricular: ninguna habilidad tiene sus pre-requisitos dominados.
    const skills = [
      { habilidade_id: 1, status_dominio: 'nao_iniciado', ordem: 1 },
      { habilidade_id: 2, status_dominio: 'nao_iniciado', ordem: 2 }
    ];
    const edges = [
      { habilidade_id: 1, prerequisito_id: 2 },
      { habilidade_id: 2, prerequisito_id: 1 }
    ];
    const decision = Engine.selectNextObjective({ skills, edges });
    expect(decision.motivo).toBe('habilidade_bloqueada_por_prerequisito');
    expect(decision.skillId).toBe(2);
  });

  test('la escalera de refuerzo sube con errores consecutivos', () => {
    const unError = Engine.planReforco({ history: [attempt(true), attempt(false)] });
    expect(unError.pasos).toContain('feedback_explicativo');
    expect(unError.pasos).not.toContain('ejemplo_resuelto');
    const muchosErrores = Engine.planReforco({ history: [attempt(false), attempt(false), attempt(false), attempt(false)] });
    expect(muchosErrores.pasos).toContain('ejemplo_resuelto');
    expect(muchosErrores.pasos).toContain('verificar_prerequisito');
  });

  test('la revisión espaciada sigue la secuencia pedagógica 1,3,7,14,30', () => {
    expect(Engine.proximaRevisao({ intervaloDias: 0, acertou: true }).intervaloDias).toBe(1);
    expect(Engine.proximaRevisao({ intervaloDias: 1, acertou: true }).intervaloDias).toBe(3);
    expect(Engine.proximaRevisao({ intervaloDias: 3, acertou: true }).intervaloDias).toBe(7);
    expect(Engine.proximaRevisao({ intervaloDias: 14, acertou: true }).intervaloDias).toBe(30);
    expect(Engine.proximaRevisao({ intervaloDias: 7, acertou: false }).intervaloDias).toBe(1);
  });

  test('la confianza del alumno ajusta el intervalo de revisión', () => {
    // Con intervalo actual 7 el próximo base es 14; la confianza lo modula.
    expect(Engine.proximaRevisao({ intervaloDias: 7, acertou: true, confianca: 0.95 }).intervaloDias).toBeGreaterThan(14);
    expect(Engine.proximaRevisao({ intervaloDias: 7, acertou: true, confianca: 0.2 }).intervaloDias).toBeLessThan(14);
    expect(Engine.proximaRevisao({ intervaloDias: 7, acertou: true, confianca: 0.2 }).intervaloDias).toBeGreaterThanOrEqual(1);
  });

  test('la decisión explica por qué se eligió la actividad', () => {
    const decision = Engine.determineNextStep({ skill: { habilidade_id: 2, descricao: 'Frações' }, history: [attempt(false), attempt(false)], currentDifficulty: 'medio' });
    expect(typeof decision.explicacao).toBe('string');
    expect(decision.explicacao.length).toBeGreaterThan(20);
    expect(decision.explicacao).toContain('Frações');
  });
});
