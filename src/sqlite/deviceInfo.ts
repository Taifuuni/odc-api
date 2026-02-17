import { Database } from 'sqlite3';
import { DataSource } from 'typeorm';
import { DeviceInfo } from '../entities/entities/DeviceInfo';
import { getAsync, runAsync } from './index';

export const ANONYMOUS_ID_FIELD = 'anonymousId';

export const insertIntoDeviceInfo = async (
  dataSource: DataSource,
  key: string,
  value: string,
): Promise<void> => {
  try {
    const deviceInfoRepo = dataSource.getRepository(DeviceInfo);
    await deviceInfoRepo
      .createQueryBuilder()
      .insert()
      .values({ key, value })
      .orIgnore()
      .execute();
  } catch (error) {
    console.error('Error adding row to Device Info table via TypeORM:', error);
  }
};

export const getAnonymousID = async (): Promise<string> => {
  try {
    const row: any = await getAsync(
      `SELECT value FROM deviceInfo WHERE key='${ANONYMOUS_ID_FIELD}';`,
    );
    return row[0]?.value;
  } catch (error) {
    console.error('Error getting anonymous ID from Device Info table:', error);
    return '';
  }
};
