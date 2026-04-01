import express from 'express';
import request from 'supertest';

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: jest.fn(),
  unlinkSync: jest.fn(),
}));

jest.mock('util/index', () => ({
  ...jest.requireActual('util/index'),
  getHash: jest.fn(),
}));

import { existsSync } from 'fs';
import { getHash } from 'util/index';

import gatewayVideoRouter from 'routes/gatewayVideo';
import { DataSource } from 'typeorm';
import { GatewayVideo } from '../../src/entities/entities/GatewayVideo';

const mockExistsSync = existsSync as jest.Mock;
const mockGetHash = getHash as jest.Mock;

const mockDataSource = new DataSource({
  type: 'sqlite',
  database: ':memory:',
  entities: [GatewayVideo],
  synchronize: true,
});

jest.mock('sqlite/index', () => ({
  getAppDataSource: () => mockDataSource,
}));

function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/', gatewayVideoRouter);
  return app;
}

describe('gatewayVideo router', () => {
  let app: express.Express;
  let db: DataSource;

  beforeAll(async () => {
    app = createApp();
    db = await mockDataSource.initialize();
    await db.synchronize(true);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await db.getRepository(GatewayVideo).clear();
    mockExistsSync.mockReturnValue(true);
    mockGetHash.mockResolvedValue('abc123hash');
  });

  afterAll(async () => {
    if (db && db.isInitialized) {
      await db.destroy();
    }
  });

  describe('POST /add', () => {
    it('adds a new video entry', async () => {
      const res = await request(app).post('/add').send({
        name: 'test-video',
        uploadUrl: 'https://upload.example.com/video',
        filePath: '/tmp/video.mp4',
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        name: 'test-video',
        uploadUrl: 'https://upload.example.com/video',
        filePath: '/tmp/video.mp4',
        fileHash: 'abc123hash',
        status: 'pending',
      });
      expect(res.body.id).toBeDefined();
      expect(mockGetHash).toHaveBeenCalledWith('/tmp/video.mp4');
    });

    it('returns existing entry for duplicate name+uploadUrl+filePath', async () => {
      const first = await request(app).post('/add').send({
        name: 'dup-video',
        uploadUrl: 'https://upload.example.com/dup',
        filePath: '/tmp/dup.mp4',
      });

      const second = await request(app).post('/add').send({
        name: 'dup-video',
        uploadUrl: 'https://upload.example.com/dup',
        filePath: '/tmp/dup.mp4',
      });

      expect(second.status).toBe(200);
      expect(second.body.id).toBe(first.body.id);
    });

    it('returns 400 when name is missing', async () => {
      const res = await request(app).post('/add').send({
        uploadUrl: 'https://upload.example.com/video',
        filePath: '/tmp/video.mp4',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('name, uploadUrl, and filePath are required');
    });

    it('returns 400 when uploadUrl is missing', async () => {
      const res = await request(app).post('/add').send({
        name: 'test-video',
        filePath: '/tmp/video.mp4',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('name, uploadUrl, and filePath are required');
    });

    it('returns 400 when filePath is missing', async () => {
      const res = await request(app).post('/add').send({
        name: 'test-video',
        uploadUrl: 'https://upload.example.com/video',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('name, uploadUrl, and filePath are required');
    });

    it('returns 400 when file does not exist', async () => {
      mockExistsSync.mockReturnValue(false);

      const res = await request(app).post('/add').send({
        name: 'test-video',
        uploadUrl: 'https://upload.example.com/video',
        filePath: '/tmp/nonexistent.mp4',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('File does not exist');
    });
  });

  describe('GET /getPending', () => {
    it('returns pending videos', async () => {
      await request(app).post('/add').send({
        name: 'pending-video',
        uploadUrl: 'https://upload.example.com/1',
        filePath: '/tmp/1.mp4',
      });

      const res = await request(app).get('/getPending');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('pending-video');
      expect(res.body[0].status).toBe('pending');
    });

    it('does not return non-pending videos', async () => {
      const add = await request(app).post('/add').send({
        name: 'uploaded-video',
        uploadUrl: 'https://upload.example.com/2',
        filePath: '/tmp/2.mp4',
      });

      await request(app)
        .put('/updateStatus')
        .send({ id: add.body.id, status: 'uploaded' });

      const res = await request(app).get('/getPending');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(0);
    });

    it('filters by since parameter', async () => {
      await request(app).post('/add').send({
        name: 'video-a',
        uploadUrl: 'https://upload.example.com/a',
        filePath: '/tmp/a.mp4',
      });

      const second = await request(app).post('/add').send({
        name: 'video-b',
        uploadUrl: 'https://upload.example.com/b',
        filePath: '/tmp/b.mp4',
      });

      const res = await request(app).get(
        `/getPending?since=${second.body.id - 1}`,
      );

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('video-b');
    });
  });

  describe('GET /getAll', () => {
    it('returns all videos regardless of status', async () => {
      const add = await request(app).post('/add').send({
        name: 'all-video-1',
        uploadUrl: 'https://upload.example.com/all1',
        filePath: '/tmp/all1.mp4',
      });

      await request(app)
        .put('/updateStatus')
        .send({ id: add.body.id, status: 'uploaded' });

      await request(app).post('/add').send({
        name: 'all-video-2',
        uploadUrl: 'https://upload.example.com/all2',
        filePath: '/tmp/all2.mp4',
      });

      const res = await request(app).get('/getAll');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
    });

    it('filters by status query param', async () => {
      const add = await request(app).post('/add').send({
        name: 'status-filter',
        uploadUrl: 'https://upload.example.com/sf',
        filePath: '/tmp/sf.mp4',
      });

      await request(app)
        .put('/updateStatus')
        .send({ id: add.body.id, status: 'failed' });

      await request(app).post('/add').send({
        name: 'status-pending',
        uploadUrl: 'https://upload.example.com/sp',
        filePath: '/tmp/sp.mp4',
      });

      const res = await request(app).get('/getAll?status=failed');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('status-filter');
    });

    it('filters by since query param', async () => {
      await request(app).post('/add').send({
        name: 'since-1',
        uploadUrl: 'https://upload.example.com/s1',
        filePath: '/tmp/s1.mp4',
      });

      const second = await request(app).post('/add').send({
        name: 'since-2',
        uploadUrl: 'https://upload.example.com/s2',
        filePath: '/tmp/s2.mp4',
      });

      const res = await request(app).get(`/getAll?since=${second.body.id - 1}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('since-2');
    });
  });

  describe('PUT /updateStatus', () => {
    it('updates the status of a video entry', async () => {
      const add = await request(app).post('/add').send({
        name: 'update-me',
        uploadUrl: 'https://upload.example.com/upd',
        filePath: '/tmp/upd.mp4',
      });

      const res = await request(app)
        .put('/updateStatus')
        .send({ id: add.body.id, status: 'uploading' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('uploading');
      expect(res.body.id).toBe(add.body.id);
    });

    it('returns 400 when id is missing', async () => {
      const res = await request(app)
        .put('/updateStatus')
        .send({ status: 'uploading' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('id and status are required');
    });

    it('returns 400 when status is missing', async () => {
      const res = await request(app).put('/updateStatus').send({ id: 1 });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('id and status are required');
    });

    it('returns 400 for invalid status value', async () => {
      const res = await request(app)
        .put('/updateStatus')
        .send({ id: 1, status: 'invalid_status' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(
        'status must be one of: pending, uploading, uploaded, failed',
      );
    });

    it('returns 404 when video entry does not exist', async () => {
      const res = await request(app)
        .put('/updateStatus')
        .send({ id: 99999, status: 'uploaded' });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Video entry not found');
    });
  });

  describe('DELETE /delete', () => {
    it('deletes a video entry', async () => {
      const add = await request(app).post('/add').send({
        name: 'delete-me',
        uploadUrl: 'https://upload.example.com/del',
        filePath: '/tmp/del.mp4',
      });

      const res = await request(app).delete(`/delete?id=${add.body.id}`);

      expect(res.status).toBe(200);
      expect(res.body.deleted).toBe(true);
    });

    it('entry is no longer returned after deletion', async () => {
      const add = await request(app).post('/add').send({
        name: 'gone-video',
        uploadUrl: 'https://upload.example.com/gone',
        filePath: '/tmp/gone.mp4',
      });

      await request(app).delete(`/delete?id=${add.body.id}`);

      const all = await request(app).get('/getAll');
      expect(all.body).toHaveLength(0);
    });

    it('returns 400 when id is missing', async () => {
      const res = await request(app).delete('/delete');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('id is required');
    });

    it('returns 404 when video entry does not exist', async () => {
      const res = await request(app).delete('/delete?id=99999');

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Video entry not found');
    });
  });
});
