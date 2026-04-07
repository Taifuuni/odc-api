import express from 'express';
import request from 'supertest';
import { initializeDataSource, getAppDataSource } from 'sqlite';
import { Embeddings } from '../../src/entities/entities/Embeddings';
import embeddingsRouter from 'routes/embeddings';

const TIMESTAMP_1 = 946000000000;
const TIMESTAMP_2 = 947000000000;
const TIMESTAMP_3 = 948000000000;
const TIMESTAMP_4 = 949000000000;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/embeddings', embeddingsRouter);
  return app;
}

async function insertRow(
  overrides: Partial<{
    modelName: string;
    modelVersion: string;
    imageName: string;
    embeddings: string;
    classification: string;
    timestamp: number;
    lat: number;
    lon: number;
  }> = {},
) {
  const repo = getAppDataSource().getRepository(Embeddings);
  const row = repo.create({
    modelName: 'test-model',
    modelVersion: '1.0',
    imageName: 'frame.jpg',
    embeddings: JSON.stringify([0.1, 0.2]),
    classification: 'stop_sign',
    timestamp: TIMESTAMP_1,
    lat: 37.889,
    lon: -122.093,
    ...overrides,
  });
  return repo.save(row);
}

describe('GET /embeddings', () => {
  let app: express.Express;

  beforeEach(async () => {
    // Fresh in-memory DB for each test; synchronize creates the schema
    await initializeDataSource(':memory:', true, false);
    app = createApp();
  });

  it('returns empty array when there are no rows', async () => {
    const res = await request(app).get('/embeddings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns all rows when no since/until provided', async () => {
    await insertRow({ timestamp: TIMESTAMP_1 });
    await insertRow({ timestamp: TIMESTAMP_2 });
    await insertRow({ timestamp: TIMESTAMP_3 });

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_2);
    expect(res.body[2].timestamp_ms).toBe(TIMESTAMP_3);
  });

  it('returns results sorted ascending by timestamp', async () => {
    // Insert out of order
    await insertRow({ timestamp: TIMESTAMP_3 });
    await insertRow({ timestamp: TIMESTAMP_1 });
    await insertRow({ timestamp: TIMESTAMP_2 });

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(
      res.body.map((r: { timestamp_ms: number }) => r.timestamp_ms),
    ).toEqual([TIMESTAMP_1, TIMESTAMP_2, TIMESTAMP_3]);
  });

  it('filters by since (inclusive)', async () => {
    await insertRow({ timestamp: TIMESTAMP_1 });
    await insertRow({ timestamp: TIMESTAMP_2 });
    await insertRow({ timestamp: TIMESTAMP_3 });

    const res = await request(app).get(`/embeddings?since=${TIMESTAMP_2}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_2);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_3);
  });

  it('filters by until (inclusive)', async () => {
    await insertRow({ timestamp: TIMESTAMP_1 });
    await insertRow({ timestamp: TIMESTAMP_2 });
    await insertRow({ timestamp: TIMESTAMP_3 });

    const res = await request(app).get(`/embeddings?until=${TIMESTAMP_2}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_2);
  });

  it('filters by both since and until', async () => {
    await insertRow({ timestamp: TIMESTAMP_1 });
    await insertRow({ timestamp: TIMESTAMP_2 });
    await insertRow({ timestamp: TIMESTAMP_3 });
    await insertRow({ timestamp: TIMESTAMP_4 });

    const res = await request(app).get(
      `/embeddings?since=${TIMESTAMP_2}&until=${TIMESTAMP_3}`,
    );

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_2);
    expect(res.body[1].timestamp_ms).toBe(TIMESTAMP_3);
  });

  it('maps fields correctly', async () => {
    await insertRow({
      modelName: 'my-model',
      modelVersion: '2.0',
      imageName: 'img_001.jpg',
      embeddings: JSON.stringify([1.0, 2.0]),
      classification: 'yield_sign',
      timestamp: TIMESTAMP_1,
      lat: 37.5,
      lon: -122.1,
    });

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({
      model_name: 'my-model',
      model_version: '2.0',
      image_name: 'img_001.jpg',
      embeddings: [1.0, 2.0],
      classification: 'yield_sign',
      timestamp_ms: TIMESTAMP_1,
      lat: 37.5,
      lon: -122.1,
    });
  });

  it('handles null fields gracefully', async () => {
    await insertRow({ modelName: undefined, lat: undefined, lon: undefined });

    const res = await request(app).get('/embeddings');

    expect(res.status).toBe(200);
    expect(res.body[0].model_name).toBeNull();
    expect(res.body[0].lat).toBeNull();
    expect(res.body[0].lon).toBeNull();
  });

  it('defaults since to 0 on parse error (returns all rows)', async () => {
    await insertRow({ timestamp: TIMESTAMP_1 });

    const res = await request(app).get('/embeddings?since=abc');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
  });

  it('defaults until to Infinity on parse error (returns all rows)', async () => {
    await insertRow({ timestamp: TIMESTAMP_1 });

    const res = await request(app).get('/embeddings?until=abc');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].timestamp_ms).toBe(TIMESTAMP_1);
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

  it('returns 400 when since is later than until', async () => {
    const res = await request(app).get(
      `/embeddings?since=${TIMESTAMP_3}&until=${TIMESTAMP_2}`,
    );
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/since.*until/i);
  });
});
