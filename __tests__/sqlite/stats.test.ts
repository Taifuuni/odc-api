import { DataSource } from 'typeorm';
import { Stats } from '../../src/entities/entities/Stats';
import {
  initializeStatsTable,
  CLEAN_STATS_TABLE,
} from '../../src/sqlite/stats';
import { initializeDataSource, getAppDataSource } from '../../src/sqlite/index';

describe('stats', () => {
  let dataSource: DataSource;

  beforeEach(async () => {
    await initializeDataSource(':memory:', true, false);
    dataSource = getAppDataSource();
  });

  afterEach(async () => {
    if (dataSource && dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('should initialize stats table with clean_stats_table set to true', async () => {
    // Clear the table first because initializeDataSource might have already called it
    const statsRepo = dataSource.getRepository(Stats);
    await statsRepo.clear();

    await initializeStatsTable(dataSource);

    const result = await statsRepo.findOneBy({ key: CLEAN_STATS_TABLE });
    expect(result).toBeDefined();
    expect(JSON.parse(result?.value as string)).toBe(true);
  });

  it('should update existing clean_stats_table if already present', async () => {
    const statsRepo = dataSource.getRepository(Stats);
    await statsRepo.clear();

    // Seed with false first
    await statsRepo.save(
      statsRepo.create({
        key: CLEAN_STATS_TABLE,
        value: JSON.stringify(false),
      }),
    );

    await initializeStatsTable(dataSource);

    const result = await statsRepo.findOneBy({ key: CLEAN_STATS_TABLE });
    expect(result?.value).toBe(JSON.stringify(true));
  });
});
