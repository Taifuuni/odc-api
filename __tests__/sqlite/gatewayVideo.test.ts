import { DataSource } from 'typeorm';
import { GatewayVideo } from '../../src/entities/entities/GatewayVideo';

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: jest.fn(),
  unlinkSync: jest.fn(),
}));

import { existsSync, unlinkSync } from 'fs';

const mockExistsSync = existsSync as jest.Mock;
const mockUnlinkSync = unlinkSync as jest.Mock;

const mockDataSource = new DataSource({
  type: 'sqlite',
  database: ':memory:',
  entities: [GatewayVideo],
  synchronize: true,
  logging: false,
});

jest.mock('sqlite', () => ({
  getAppDataSource: () => mockDataSource,
}));

import {
  isValidStatus,
  GatewayVideoStatus,
  addGatewayVideo,
  getPendingGatewayVideos,
  getAllGatewayVideos,
  updateGatewayVideoStatus,
  deleteGatewayVideo,
  deleteOldGatewayVideos,
} from 'sqlite/gatewayVideo';

describe('gatewayVideo SQLite functions', () => {
  let repo: ReturnType<typeof mockDataSource.getRepository<GatewayVideo>>;

  beforeAll(async () => {
    await mockDataSource.initialize();
    repo = mockDataSource.getRepository(GatewayVideo);
  });

  afterAll(async () => {
    if (mockDataSource.isInitialized) {
      await mockDataSource.destroy();
    }
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await repo.clear();
    mockExistsSync.mockReturnValue(false);
  });

  describe('isValidStatus', () => {
    it.each(['pending', 'uploading', 'uploaded', 'failed'])(
      'returns true for "%s"',
      status => {
        expect(isValidStatus(status)).toBe(true);
      },
    );

    it.each(['unknown', 'PENDING', 'cancelled', ''])(
      'returns false for "%s"',
      status => {
        expect(isValidStatus(status)).toBe(false);
      },
    );
  });

  describe('addGatewayVideo', () => {
    it('creates a new entry with pending status', async () => {
      const entry = await addGatewayVideo(
        'vid1',
        'https://upload.example.com',
        '/tmp/vid1.mp4',
        'hash123',
      );

      expect(entry.id).toBeDefined();
      expect(entry.name).toBe('vid1');
      expect(entry.uploadUrl).toBe('https://upload.example.com');
      expect(entry.filePath).toBe('/tmp/vid1.mp4');
      expect(entry.fileHash).toBe('hash123');
      expect(entry.status).toBe('pending');
      expect(entry.createdAt).toBeGreaterThan(0);
      expect(entry.updatedAt).toBeGreaterThan(0);
      expect(entry.headers).toBe('{}');
    });

    it('returns existing entry when name+uploadUrl+filePath match', async () => {
      const first = await addGatewayVideo(
        'dup',
        'https://up.example.com',
        '/tmp/dup.mp4',
        'hash_a',
      );
      const second = await addGatewayVideo(
        'dup',
        'https://up.example.com',
        '/tmp/dup.mp4',
        'hash_b',
      );

      expect(second.id).toBe(first.id);
      expect(second.fileHash).toBe('hash_a');
    });

    it('creates separate entries when any key field differs', async () => {
      const a = await addGatewayVideo('v', 'https://a.com', '/tmp/a.mp4', 'h');
      const b = await addGatewayVideo('v', 'https://b.com', '/tmp/a.mp4', 'h');

      expect(b.id).not.toBe(a.id);
    });
  });

  describe('getPendingGatewayVideos', () => {
    it('returns only pending entries ordered by id ASC', async () => {
      const pending = await addGatewayVideo(
        'p1',
        'https://u.com/1',
        '/tmp/1.mp4',
        'h1',
      );
      const uploaded = await addGatewayVideo(
        'p2',
        'https://u.com/2',
        '/tmp/2.mp4',
        'h2',
      );
      await updateGatewayVideoStatus(uploaded.id, GatewayVideoStatus.UPLOADED);

      const result = await getPendingGatewayVideos();

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(pending.id);
    });

    it('filters by sinceId', async () => {
      const first = await addGatewayVideo(
        'a',
        'https://u.com/a',
        '/tmp/a.mp4',
        'ha',
      );
      const second = await addGatewayVideo(
        'b',
        'https://u.com/b',
        '/tmp/b.mp4',
        'hb',
      );

      const result = await getPendingGatewayVideos(first.id);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(second.id);
    });

    it('returns empty array when no pending entries exist', async () => {
      const result = await getPendingGatewayVideos();
      expect(result).toEqual([]);
    });
  });

  describe('getAllGatewayVideos', () => {
    it('returns all entries regardless of status', async () => {
      const entry = await addGatewayVideo(
        'all1',
        'https://u.com/all1',
        '/tmp/all1.mp4',
        'h',
      );
      await updateGatewayVideoStatus(entry.id, GatewayVideoStatus.FAILED);
      await addGatewayVideo('all2', 'https://u.com/all2', '/tmp/all2.mp4', 'h');

      const result = await getAllGatewayVideos();

      expect(result).toHaveLength(2);
    });

    it('filters by sinceId', async () => {
      const first = await addGatewayVideo(
        'x',
        'https://u.com/x',
        '/tmp/x.mp4',
        'h',
      );
      await addGatewayVideo('y', 'https://u.com/y', '/tmp/y.mp4', 'h');

      const result = await getAllGatewayVideos(first.id);

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('y');
    });

    it('filters by status', async () => {
      await addGatewayVideo('f1', 'https://u.com/f1', '/tmp/f1.mp4', 'h');
      const uploaded = await addGatewayVideo(
        'f2',
        'https://u.com/f2',
        '/tmp/f2.mp4',
        'h',
      );
      await updateGatewayVideoStatus(uploaded.id, GatewayVideoStatus.UPLOADED);

      const result = await getAllGatewayVideos(undefined, 'uploaded');

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('f2');
    });

    it('ignores invalid status filter', async () => {
      await addGatewayVideo('ig', 'https://u.com/ig', '/tmp/ig.mp4', 'h');

      const result = await getAllGatewayVideos(undefined, 'bogus');

      expect(result).toHaveLength(1);
    });
  });

  describe('updateGatewayVideoStatus', () => {
    it('updates the status and updatedAt timestamp', async () => {
      const entry = await addGatewayVideo(
        'upd',
        'https://u.com/upd',
        '/tmp/upd.mp4',
        'h',
      );
      const originalUpdatedAt = entry.updatedAt;

      const updated = await updateGatewayVideoStatus(
        entry.id,
        GatewayVideoStatus.UPLOADING,
      );

      expect(updated).not.toBeNull();
      expect(updated!.status).toBe('uploading');
      expect(updated!.updatedAt).toBeGreaterThanOrEqual(originalUpdatedAt);
    });

    it('returns null when id does not exist', async () => {
      const result = await updateGatewayVideoStatus(
        99999,
        GatewayVideoStatus.UPLOADED,
      );

      expect(result).toBeNull();
    });
  });

  describe('deleteGatewayVideo', () => {
    it('deletes the entry from the database', async () => {
      const entry = await addGatewayVideo(
        'del',
        'https://u.com/del',
        '/tmp/del.mp4',
        'h',
      );

      const result = await deleteGatewayVideo(entry.id);

      expect(result.deleted).toBe(true);

      const remaining = await repo.find();
      expect(remaining).toHaveLength(0);
    });

    it('still deletes the DB entry when file does not exist', async () => {
      mockExistsSync.mockReturnValue(false);
      const entry = await addGatewayVideo(
        'nofile',
        'https://u.com/nf',
        '/tmp/nf.mp4',
        'h',
      );

      const result = await deleteGatewayVideo(entry.id);

      expect(result).toEqual({ deleted: true });
    });

    it('returns { deleted: false } for nonexistent id', async () => {
      const result = await deleteGatewayVideo(99999);
      expect(result).toEqual({ deleted: false });
    });
  });

  describe('deleteOldGatewayVideos', () => {
    it('deletes uploaded entries', async () => {
      const now = Date.now();
      const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;

      await repo.save(
        repo.create({
          name: 'old-uploaded',
          uploadUrl: 'https://u.com/ou',
          filePath: '/tmp/ou.mp4',
          fileHash: 'h',
          status: GatewayVideoStatus.UPLOADED,
          createdAt: twoDaysAgo,
          updatedAt: twoDaysAgo,
        }),
      );
      await repo.save(
        repo.create({
          name: 'recent-uploaded',
          uploadUrl: 'https://u.com/ru',
          filePath: '/tmp/ru.mp4',
          fileHash: 'h',
          status: GatewayVideoStatus.UPLOADED,
          createdAt: now,
          updatedAt: now,
        }),
      );

      await deleteOldGatewayVideos(mockDataSource);

      const remaining = await repo.find();
      expect(remaining).toHaveLength(0);
    });

    it('deletes failed entries', async () => {
      const now = Date.now();
      const fourDaysAgo = now - 4 * 24 * 60 * 60 * 1000;

      await repo.save(
        repo.create({
          name: 'old-failed',
          uploadUrl: 'https://u.com/of',
          filePath: '/tmp/of.mp4',
          fileHash: 'h',
          status: GatewayVideoStatus.FAILED,
          createdAt: fourDaysAgo,
          updatedAt: fourDaysAgo,
          headers: '{}',
        }),
      );

      await deleteOldGatewayVideos(mockDataSource);

      const remaining = await repo.find();
      expect(remaining).toHaveLength(0);
    });

    it('does not delete pending or uploading entries', async () => {
      const fourDaysAgo = Date.now() - 4 * 24 * 60 * 60 * 1000;

      await repo.save([
        repo.create({
          name: 'old-pending',
          uploadUrl: 'https://u.com/op',
          filePath: '/tmp/op.mp4',
          fileHash: 'h',
          status: GatewayVideoStatus.PENDING,
          createdAt: fourDaysAgo,
          updatedAt: fourDaysAgo,
          headers: '{}',
        }),
        repo.create({
          name: 'old-uploading',
          uploadUrl: 'https://u.com/ol',
          filePath: '/tmp/ol.mp4',
          fileHash: 'h',
          status: GatewayVideoStatus.UPLOADING,
          createdAt: fourDaysAgo,
          updatedAt: fourDaysAgo,
          headers: '{}',
        }),
      ]);

      await deleteOldGatewayVideos(mockDataSource);

      const remaining = await repo.find();
      expect(remaining).toHaveLength(2);
    });
  });
});
