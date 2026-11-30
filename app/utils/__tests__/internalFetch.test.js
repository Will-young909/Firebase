'use strict';

const https = require('https');
const { postJson, getBaseUrl } = require('../internalFetch');

jest.mock('http');
jest.mock('https');

describe('internalFetch', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  describe('getBaseUrl', () => {
    test('usa http e APP_PORT por padrão, ignorando a URL pública', () => {
      process.env.APP_PORT = '4000';
      delete process.env.APP_SCHEME;
      process.env.SITE_URL = 'https://localhost:4000';
      expect(getBaseUrl()).toBe('http://localhost:4000');
    });

    test('respeita APP_SCHEME=http', () => {
      process.env.APP_PORT = '4000';
      process.env.APP_SCHEME = 'http';
      expect(getBaseUrl()).toBe('http://localhost:4000');
    });

    test('respeita APP_SCHEME=https', () => {
      process.env.APP_PORT = '4000';
      process.env.APP_SCHEME = 'https';
      expect(getBaseUrl()).toBe('https://localhost:4000');
    });

    test('cai para a porta 3000 quando APP_PORT não existe', () => {
      delete process.env.APP_PORT;
      delete process.env.APP_SCHEME;
      delete process.env.SITE_URL;
      expect(getBaseUrl()).toBe('http://localhost:3000');
    });
  });

  describe('postJson com https', () => {
    /** Cria um duplexo de resposta que acumula dados e dispara 'end' sob demanda. */
    function createResponse(statusCode, body) {
      const listeners = {};
      return {
        statusCode,
        setEncoding: jest.fn(),
        on: jest.fn((event, cb) => { listeners[event] = cb; }),
        push: () => { if (body) listeners.data(body); },
        finish: () => listeners.end()
      };
    }

    /**
     * Simula `https.request(opts, cb)`: entrega a resposta ao callback (como faria
     * o módulo nativo quando o servidor responde) e devolve o request, que só
     * emite os dados quando `end()` é chamado.
     */
    function setupRequest(response) {
      const req = {
        on: jest.fn(),
        setTimeout: jest.fn(),
        write: jest.fn(),
        end: jest.fn(() => {
          if (response) { response.push(); response.finish(); }
        }),
        destroy: jest.fn()
      };
      https.request.mockImplementation((_opts, cb) => {
        if (response) cb(response);
        return req;
      });
      return req;
    }

    beforeEach(() => {
      process.env.APP_SCHEME = 'https';
    });

    test('desativa a verificação do certificado apenas na requisição (loopback)', async () => {
      setupRequest(createResponse(200, '{"ok":true}'));

      const result = await postJson('/ia/generate-exercise', { prompt: 'teste' });

      expect(https.request).toHaveBeenCalledTimes(1);
      const opts = https.request.mock.calls[0][0];
      expect(opts.hostname).toBe('localhost');
      expect(opts.port).toBe('3000');
      expect(opts.path).toBe('/ia/generate-exercise');
      expect(opts.method).toBe('POST');
      expect(opts.rejectUnauthorized).toBe(false);
      expect(result.ok).toBe(true);
      expect(result.status).toBe(200);
      await expect(result.json()).resolves.toEqual({ ok: true });
    });

    test('não altera a validação de TLS do processo inteiro', async () => {
      delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      setupRequest(createResponse(200, '{}'));
      await postJson('/x', {});
      expect(process.env.NODE_TLS_REJECT_UNAUTHORIZED).toBeUndefined();
    });

    test('reporta ok=false para status de erro e devolve o texto', async () => {
      setupRequest(createResponse(500, 'erro interno'));
      const result = await postJson('/x', {});
      expect(result.ok).toBe(false);
      expect(result.status).toBe(500);
      await expect(result.text()).resolves.toBe('erro interno');
    });

    test('propaga erro de conexão preservando a causa', async () => {
      const req = setupRequest(null);
      const pending = postJson('/x', {});
      const err = new Error('socket hang up');
      err.code = 'ECONNRESET';
      req.on.mock.calls.find(([event]) => event === 'error')[1](err);
      await expect(pending).rejects.toBe(err);
    });

    test('envia o corpo como JSON com Content-Length', async () => {
      const req = setupRequest(createResponse(200, '{}'));
      await postJson('/ia/generate-exercise', { prompt: 'olá' });
      const opts = https.request.mock.calls[0][0];
      expect(opts.headers['Content-Type']).toBe('application/json');
      expect(opts.headers['Content-Length']).toBe(Buffer.byteLength(JSON.stringify({ prompt: 'olá' })));
      expect(req.write).toHaveBeenCalledWith(JSON.stringify({ prompt: 'olá' }));
    });

    test('usa http sem rejectUnauthorized quando APP_SCHEME=http', async () => {
      process.env.APP_SCHEME = 'http';
      const http = require('http');
      http.request.mockImplementation((_opts, cb) => {
        const res = createResponse(200, '{}');
        cb(res);
        return {
          on: jest.fn(),
          setTimeout: jest.fn(),
          write: jest.fn(),
          end: jest.fn(() => { res.push(); res.finish(); }),
          destroy: jest.fn()
        };
      });

      await postJson('/x', {});

      expect(http.request).toHaveBeenCalledTimes(1);
      const opts = http.request.mock.calls[0][0];
      expect(opts.rejectUnauthorized).toBeUndefined();
      expect(https.request).not.toHaveBeenCalled();
    });
  });
});
