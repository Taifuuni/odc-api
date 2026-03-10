import {
  cleanupOldRequests,
  cleanupOldResponses,
  addRequest,
  addResponse,
  listPendingRequests,
  getResponse,
  clearAppProxyTables,
} from 'sqlite/gateway';
import { getAppDataSource } from 'sqlite';
import { DataSource } from 'typeorm';
import { GatewayRequests } from '../../src/entities/entities/GatewayRequests';
import { GatewayResponses } from '../../src/entities/entities/GatewayResponses';

const mockDataSource = new DataSource({
  type: 'sqlite',
  database: ':memory:',
  entities: [GatewayRequests, GatewayResponses],
  synchronize: true,
  logging: false,
});

jest.mock('sqlite', () => ({
  getAppDataSource: () => mockDataSource,
}));

describe('Gateway SQLite Cleanup Functions', () => {
  beforeAll(async () => {
    await mockDataSource.initialize();
  });

  afterAll(async () => {
    if (mockDataSource.isInitialized) {
      await mockDataSource.destroy();
    }
  });

  beforeEach(async () => {
    // Clear tables before each test
    await mockDataSource.getRepository(GatewayRequests).clear();
    await mockDataSource.getRepository(GatewayResponses).clear();
  });

  describe('cleanupOldRequests', () => {
    it('deletes requests older than the given maxAgeSeconds based on uptime', async () => {
      // Add requests at different uptime timestamps
      await mockDataSource.getRepository(GatewayRequests).save([
        {
          jobId: 1,
          method: 'GET',
          url: 'A',
          headers: '{}',
          options: '{}',
          body: null,
          timestamp: 100,
        },
        {
          jobId: 2,
          method: 'GET',
          url: 'B',
          headers: '{}',
          options: '{}',
          body: null,
          timestamp: 120,
        },
        {
          jobId: 3,
          method: 'GET',
          url: 'C',
          headers: '{}',
          options: '{}',
          body: null,
          timestamp: 140,
        },
      ]);

      const now = 150;
      const maxAge = 20;

      // Cleanup: anything older than 150 - 20 = 130 should be deleted (so 100 and 120 deleted)
      await cleanupOldRequests(maxAge, now);

      const remaining = await mockDataSource
        .getRepository(GatewayRequests)
        .find({ order: { jobId: 'ASC' } });
      expect(remaining).toHaveLength(1);
      expect(remaining[0].jobId).toBe(3);
    });
  });

  describe('cleanupOldResponses', () => {
    it('deletes responses older than the given maxAgeSeconds based on uptime', async () => {
      await mockDataSource.getRepository(GatewayResponses).save([
        {
          jobId: 1,
          status: 200,
          statusText: 'OK',
          headers: '{}',
          url: 'A',
          body: '',
          timestamp: 100,
        },
        {
          jobId: 2,
          status: 200,
          statusText: 'OK',
          headers: '{}',
          url: 'B',
          body: '',
          timestamp: 120,
        },
        {
          jobId: 3,
          status: 200,
          statusText: 'OK',
          headers: '{}',
          url: 'C',
          body: '',
          timestamp: 140,
        },
      ]);

      const now = 150;
      const maxAge = 20;

      // Cleanup: anything older than 150 - 20 = 130 should be deleted (so 100 and 120 deleted)
      await cleanupOldResponses(maxAge, now);

      const remaining = await mockDataSource
        .getRepository(GatewayResponses)
        .find({ order: { jobId: 'ASC' } });
      expect(remaining).toHaveLength(1);
      expect(remaining[0].jobId).toBe(3);
    });
  });
});
