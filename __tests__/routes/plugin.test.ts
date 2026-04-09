import express from 'express';
import request from 'supertest';

// ---- mocks ----
jest.mock('util/api', () => ({
  callHmApiWithGateway: jest.fn(),
}));

jest.mock('sqlite/config', () => ({
  getConfig: jest.fn(),
  setConfig: jest.fn(),
}));

jest.mock('sqlite/plugins', () => ({
  getPluginState: jest.fn(),
  setPluginState: jest.fn(),
  PluginState: { ENABLED: 'enabled', DISABLED: 'disabled' },
}));

jest.mock('util/instrumentation', () => ({
  Instrumentation: { add: jest.fn() },
}));

jest.mock('util/gnssAuth', () => ({
  clearGnssAuth: jest.fn(),
}));

jest.mock('config/bee', () => ({
  BEEKEEPER_PLUGIN: 'beekeeper',
}));

import { callHmApiWithGateway } from 'util/api';
import pluginRouter from 'routes/plugin';

const mockCallHmApiWithGateway = callHmApiWithGateway as jest.Mock;

// ---- helpers ----
function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/', pluginRouter);
  return app;
}

describe('plugin router', () => {
  let app: express.Express;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /secrets/:pluginName', () => {
    it('returns encrypted secrets on success', async () => {
      mockCallHmApiWithGateway.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          _id: 'plugin-123',
          encrypted_secrets: 'enc-data',
        }),
      });

      const res = await request(app).get('/secrets/my-plugin');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        _id: 'plugin-123',
        encrypted_secrets: 'enc-data',
      });
      expect(mockCallHmApiWithGateway).toHaveBeenCalledWith(
        '/plugins/my-plugin/secrets',
        { method: 'GET' },
        true,
      );
    });

    it('returns upstream error status on non-ok response', async () => {
      mockCallHmApiWithGateway.mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      });

      const res = await request(app).get('/secrets/my-plugin');

      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Upstream API error: 500');
    });

    it('returns 404 when secrets are missing from response', async () => {
      mockCallHmApiWithGateway.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({}),
      });

      const res = await request(app).get('/secrets/my-plugin');

      expect(res.status).toBe(404);
      expect(res.body.error).toContain('no encrypted secrets');
    });

    it('returns 400 for invalid plugin name', async () => {
      const res = await request(app).get('/secrets/bad%20name!');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid pluginName');
      expect(mockCallHmApiWithGateway).not.toHaveBeenCalled();
    });

    it('returns 502 when upstream call throws', async () => {
      mockCallHmApiWithGateway.mockRejectedValue(new Error('network error'));

      const res = await request(app).get('/secrets/my-plugin');

      expect(res.status).toBe(502);
      expect(res.body.error).toBe(
        'Failed to fetch plugin secrets from upstream',
      );
    });
  });

  describe('POST /video-events/:pluginName', () => {
    it('forwards video event and returns upstream response', async () => {
      mockCallHmApiWithGateway.mockResolvedValue({
        status: 200,
        json: async () => ({ status: 'ok' }),
      });

      const res = await request(app)
        .post('/video-events/my-plugin')
        .send({ event: 'start', timestamp: 123 });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
      expect(mockCallHmApiWithGateway).toHaveBeenCalledWith(
        '/plugins/my-plugin/video-events',
        {
          method: 'POST',
          body: JSON.stringify({ event: 'start', timestamp: 123 }),
          headers: { 'Content-Type': 'application/json' },
        },
        true,
      );
    });

    it('returns 400 for invalid plugin name', async () => {
      const res = await request(app)
        .post('/video-events/bad name!')
        .send({ event: 'start' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid pluginName');
      expect(mockCallHmApiWithGateway).not.toHaveBeenCalled();
    });

    it('returns 400 for array body', async () => {
      const res = await request(app)
        .post('/video-events/my-plugin')
        .send([1, 2, 3]);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Request body must be a JSON object');
    });

    it('returns 502 when upstream call throws', async () => {
      mockCallHmApiWithGateway.mockRejectedValue(new Error('network error'));

      const res = await request(app)
        .post('/video-events/my-plugin')
        .send({ event: 'start' });

      expect(res.status).toBe(502);
      expect(res.body.error).toBe('Failed to forward video event to upstream');
    });

    it('handles response with non-json body', async () => {
      mockCallHmApiWithGateway.mockResolvedValue({
        status: 200,
        statusText: 'OK',
        json: async () => {
          throw new Error('not json');
        },
      });

      const res = await request(app)
        .post('/video-events/my-plugin')
        .send({ event: 'start' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('OK');
    });
  });
});
