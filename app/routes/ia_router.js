const express = require('express');
const router = express.Router();
const TrailController = require('../controllers/TrailController');
const AlunoModel = require('../models/AlunoModel');
const Solvers = require('../services/ProblemSolverService');

require('dotenv').config();


// 🔎 Identificação de erros HTTP
function getErrorStatus(error) {
  const status = Number(
    error?.status ||
    error?.statusCode ||
    error?.response?.status
  );

  if (Number.isFinite(status) && status > 0) {
    return status;
  }

  const match = String(error?.message || error)
    .match(/\b(429|500|502|503|504)\b/);

  return match ? Number(match[1]) : null;
}

// 🔁 Verifica se o erro permite nova tentativa
function isRetryableError(error) {
  const status = getErrorStatus(error);

  if ([429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  const code = error?.code || error?.cause?.code;

  return error?.name === 'TimeoutError' || [
    'ECONNRESET',
    'ECONNREFUSED',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'ECONNABORTED',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET'
  ].includes(code);
}

// ⏳ Espera progressiva
function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getRetryDelay(attempt) {
  return Math.min(
    2000 * Math.pow(2, attempt - 1) + Math.random() * 1000,
    10000
  );
}

async function generateWithProvider({
  provider,
  url,
  apiKey,
  body,
  getContent
}, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000)
      });

      if (!response.ok) {
        const errorBody = (await response.text()).slice(0, 500);
        const error = new Error(
          `${provider} retornou HTTP ${response.status}: ${errorBody}`
        );
        error.status = response.status;
        throw error;
      }

      const result = await response.json();
      const content = getContent(result);

      if (typeof content !== 'string' || !content.trim()) {
        throw new Error(`${provider} retornou uma resposta vazia`);
      }

      return content;

    } catch (error) {
      if (!isRetryableError(error) || attempt === retries) {
        throw error;
      }

      const waitMs = getRetryDelay(attempt);

      console.warn(
        `[${provider}] Erro ${getErrorStatus(error) || error.code}. ` +
        `Nova tentativa em ${Math.round(waitMs)}ms ` +
        `(${attempt}/${retries})`
      );

      await wait(waitMs);
    }
  }

  throw new Error(`Falha ao gerar conteúdo com ${provider}`);
}

async function generateWithOpenRouter(prompt) {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error('OPENROUTER_API_KEY não definida');
  }

  return generateWithProvider({
    provider: 'OPENROUTER',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    apiKey: process.env.OPENROUTER_API_KEY,
    body: {
      model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
      max_tokens: 8192
    },
    getContent: result => result?.choices?.[0]?.message?.content
  });
}

async function generateWithGroq(prompt) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY não definida');
  }

  return generateWithProvider({
    provider: 'GROQ',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    apiKey: process.env.GROQ_API_KEY,
    body: {
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
      max_tokens: 8192
    },
    getContent: result => result?.choices?.[0]?.message?.content
  });
}

// OpenRouter (Nemotron 3 Ultra) é o provedor principal; Groq é o fallback.
async function generateWithAI(prompt) {
  let openRouterError;

  try {
    return await generateWithOpenRouter(prompt);

  } catch (error) {
    openRouterError = error;
    console.error(
      '[OPENROUTER] Falha após novas tentativas:',
      error.message
    );
  }

  console.warn('[IA] Ativando fallback automático: OpenRouter → Groq');

  try {
    const response = await generateWithGroq(prompt);
    console.log('[IA] Fallback Groq executado com sucesso');
    return response;
  } catch (groqError) {
    console.error('[IA] OpenRouter e Groq falharam:', groqError.message);
    throw new Error(
      `Todos os provedores de IA falharam. ` +
      `OpenRouter: ${openRouterError.message}. ` +
      `Groq: ${groqError.message}`
    );
  }
}


// 🔍 parser robusto

function extractJSON(text) {
  const limpar = (valor) => String(valor || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const sanitizeInvalidEscapes = (valor) => {
    let out = '';
    let emString = false;
    let escape = false;
    for (let i = 0; i < valor.length; i++) {
      const ch = valor[i];
      if (!emString) {
        if (ch === '"') emString = true;
        out += ch;
        continue;
      }
      if (escape) {
        out += ch;
        escape = false;
        continue;
      }
      if (ch === '\\') {
        const next = valor[i + 1];
        if (next === undefined) { out += '\\\\'; continue; }
        if ('"\\/bfnrtu'.includes(next)) {
          out += ch;
          escape = true;
        } else {
          out += '\\\\';
        }
        continue;
      }
      if (ch === '"') emString = false;
      out += ch;
    }
    return out;
  };

  const tentar = (valor) => {
    try { return JSON.parse(valor); } catch { return null; }
  };

  const fechar = (valor) => {
    let candidato = String(valor || '');
    const stack = [];
    let emString = false;
    let escape = false;
    for (const ch of candidato) {
      if (emString) {
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') emString = false;
        continue;
      }
      if (ch === '"') emString = true;
      else if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if (ch === '}' || ch === ']') {
        if (stack.length && stack[stack.length - 1] === ch) stack.pop();
      }
    }
    if (emString) candidato += '"';
    candidato = candidato.replace(/,\s*$/, '');
    candidato = candidato.replace(/,\s*"[^"]*"\s*:\s*"?[^"{}\[\],]*"?\s*$/s, (m) => {
      return /:\s*"[^"]*"$/.test(m) || /:\s*-?\d+(?:\.\d+)?$/.test(m) || /:\s*(?:true|false|null)$/.test(m) || /:\s*[\[{].*[\]}]$/.test(m) ? m : '';
    });
    candidato = candidato.replace(/,\s*"[^"]*"\s*$/s, '');
    candidato = candidato.replace(/,\s*$/, '');
    candidato = candidato.replace(/"([^"]+)"\s*:\s*$/s, '"$1": null');
    candidato = candidato.replace(/,\s*$/, '');
    while (stack.length) candidato += stack.pop();
    return candidato;
  };

  const bruto = limpar(text);
  const candidatosBase = [bruto, sanitizeInvalidEscapes(bruto)];

  for (const base of candidatosBase) {
    const direto = tentar(base);
    if (direto) return direto;
    const inicio = base.indexOf('{');
    const fim = base.lastIndexOf('}');
    if (inicio !== -1 && fim > inicio) {
      const parsed = tentar(base.slice(inicio, fim + 1));
      if (parsed) return parsed;
    }
  }

  for (const base of candidatosBase) {
    const inicio = base.indexOf('{');
    if (inicio === -1) continue;
    let candidato = base.slice(inicio);
    for (let i = 0; i < 300; i++) {
      const fechado = fechar(candidato);
      const reparado = tentar(fechado);
      if (reparado && typeof reparado === 'object' && !Array.isArray(reparado) && Object.keys(reparado).length > 0) return reparado;
      if (reparado && Array.isArray(reparado) && reparado.length > 0) return reparado;
      const trimmed = candidato
        .replace(/\s+$/s, '')
        .replace(/,\s*"[^"]*"\s*:\s*"[^"]*$/s, '')
        .replace(/,\s*"[^"]*"\s*:\s*$/s, '')
        .replace(/,\s*"[^"]*$/s, '')
        .replace(/,\s*$/s, '')
        .replace(/"[^"]*$/s, '')
        .replace(/:\s*$/s, '')
        .replace(/,\s*$/s, '');
      if (trimmed === candidato || trimmed.length < inicio + 2) break;
      candidato = trimmed;
    }
  }

  throw new Error('JSON inválido retornado pela IA');
}

router.post('/generate-exercise', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt é obrigatório' });

    const pNorm = String(prompt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const mQtd = pNorm.match(/\b(\d{1,2})\s+(?:questoes|questao|perguntas|pergunta|exercicios|exercicio)\b/) || pNorm.match(/\b(?:gere|gerar|crie|criar|faca|fazer)\s+(\d{1,2})\b/);
    let qtdPedida = mQtd ? Math.max(1, Math.min(20, parseInt(mQtd[1], 10))) : 10;
    if (/\buma\s+questao\b|\bapenas\s+uma\b|\bexatamente\s+uma\b/.test(pNorm)) qtdPedida = 1;
    const fullPrompt = [
      'Crie um exercício de matemática com base na descrição: "' + prompt + '".',
      '',
      'RETORNE APENAS UM JSON VÁLIDO. Sem markdown, sem explicação, sem exemplo, sem texto antes ou depois.',
      '',
      'REGRAS OBRIGATÓRIAS:',
      '1. Gere exatamente ' + qtdPedida + ' questões.',
      '2. RESOLVA cada questão ANTES de escrever as alternativas e confirme o resultado.',
      '3. O campo "correct" deve ser o número "1","2","3" ou "4" da alternativa que contém a resposta correta.',
      '4. A resposta correta deve aparecer em exatamente UMA das quatro alternativas; as outras três devem ser incorretas.',
      '5. Todas as alternativas devem ser diferentes entre si.',
      '6. Evite arredondamentos: prefira resultado inteiro ou fração exata.',
      '7. Use formato brasileiro de números quando apropriado (ex.: 1.234,56).',
      '8. Escreva matemática legível: use expoentes Unicode (x², x³), espaços ao redor de = + - e sem notação de programação como x^2.',
      '9. NÃO repita o prompt. NÃO repita questões. NÃO escreva regras, comentários ou exemplos.',
      '',
      'FORMATO:',
      '{"title":"Título curto","description":"Uma frase","questions":[{"title":"Enunciado","habilidade":"Habilidade","dificuldade":"facil","options":{"1":"...","2":"...","3":"...","4":"..."},"correct":"1"}]}'
    ].join('\n');

    const extrairPrimeiroJsonValido = (texto) => {
      const s = String(texto || '');
      let start = -1; let depth = 0; let inStr = false; let esc = false;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') { if (depth === 0) start = i; depth++; continue; }
        if (ch === '}') {
          if (depth > 0) depth--;
          if (depth === 0 && start !== -1) {
            const slice = s.slice(start, i + 1);
            try { const obj = JSON.parse(slice); if (obj && typeof obj === 'object') return obj; } catch (_) {}
            start = -1;
          }
        }
      }
      return null;
    };

    const gerarEParsear = async (p) => {
      const raw = await generateWithAI(p);
      console.log('Resposta IA:', raw);
      let json = null;
      try { json = extractJSON(raw); } catch (_) {
        json = extrairPrimeiroJsonValido(raw);
        if (!json) throw _;
      }
      if (json && Array.isArray(json.questions)) json.questions = json.questions.filter(q => q && typeof q === 'object' && !Array.isArray(q));
      return { raw, json };
    };
    let jsonResponse, rawText;
    try { ({ raw: rawText, json: jsonResponse } = await gerarEParsear(fullPrompt)); }
    catch (err) {
      console.warn('[IA][JSON_PARSE_RETRY] primeira resposta inválida:', err.message);
      try { ({ raw: rawText, json: jsonResponse } = await gerarEParsear(fullPrompt + '\n\nATENÇÃO: Sua resposta anterior foi inválida. Retorne APENAS um JSON válido, sem markdown, sem explicações, sem exemplo. Comece com { e termine com }.')); }
      catch (err2) { console.error('[IA][JSON_PARSE_FAILED]', err2.message, '| raw prefix:', String(rawText || '').slice(0, 300)); return res.status(502).json({ error: 'IA retornou JSON inválido', raw: String(rawText || '').slice(0, 2000) }); }
    }

    const filtrarQuestoes = (arr) => (Array.isArray(arr) ? arr : []).filter((q) => {
      if (!q || typeof q !== 'object') return false;
      const hasTitle = String(q.title || q.question || q.text || '').trim().length > 0;
      const options = q.options && typeof q.options === 'object' ? Object.values(q.options).filter(v => String(v ?? '').trim() !== '') : [];
      const hasCorrect = q.correct !== undefined && q.correct !== null && String(q.correct).trim() !== '';
      return hasTitle && options.length >= 2 && hasCorrect;
    });
    if (jsonResponse && Array.isArray(jsonResponse.questions)) jsonResponse.questions = filtrarQuestoes(jsonResponse.questions);

    if (jsonResponse && Array.isArray(jsonResponse.questions) && jsonResponse.questions.length > qtdPedida) {
      jsonResponse.questions = jsonResponse.questions.slice(0, qtdPedida);
    }
    let contagem = Array.isArray(jsonResponse?.questions) ? jsonResponse.questions.length : 0;
    const minimoEsperado = qtdPedida;
    for (let tentativaCompleta = 0; tentativaCompleta < 2 && contagem < minimoEsperado; tentativaCompleta++) {
      console.warn('[IA][INCOMPLETE_RESPONSE] Questões válidas:', contagem, '| esperado:', minimoEsperado, '| solicitando complemento...', '| tentativa:', tentativaCompleta + 1);
      const complementoPrompt = fullPrompt + '\n\nATENÇÃO: A resposta anterior veio inválida/incompleta. Gere novamente APENAS o JSON COMPLETO com exatamente ' + minimoEsperado + ' questões válidas, todas com options e correct. Sem texto fora do JSON.';
      try {
        const { json: jsonComplemento } = await gerarEParsear(complementoPrompt);
        if (Array.isArray(jsonComplemento?.questions)) {
          jsonComplemento.questions = filtrarQuestoes(jsonComplemento.questions).slice(0, qtdPedida);
          if (jsonComplemento.questions.length > contagem) jsonResponse = jsonComplemento;
          contagem = Array.isArray(jsonResponse?.questions) ? jsonResponse.questions.length : 0;
        }
      } catch (e) { console.warn('[IA][INCOMPLETE_RESPONSE_RETRY_FAILED]', e.message); }
    }
    return res.json(jsonResponse);
  } catch (error) {
    console.error('Erro geral:', error.message);
    return res.status(500).json({ error: 'Falha ao gerar exercício', details: error.message });
  }
});

router.post('/generate-problem', async (req, res) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Prompt é obrigatório' });
  }

  try {
    const raw = await generateWithAI(prompt);
    const problem = extractJSON(raw);
    if (!problem || typeof problem !== 'object' || Array.isArray(problem)) {
      return res.status(502).json({ error: 'IA não retornou um problema estruturado' });
    }
    return res.json(problem);
  } catch (error) {
    console.error('[IA][PROBLEM_FAILED]', error.message);
    return res.status(502).json({ error: 'Falha ao gerar problema estruturado' });
  }
});

/**
 * Tutor de texto livre para a TRILHA ADAPTATIVA.
 *
 * Diferente de `/generate-exercise` e `/generate-problem`, aqui a IA devolve
 * apenas TEXTO pedagógico — nenhuma questão, nenhum gabarito. Existe porque os
 * endpoints de tutor em `router.js` (explicação/dica) foram escritos para o
 * fluxo de `atividades`: dependem de `activityStore` e de
 * `tentativas_teste.usou_passe`, dos quais a trilha não dispõe.
 *
 * Quem decide o QUE pedir (dica vs. explicação) é o `TutorIAService`; aqui só
 * executamos o prompt. A conferência de integridade do gabarito
 * (`GabaritoConferenceService`) roda ANTES, no serviço — não geramos texto
 * pedagógico a partir de gabarito falso.
 *
 * @param {{instrucao: string}} req.body Instrução de sistema já montada, com a
 *   política de não-revelação adequada ao recurso pedido.
 */
router.post('/tutor/texto', async (req, res) => {
  try {
    const { instrucao } = req.body;

    if (!instrucao || typeof instrucao !== 'string' || instrucao.trim().length < 20) {
      return res.status(400).json({ error: 'Instrução do tutor é obrigatória.' });
    }

    // `extractJSON` é reaproveitado porque a resposta é envelopada em
    // {"description": "..."} — mesmo contrato dos outros endpoints de IA, para
    // o cliente não precisar de um parser diferente.
    const fullPrompt = `${instrucao.trim()}

FORMATO OBRIGATÓRIO DA RESPOSTA (apenas JSON, sem markdown, sem texto extra):
{
  "description": "texto pedagógico aqui"
}

REGRAS INEGOCIÁVEIS:
1. NÃO crie exercícios, títulos nem listas de alternativas.
2. NÃO escreva nada fora do JSON.
3. Escreva em português do Brasil.`;

    const rawText = await generateWithAI(fullPrompt);
    const jsonResponse = extractJSON(rawText);

    // `description` é a única chave que o cliente consome. Se a IA devolveu
    // outra forma, caímos no texto cru em vez de perder a resposta.
    const texto = typeof jsonResponse?.description === 'string'
      ? jsonResponse.description
      : (typeof rawText === 'string' ? rawText.trim() : '');

    if (!texto) {
      return res.status(502).json({ error: 'IA não retornou texto utilizável' });
    }

    console.log('[IA][TUTOR] texto gerado |', texto.length, 'caracteres');
    return res.json({ description: texto });

  } catch (error) {
    console.error('[IA][TUTOR_FAILED]', error.message);
    return res.status(500).json({ error: 'Falha ao gerar o conteúdo do tutor', details: error.message });
  }
});

router.post('/generate-trail', async (req, res) => {
    try {
      const { testResults, alunoId } = req.body;
  
      if (!testResults && !alunoId) {
        return res.status(400).json({
          error: 'testResults and alunoId are required'
        }),
        res.send('/nivel_escolar');
      }
  
      const aluno = await AlunoModel.findById(alunoId);
      if (!aluno) {
        return res.status(404).json({ error: 'Aluno not found' });
      }
  
      const trailController = new TrailController(aluno);
      const trail = await trailController.generateTrail(testResults);
  
      // Instead of returning JSON, we now render the trilha page
      return res.render('pages/trilha', { trail });
  
    } catch (error) {
      console.error('Error generating trail:', error.message);
      return res.status(500).json({
        error: 'Failed to generate trail',
        details: error.message
      });
    }
  });

module.exports = router;