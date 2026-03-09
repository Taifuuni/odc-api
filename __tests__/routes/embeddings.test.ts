import express from 'express';
import request from 'supertest';

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs') as typeof import('fs');
  return {
    ...actualFs,
    existsSync: jest.fn(() => true),
    readdirSync: jest.fn(() => []),
    readFileSync: jest.fn(),
  };
});

const FILE_1 = '946000000000_37.88949734255468_-122.09337339296127.json';
const FILE_2 = '947000000000_37.88957114022794_-122.09340294135745.json';
const FILE_3 = '948000000000_37.8896460527251_-122.09343106609492.json';
const TIMESTAMP_1 = 946000000000;
const TIMESTAMP_2 = 947000000000;
const TIMESTAMP_3 = 948000000000;

import embeddingsRouter from 'routes/embeddings';

const mockExistsSync = require('fs').existsSync as jest.Mock;
const mockReaddirSync = require('fs').readdirSync as jest.Mock;
const mockReadFileSync = require('fs').readFileSync as jest.Mock;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/embeddings', embeddingsRouter);
  return app;
}

describe('GET /embeddings', () => {
  let app: express.Express;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync.mockReturnValue([]);
  });

  it('returns empty array when cache dir does not exist', async () => {
    mockExistsSync.mockReturnValue(false);

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns empty array when directory is empty', async () => {
    mockReaddirSync.mockReturnValue([]);

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('ignores non-JSON files', async () => {
    mockReaddirSync.mockReturnValue(['1000_data.txt', '2000_data.bin']);

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(mockReadFileSync).not.toHaveBeenCalled();
  });

  it('ignores JSON files with no leading timestamp', async () => {
    mockReaddirSync.mockReturnValue(['no_timestamp.json', '_bad.json']);

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns all matching JSON files when no since/until provided', async () => {
    mockReaddirSync.mockReturnValue([FILE_1, FILE_2, FILE_3]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify({ x: 1 }))
      .mockReturnValueOnce(JSON.stringify({ x: 2 }))
      .mockReturnValueOnce(JSON.stringify({ x: 3 }));

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body[0]).toEqual({
      filename: FILE_1,
      timestamp_ms: TIMESTAMP_1,
      data: { x: 1 },
    });
    expect(res.body[1]).toEqual({
      filename: FILE_2,
      timestamp_ms: TIMESTAMP_2,
      data: { x: 2 },
    });
    expect(res.body[2]).toEqual({
      filename: FILE_3,
      timestamp_ms: TIMESTAMP_3,
      data: { x: 3 },
    });
  });

  it('filters by since (inclusive)', async () => {
    mockReaddirSync.mockReturnValue([FILE_1, FILE_2, FILE_3]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify({ x: 2 }))
      .mockReturnValueOnce(JSON.stringify({ x: 3 }));

    const res = await request(app).get(`/embeddings?since=${TIMESTAMP_2}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_2);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_3);
  });

  it('filters by until (inclusive)', async () => {
    mockReaddirSync.mockReturnValue([FILE_1, FILE_2, FILE_3]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify({ x: 1 }))
      .mockReturnValueOnce(JSON.stringify({ x: 2 }));

    const res = await request(app).get(`/embeddings?until=${TIMESTAMP_2}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_2);
  });

  it('filters by both since and until', async () => {
    mockReaddirSync.mockReturnValue([FILE_1, FILE_2, FILE_3]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify({ x: 2 }))
      .mockReturnValueOnce(JSON.stringify({ x: 3 }));

    const res = await request(app).get(
      `/embeddings?since=${TIMESTAMP_2}&until=${TIMESTAMP_3}`,
    );

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_2);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_3);
  });

  it('returns results sorted ascending by timestamp', async () => {
    // readdirSync may return files in any order
    mockReaddirSync.mockReturnValue([FILE_1, FILE_2, FILE_3]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify({ x: 3 }))
      .mockReturnValueOnce(JSON.stringify({ x: 1 }))
      .mockReturnValueOnce(JSON.stringify({ x: 2 }));

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(
      res.body.map((r: { timestamp_ms: number }) => r.timestamp_ms),
    ).toEqual([TIMESTAMP_1, TIMESTAMP_2, TIMESTAMP_3]);
  });

  it('skips files that cannot be parsed', async () => {
    mockReaddirSync.mockReturnValue([FILE_1, FILE_2]);
    mockReadFileSync
      .mockReturnValueOnce('NOT VALID JSON }{')
      .mockReturnValueOnce(JSON.stringify({ x: 2 }));

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_2);
  });

  it('returns 400 for negative since param', async () => {
    const res = await request(app).get('/embeddings?since=-1');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/since/i);
  });

  it('returns 400 for negative until param', async () => {
    const res = await request(app).get('/embeddings?until=-1');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/until/i);
  });

  it('defaults to 0 for since param on parse errors', async () => {
    mockReaddirSync.mockReturnValue([FILE_1]);
    mockReadFileSync.mockReturnValue('{}');

    const res = await request(app).get('/embeddings?since=abc');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
  });

  it('defaults to Infinity for until param on parse errors', async () => {
    mockReaddirSync.mockReturnValue([FILE_1]);
    mockReadFileSync.mockReturnValue('{}');

    const res = await request(app).get('/embeddings?until=abc');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
  });

  it('returns 400 when since is a later time than until', async () => {
    const res = await request(app).get(
      `/embeddings?since=${TIMESTAMP_3}&until=${TIMESTAMP_2}`,
    );
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/since.*until/i);
  });

  it('returns 500 when readdirSync throws', async () => {
    mockReaddirSync.mockImplementation(() => {
      throw new Error('disk error');
    });

    const res = await request(app).get('/embeddings');
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Failed to read embeddings cache.');
  });
});
