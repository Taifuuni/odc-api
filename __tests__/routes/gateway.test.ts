import express from 'express';
import request from 'supertest';

// ---- mocks ----
jest.mock('node-fetch', () => jest.fn());
jest.mock('util/lte', () => ({
  getUploadMode: jest.fn(() => 'app'), // Default to APP mode for tests
}));
jest.mock('util/gateway', () => ({
  ...jest.requireActual('util/gateway'),
  gatewayFetch: jest.fn(),
  getUptime: jest.fn(),
}));

import fetch from 'node-fetch';
import { getUptime, gatewayFetch } from 'util/gateway';

import gatewayRouter from 'routes/gateway'; // <-- adjust path
import {
  cleanupOldRequests,
  cleanupOldResponses,
  clearAppProxyTables,
  GatewayHttpResponseRow,
  getResponse,
} from 'sqlite/gateway';
import { DataSource } from 'typeorm';
import { GatewayRequests } from '../../src/entities/entities/GatewayRequests';
import { GatewayResponses } from '../../src/entities/entities/GatewayResponses';
import { FrameKmUploadMode } from 'types/motionModel';

const mockFetch = fetch as jest.Mock;
const mockGetUptime = getUptime as jest.Mock;
const mockGatewayFetch = gatewayFetch as jest.Mock;

// Mock getAppDataSource
const mockDataSource = new DataSource({
  type: 'sqlite',
  database: ':memory:',
  entities: [GatewayRequests, GatewayResponses],
  synchronize: true,
});

jest.mock('sqlite/index', () => ({
  getAppDataSource: () => mockDataSource,
}));

function mockGatewayFetchResponse({
  status = 200,
  body,
  headers = {},
}: {
  status?: number;
  body?: string;
  headers?: Record<string, string>;
}) {
  mockGatewayFetch.mockResolvedValue({
    status,
    headers,
    buffer: async () => {
      if (body === undefined) {
        throw new Error('no body');
      }
      return Buffer.from(body);
    },
  });
}

// ---- helpers ----
function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/', gatewayRouter);
  return app;
}

describe('gateway router', () => {
  let app: express.Express;
  let db: DataSource;

  beforeAll(async () => {
    app = createApp();
    db = await mockDataSource.initialize();
    await db.synchronize(true); // Re-create schema and clear data
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await clearAppProxyTables();
    mockGetUptime.mockReturnValue(0);
  });

  afterAll(async () => {
    if (db && db.isInitialized) {
      await db.destroy();
    }
  });

  describe('POST /submit', () => {
    it('queues request when internet is unhealthy', async () => {
      const res = await request(app)
        .post('/submit')
        .send({
          method: 'GET',
          url: 'https://example.com',
          headers: { Authorization: 'Bearer token' },
        });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Request added to queue');
      expect(typeof res.body.jobId).toBe('number');
    });

    it('returns 429 on too many pending requests', async () => {
      for (let i = 0; i < 5 + 1; i++) {
        await request(app)
          .post('/submit')
          .send({
            method: 'GET',
            url: 'https://example.com',
            headers: { Authorization: 'Bearer token' },
          });
      }

      const res = await request(app)
        .post('/submit')
        .send({
          method: 'GET',
          url: 'https://example.com',
          headers: { Authorization: 'Bearer token' },
        });

      expect(res.status).toBe(429);
      expect(res.body.error).toBe(
        'Too many pending requests. Please try again later.',
      );
    });

    it('returns 400 on invalid submit payload', async () => {
      const res = await request(app).post('/submit').send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid request format');
    });
  });

  describe('GET /pending', () => {
    it('returns queued requests', async () => {
      await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://queued.example',
        headers: {},
      });

      const res = await request(app).get('/pending');

      expect(res.status).toBe(200);
      expect(res.body.requestQueueLength).toBe(1);
      expect(res.body.requestQueue[0]).toMatchObject({
        method: 'GET',
        url: 'https://queued.example',
      });
    });
  });

  describe('POST /proxyResponse', () => {
    it('adds response and removes request from queue', async () => {
      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://proxy.example',
        headers: {},
      });

      const jobId = submitRes.body.jobId;

      const body = Buffer.from('proxy response').toString('base64');

      const res = await request(app)
        .post('/proxyResponse')
        .send({
          status: 200,
          statusText: 'OK',
          headers: JSON.stringify({ 'content-type': 'text/plain' }),
          body,
          url: 'https://proxy.example',
          jobId,
        });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Response added to queue');

      // associated request should have been deleted
      const res2 = await request(app).get(`/pending/${jobId}`);
      expect(res2.status).toBe(404);
    });

    it('returns 400 for invalid proxy response', async () => {
      const res = await request(app).post('/proxyResponse').send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid response format');
    });
  });

  describe('GET /status/:jobId', () => {
    it('returns 202 while job is still processing', async () => {
      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://status.example',
        headers: {},
      });

      const jobId = submitRes.body.jobId;

      const res = await request(app).get(`/status/${jobId}`);

      expect(res.status).toBe(202);
      expect(res.body.message).toBe('Job is still processing');
    });

    it('returns completed response', async () => {
      mockFetch.mockResolvedValue({
        status: 200,
        statusText: 'OK',
        headers: {
          entries: () => [],
        },
        text: async () => 'done',
      });

      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://complete.example',
        headers: {},
      });

      const jobId = submitRes.body.jobId;

      const proxyRes = await request(app)
        .post('/proxyResponse')
        .send({
          status: 200,
          statusText: 'OK',
          headers: JSON.stringify({ 'content-type': 'text/plain' }),
          body: Buffer.from('done').toString('base64'),
          url: 'https://complete.example',
          jobId,
        });

      expect(proxyRes.status).toBe(200);

      const res = await request(app).get(`/status/${jobId}`);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(200);
      console.log('Response body:', res.body.body);
      expect(Buffer.from(res.body.body, 'base64').toString('utf-8')).toBe(
        'done',
      );
    });

    it('returns 404 for unknown job', async () => {
      const res = await request(app).get('/status/123456');
      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /status/:jobId', () => {
    it('deletes stored response', async () => {
      mockFetch.mockResolvedValue({
        status: 200,
        statusText: 'OK',
        headers: {
          entries: () => [],
        },
      });

      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://delete-response.example',
        headers: {},
      });

      expect(submitRes.status).toBe(200);
      expect(submitRes.body).toBeDefined();
      expect(submitRes.body.jobId).toBeDefined();
      const jobId = submitRes.body.jobId;

      // send a proxyResponse
      const proxyResponseRes = await request(app)
        .post('/proxyResponse')
        .send({
          status: 200,
          statusText: 'OK',
          headers: JSON.stringify({ 'content-type': 'text/plain' }),
          body: Buffer.from('response').toString('base64'),
          url: 'https://delete-response.example',
          jobId,
        });
      expect(proxyResponseRes.status).toBe(200);

      const deleteRes = await request(app).delete(`/status/${jobId}`);
      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.message).toBe('Job deleted successfully');
    });
  });

  describe('double delete edge cases', () => {
    it('DELETE /status/:jobId twice returns 404 second time', async () => {
      mockFetch.mockResolvedValue({
        status: 200,
        statusText: 'OK',
        headers: { entries: () => [] },
        body: Buffer.from('done').toString('base64'),
      });

      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://double-delete-status.example',
        headers: {},
      });

      const jobId = submitRes.body.jobId;

      await request(app).delete(`/status/${jobId}`);

      const secondDelete = await request(app).delete(`/status/${jobId}`);
      expect(secondDelete.status).toBe(404);
    });
  });

  describe('body encoding edge cases', () => {
    it('accepts empty body on /submit', async () => {
      const res = await request(app).post('/submit').send({
        method: 'POST',
        url: 'https://empty-body.example',
        headers: {},
        body: '',
      });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Request added to queue');
    });

    it('handles base64 body round-trip through proxyResponse', async () => {
      const submitRes = await request(app)
        .post('/submit')
        .send({
          method: 'POST',
          url: 'https://roundtrip.example',
          headers: {},
          body: Buffer.from('hello 🌍').toString('base64'),
        });

      const jobId = submitRes.body.jobId;

      const proxyBody = Buffer.from('response 🌍').toString('base64');

      await request(app)
        .post('/proxyResponse')
        .send({
          status: 201,
          statusText: 'Created',
          headers: JSON.stringify({ 'content-type': 'text/plain' }),
          body: proxyBody,
          url: 'https://roundtrip.example',
          jobId,
        });

      const statusRes = await request(app).get(`/status/${jobId}`);

      expect(statusRes.status).toBe(200);
      expect(Buffer.from(statusRes.body.body, 'base64').toString('utf-8')).toBe(
        'response 🌍',
      );
    });
  });

  describe('queue / response consistency', () => {
    it('GET /status returns 404 when request was deleted and no response exists', async () => {
      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://orphan.example',
        headers: {},
      });

      const jobId = submitRes.body.jobId;

      await clearAppProxyTables();

      const res = await request(app).get(`/status/${jobId}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Job not found');
    });

    it('proxyResponse removes job from pending queue', async () => {
      const submitRes = await request(app).post('/submit').send({
        method: 'GET',
        url: 'https://cleanup.example',
        headers: {},
      });

      const jobId = submitRes.body.jobId;

      await request(app)
        .post('/proxyResponse')
        .send({
          status: 200,
          statusText: 'OK',
          headers: JSON.stringify({}),
          body: Buffer.from('ok').toString('base64'),
          url: 'https://cleanup.example',
          jobId,
        });

      const pending = await request(app).get('/pending');

      expect(pending.body.requestQueueLength).toBe(0);
    });
  });

  describe('cleanup behavior', () => {
    beforeEach(() => {
      mockGetUptime.mockClear();
    });

    it('old queued responses should be removed', async () => {
      mockGetUptime.mockReturnValueOnce(0);

      const jobId = 1234;

      const proxyResponse = await request(app)
        .post('/proxyResponse')
        .send({
          status: 200,
          statusText: 'OK',
          headers: JSON.stringify({ 'content-type': 'text/plain' }),
          body: 'abcd',
          url: 'https://proxy.example',
          jobId,
        });
      expect(proxyResponse.status).toBe(200);

      const gwr: GatewayHttpResponseRow | null = await getResponse(jobId);
      expect(gwr?.timestamp).toBe(0);

      const resBeforeCleanup = await request(app).get(`/status/${jobId}`);
      expect(resBeforeCleanup.status).toBe(200);

      await cleanupOldResponses(30, 31);
      const resAfterCleanup = await request(app).get(`/status/${jobId}`);
      expect(resAfterCleanup.status).toBe(404);
    });
  });

  // /forward route for mitmproxy

  describe('POST /forward (gatewayFetch)', () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('forwards a GET request', async () => {
      mockGatewayFetchResponse({
        status: 200,
        body: 'ok',
        headers: { 'x-test': '1' },
      });

      const res = await request(app)
        .post('/forward')
        .send({
          url: 'https://example.com',
          method: 'GET',
          headers: { Authorization: 'Bearer token' },
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(200);
      expect(res.body.headers['x-test']).toBe('1');
      expect(Buffer.from(res.body.body, 'base64').toString()).toBe('ok');

      expect(mockGatewayFetch).toHaveBeenCalledWith(
        expect.any(String), // PROXY_URL
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const sentPayload = JSON.parse(mockGatewayFetch.mock.calls[0][1].body);

      expect(sentPayload).toMatchObject({
        url: 'https://example.com',
        method: 'GET',
        headers: { Authorization: 'Bearer token' },
      });
    });

    it('forwards a POST request with body', async () => {
      mockGatewayFetchResponse({
        status: 201,
        body: 'created',
      });

      const res = await request(app)
        .post('/forward')
        .send({
          url: 'https://example.com',
          method: 'POST',
          headers: {},
          body: Buffer.from('hello'),
        });

      expect(res.status).toBe(200);

      const sentPayload = JSON.parse(mockGatewayFetch.mock.calls[0][1].body);

      expect(Buffer.from(sentPayload.body, 'base64').toString('utf-8')).toBe(
        'hello',
      );
    });

    it('forwards a PUT request', async () => {
      mockGatewayFetchResponse({ status: 204 });

      const res = await request(app).post('/forward').send({
        url: 'https://example.com',
        method: 'PUT',
        headers: {},
      });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(204);
      expect(res.body.body).toBeUndefined();
    });
  });

  describe('POST /forward validation (gatewayFetch)', () => {
    it('returns 400 when url is missing', async () => {
      const res = await request(app).post('/forward').send({
        method: 'GET',
      });

      expect(res.status).toBe(400);
      expect(res.body.body).toBe(
        Buffer.from('url or method missing').toString('base64'),
      );
      expect(mockGatewayFetch).not.toHaveBeenCalled();
    });

    it('returns 500 when gatewayFetch throws', async () => {
      mockGatewayFetch.mockRejectedValue(new Error('proxy down'));

      const res = await request(app).post('/forward').send({
        url: 'https://example.com',
        method: 'GET',
      });

      expect(res.status).toBe(500);
      expect(res.body.body).toBe(
        Buffer.from('forward failed').toString('base64'),
      );
    });

    it('handles response without body buffer', async () => {
      mockGatewayFetch.mockResolvedValue({
        status: 200,
        headers: {},
        buffer: async () => {
          throw new Error('no body');
        },
      });

      const res = await request(app).post('/forward').send({
        url: 'https://example.com',
        method: 'GET',
      });

      expect(res.status).toBe(200);
      expect(res.body.body).toBeUndefined();
    });
  });
});
