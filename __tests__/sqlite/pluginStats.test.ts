import { Database } from 'sqlite3';
import {
  updateApiCount,
  addPluginStat,
  getApiUsageForLastNDays,
  purgeApiUsageStatsOlderThanNDays,
  StatName,
  PluginStats,
} from 'sqlite/pluginStats';

// Mock sqlite
jest.mock('sqlite', () => {
  const sqlite3 = require('sqlite3').verbose();
  const db = new sqlite3.Database(':memory:');

  return {
    getDb: jest.fn().mockResolvedValue(db),
    getAsync: jest.fn((sql, params, initDb) => {
      const targetDb = initDb || db;
      return new Promise((resolve, reject) => {
        targetDb.all(sql, params, (err: any, rows: any) => {
          if (err) reject(err);
          else resolve(rows);
        });
      });
    }),
    runAsync: jest.fn((sql, params, initDb) => {
      const targetDb = initDb || db;
      return new Promise((resolve, reject) => {
        targetDb.run(sql, params, function (this: any, err: any) {
          if (err) reject(err);
          else resolve(this);
        });
      });
    }),
  };
});

import { getDb, runAsync, getAsync } from 'sqlite';

describe('pluginStats sqlite tests', () => {
  let db: Database;

  beforeAll(async () => {
    db = await getDb();
    await runAsync(
      `
      CREATE TABLE IF NOT EXISTS plugin_stats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plugin TEXT,
        stat_name TEXT,
        start_ts INTEGER,
        end_ts INTEGER,
        message TEXT
      )
    `,
      [],
      db,
    );
  });

  beforeEach(async () => {
    await runAsync('DELETE FROM plugin_stats', [], db);
  });

  describe('updateApiCount', () => {
    it('should correctly increment counts', () => {
      const stats: PluginStats = {
        pluginName: 'test-plugin',
        statName: StatName.API_USAGE,
        startTs: 1000,
        endTs: 2000,
        message: {},
      };

      updateApiCount(stats, '/api/test', 200, 5);
      expect(stats.message['/api/test'][200].count).toBe(5);

      updateApiCount(stats, '/api/test', 200, 3);
      expect(stats.message['/api/test'][200].count).toBe(8);

      updateApiCount(stats, '/api/test', 404, 1);
      expect(stats.message['/api/test'][404].count).toBe(1);
    });
  });

  describe('addPluginStat', () => {
    it('should insert stats into the database', async () => {
      const stats: PluginStats = {
        pluginName: 'test-plugin',
        statName: StatName.API_USAGE,
        startTs: 1000,
        endTs: 2000,
        message: { '/api/test': { 200: { count: 10 } } },
      };

      await addPluginStat(stats);

      const rows = (await getAsync('SELECT * FROM plugin_stats')) as any[];
      expect(rows.length).toBe(1);
      expect(rows[0].plugin).toBe('test-plugin');
      expect(rows[0].start_ts).toBe(1000);
      expect(JSON.parse(rows[0].message)).toEqual(stats.message);
    });
  });

  describe('getApiUsageForLastNDays', () => {
    it('should retrieve and aggregate stats for the last N days', async () => {
      const plugin = 'test-plugin';
      const now = new Date('2026-01-08T12:00:00Z');
      const day1 = new Date('2026-01-08T00:00:00Z').getTime();
      const day2 = new Date('2026-01-07T00:00:00Z').getTime();

      // Day 1 stats
      await addPluginStat({
        pluginName: plugin,
        statName: StatName.API_USAGE,
        startTs: day1 + 1000,
        endTs: day1 + 2000,
        message: { '/api/1': { 200: { count: 5 } } },
      });

      // Day 2 stats (2 records)
      await addPluginStat({
        pluginName: plugin,
        statName: StatName.API_USAGE,
        startTs: day2 + 1000,
        endTs: day2 + 2000,
        message: { '/api/2': { 200: { count: 3 } } },
      });
      await addPluginStat({
        pluginName: plugin,
        statName: StatName.API_USAGE,
        startTs: day2 + 3000,
        endTs: day2 + 4000,
        message: { '/api/2': { 200: { count: 7 } } },
      });

      const stats = await getApiUsageForLastNDays(plugin, now, 2);

      expect(stats.length).toBe(2);
      // Stats are returned in reverse order (Day 1, Day 2)
      expect(stats[0].startTs).toBe(day1);
      expect(stats[0].message['/api/1'][200].count).toBe(5);

      expect(stats[1].startTs).toBe(day2);
      expect(stats[1].message['/api/2'][200].count).toBe(10);
    });

    it('should only return stats for the specified plugin', async () => {
      const now = new Date('2026-01-08T12:00:00Z');
      const startTs = new Date('2026-01-08T00:00:00Z').getTime();

      await addPluginStat({
        pluginName: 'plugin-a',
        statName: StatName.API_USAGE,
        startTs: startTs + 100,
        endTs: startTs + 200,
        message: { '/api/a': { 200: { count: 1 } } },
      });

      await addPluginStat({
        pluginName: 'plugin-b',
        statName: StatName.API_USAGE,
        startTs: startTs + 100,
        endTs: startTs + 200,
        message: { '/api/b': { 200: { count: 1 } } },
      });

      const statsA = await getApiUsageForLastNDays('plugin-a', now, 1);
      expect(statsA.length).toBe(1);
      expect(Object.keys(statsA[0].message)).toEqual(['/api/a']);

      const statsB = await getApiUsageForLastNDays('plugin-b', now, 1);
      expect(statsB.length).toBe(1);
      expect(Object.keys(statsB[0].message)).toEqual(['/api/b']);
    });
  });

  describe('purgeApiUsageStatsOlderThanNDays', () => {
    it('should delete stats older than cutoff', async () => {
      const now = new Date('2026-01-08T12:00:00Z');
      const day1 = new Date('2026-01-08T00:00:00Z').getTime(); // Today
      const day2 = new Date('2026-01-07T00:00:00Z').getTime(); // Yesterday
      const day3 = new Date('2026-01-06T00:00:00Z').getTime(); // 2 days ago

      await addPluginStat({
        pluginName: 'test',
        statName: StatName.API_USAGE,
        startTs: day1 + 100,
        endTs: day1 + 200,
        message: {},
      });
      await addPluginStat({
        pluginName: 'test',
        statName: StatName.API_USAGE,
        startTs: day2 + 100,
        endTs: day2 + 200,
        message: {},
      });
      await addPluginStat({
        pluginName: 'test',
        statName: StatName.API_USAGE,
        startTs: day3 + 100,
        endTs: day3 + 200,
        message: {},
      });

      // Purge stats older than 1 day (should keep today and yesterday)
      // Actually cutoff is todayMidnight - daysBack * DAYS_MS
      // If daysBack = 1, cutoff = Jan 7 00:00. Anything < Jan 7 00:00 is deleted.
      // So Jan 6 is deleted.
      await purgeApiUsageStatsOlderThanNDays(now, 1);

      const rows = (await getAsync('SELECT * FROM plugin_stats')) as any[];
      expect(rows.length).toBe(2);
      const startTses = rows.map(r => r.start_ts);
      expect(startTses).toContain(day1 + 100);
      expect(startTses).toContain(day2 + 100);
      expect(startTses).not.toContain(day3 + 100);
    });
  });
});
