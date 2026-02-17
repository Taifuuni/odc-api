import { DataSource } from 'typeorm';
import { DeviceInfo } from '../../src/entities/entities/DeviceInfo';
import { insertIntoDeviceInfo } from '../../src/sqlite/deviceInfo';
import { initializeDataSource, getAppDataSource } from '../../src/sqlite/index';

describe('deviceInfo', () => {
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

  it('should insert device info if it does not exist', async () => {
    const key = 'testKey';
    const value = 'testValue';

    await insertIntoDeviceInfo(dataSource, key, value);

    const deviceInfoRepo = dataSource.getRepository(DeviceInfo);
    const result = await deviceInfoRepo.findOneBy({ key });

    expect(result).toBeDefined();
    expect(result?.key).toBe(key);
    expect(result?.value).toBe(value);
  });

  it('should not overwrite existing device info', async () => {
    const key = 'testKey';
    const initialValue = 'initialValue';
    const newValue = 'newValue';

    const deviceInfoRepo = dataSource.getRepository(DeviceInfo);
    await deviceInfoRepo.save(
      deviceInfoRepo.create({ key, value: initialValue }),
    );

    await insertIntoDeviceInfo(dataSource, key, newValue);

    const result = await deviceInfoRepo.findOneBy({ key });

    expect(result).toBeDefined();
    expect(result?.value).toBe(initialValue);
  });
});
