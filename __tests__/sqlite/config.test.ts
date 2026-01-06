import { Config } from '../../src/entities/entities/Config';
import { getAppDataSource, initializeDataSource } from 'sqlite';
import {
  getConfigSingle,
  getConfigMulti,
  setConfigDataSource,
} from 'sqlite/config';

const setupDb = async () => {
  await initializeDataSource(':memory:', true, false);

  // Ensure table exists
  await getAppDataSource().synchronize(true);
};

describe('getConfigSingle', () => {
  beforeEach(async () => {
    await setupDb();
  });

  it('returns the value for an existing key', async () => {
    await setConfigDataSource('testKey', 'testValue');

    const value = await getConfigSingle('testKey');
    expect(value).toBe('testValue');
  });

  it('returns undefined for a non-existent key', async () => {
    const value = await getConfigSingle('missingKey');
    expect(value).toBeUndefined();
  });

  it('returns cached value when DB value is missing', async () => {
    await setConfigDataSource('cachedKey', 'cachedValue');
    await getConfigSingle('cachedKey');

    // simulate DB row removal
    await getAppDataSource().getRepository(Config).delete({ key: 'cachedKey' });

    const value = await getConfigSingle('cachedKey');
    expect(value).toBe('cachedValue');
  });

  it('returns undefined when ignoreCache is true', async () => {
    await setConfigDataSource('cachedKey', 'cachedValue');
    await getConfigSingle('cachedKey');

    await getAppDataSource().getRepository(Config).delete({ key: 'cachedKey' });

    const res = await getAppDataSource()
      .getRepository(Config)
      .find({
        where: { key: 'cachedKey' },
      });

    const value = await getConfigSingle('cachedKey', true);
    expect(value).toBeUndefined();
  });
});

describe('getConfigMulti', () => {
  beforeEach(async () => {
    await setupDb();
  });

  it('returns values for multiple existing keys', async () => {
    await setConfigDataSource('key1', 'value1');
    await setConfigDataSource('key2', 'value2');

    const values = await getConfigMulti(['key1', 'key2']);

    expect(values).toEqual({
      key1: 'value1',
      key2: 'value2',
    });
  });

  it('returns cached values for missing DB rows', async () => {
    await setConfigDataSource('key1', 'value1');
    await setConfigDataSource('key2', 'value2');

    // Remove one key from DB
    await getAppDataSource().getRepository(Config).delete({ key: 'key2' });

    const values = await getConfigMulti(['key1', 'key2']);

    expect(values).toEqual({
      key1: 'value1',
      key2: 'value2',
    });
  });

  it('returns undefined for keys missing from DB and cache', async () => {
    const values = await getConfigMulti(['missing1', 'missing2']);

    expect(values).toEqual({
      missing1: undefined,
      missing2: undefined,
    });
  });

  it('returns empty object when ignoreCache is true and nothing exists', async () => {
    const values = await getConfigMulti(['missing1', 'missing2'], true);

    expect(values).toEqual({
      missing1: undefined,
      missing2: undefined,
    });
  });

  it('does override explicit null DB values with cache', async () => {
    await setConfigDataSource('nullKey', 'otherValue');
    await getConfigSingle('nullKey');

    // Store explicit null
    await getAppDataSource()
      .getRepository(Config)
      .save({ key: 'nullKey', value: JSON.stringify(null) });

    const values = await getConfigMulti(['nullKey']);

    expect(values).toEqual({
      nullKey: 'otherValue',
    });
  });
});
