import { getAsync, runAsync } from 'sqlite';
import { FrameKmUploadMode } from 'types/motionModel';
import { getLocalDateTime, getMondayOfWeek } from 'util/dateTimeUtil';
import { getUploadMode } from 'util/lte';
import { DataSource } from 'typeorm';
import { Stats } from '../entities/entities/Stats';

export const CLEAN_STATS_TABLE = 'clean_stats_table';

export const initializeStatsTable = async (
  dataSource: DataSource,
): Promise<void> => {
  const valueJSON = JSON.stringify(true);

  try {
    const statsRepo = dataSource.getRepository(Stats);
    await statsRepo
      .createQueryBuilder()
      .insert()
      .values({
        key: CLEAN_STATS_TABLE,
        value: valueJSON,
      })
      .orUpdate(['value'], ['key'])
      .execute();
  } catch (error) {
    console.error(
      'Error during inserting into stats table via TypeORM:',
      error,
    );
  }
};

export const LAST_KNOWN_LAT = 'lastKnownLat';
export const LAST_KNOWN_LON = 'lastKnownLon';
export const UPLOADS_BY_MINUTE = 'UploadsByTimestamp-';
export const UPLOADS_BY_DAY = 'UploadsByDay-';
export const UPLOADS_BY_WEEK = 'UploadsByWeek-';

export const getKeysBasedOnUploadMode = async (): Promise<{
  currentMinute: string;
  day: string;
  week: string;
} | null> => {
  //Note: Uncomment below when we want to differentiate if fkms were uploaded by bee lte or bee wifi
  // const mode = await getUploadMode();

  // if (mode === FrameKmUploadMode.LTE || mode === FrameKmUploadMode.WIFI) {
  //   const prefix = String(mode);
  // return {
  //   currentMinute: `${prefix}${UPLOADS_BY_MINUTE}`,
  //   day: `${prefix}${UPLOADS_BY_DAY}`,
  //   week: `${prefix}${UPLOADS_BY_WEEK}`,
  // };
  // }
  // return null;
  const prefix = 'bee';
  return {
    currentMinute: `${prefix}${UPLOADS_BY_MINUTE}`,
    day: `${prefix}${UPLOADS_BY_DAY}`,
    week: `${prefix}${UPLOADS_BY_WEEK}`,
  };
};

export const setStats = async (key: string, value: any) => {
  const insertSQL = `INSERT OR REPLACE INTO stats (key, value) VALUES (?, ?)`;
  const valueJSON = JSON.stringify(value);

  try {
    await runAsync(insertSQL, [key, valueJSON]);
  } catch (error) {
    console.error('Error during inserting into stats table:', error);
  }
};

export const getStats = async (key: string) => {
  const selectSQL = `SELECT value FROM stats WHERE key = ?`;

  try {
    const rows = (await getAsync(selectSQL, [key])) as {
      key: string;
      value: any;
    }[];
    const value = rows[0]?.value ? JSON.parse(rows[0].value) : undefined;
    return value;
  } catch (error) {
    console.error('Error during fetching from stats table:', error);
    return null;
  }
};

export const getStatsForKeyLike = async (keyPart: string) => {
  const pattern = `%${keyPart}%`;

  const sql = `SELECT key, value FROM stats WHERE key LIKE ? COLLATE NOCASE`;

  try {
    // Use the function that returns ALL rows (e.g., sqlite3: db.all)
    const rows = (await getAsync(sql, [pattern])) as Array<{
      key: string;
      value: string;
    }>;

    const result: Record<string, any> = {};
    for (const { key, value } of rows) {
      try {
        result[key] = JSON.parse(value);
      } catch {
        result[key] = value;
      }
    }
    return result;
  } catch (error) {
    console.error('Error during fetching stats for key like:', error);
    return null;
  }
};

export const cleanLTEStatsFromTable = async () => {
  try {
    const lat = await getStats(LAST_KNOWN_LAT);
    const lon = await getStats(LAST_KNOWN_LON);
    const localDateTime = getLocalDateTime(lat, lon);
    const keys = await getKeysBasedOnUploadMode();
    const dateToday = localDateTime.split('T')[0];
    const dateTodayKey = `${keys?.day}${dateToday}`;
    const mondayOfWeek = getMondayOfWeek(dateToday);

    const mondayMinus21Days = mondayOfWeek
      ? new Date(
          new Date(mondayOfWeek).setDate(new Date(mondayOfWeek).getDate() - 21),
        )
          .toISOString()
          .split('T')[0]
      : null;

    await Promise.all([
      deleteMinutelyUploadsOlderThanTwoDays(keys?.currentMinute || ''),
      deleteTodayLTEUploads(keys?.day ?? '', dateTodayKey),
      deleteOldWeeklyLTEUploads(keys?.week || '', mondayMinus21Days),
    ]);

    return true;
  } catch (error) {
    console.error('Error cleaning LTE stats from table:', error);
    return false;
  }
};

const deleteMinutelyUploadsOlderThanTwoDays = async (keyPrefix: string) => {
  const deleteSQL = `
    DELETE FROM stats
    WHERE key LIKE ?
      AND CAST(substr(key, -10) AS INTEGER) < CAST(strftime('%s','now','-2 days') AS INTEGER)
  `;

  try {
    await runAsync(deleteSQL, [`${keyPrefix}%`]);
  } catch (error) {
    console.error('Error deleting uploads older than 2 days:', error);
  }
};

const deleteTodayLTEUploads = async (
  uploadModeKey: string,
  dateTodayKey: string,
) => {
  try {
    const deleteSQL = `DELETE FROM stats WHERE key LIKE ? AND key != ?`;
    await runAsync(deleteSQL, [`${uploadModeKey}%`, dateTodayKey]);
  } catch (error) {
    console.error('Error during deleting LTE uploads data for today:', error);
  }
};

const deleteOldWeeklyLTEUploads = async (
  uploadModeKey: string,
  mondayMinus21Days: string | null,
) => {
  if (!mondayMinus21Days) return;

  try {
    const deleteSQL = `
      DELETE FROM stats
      WHERE key LIKE ?
        AND SUBSTR(key, LENGTH(key) - 9, 10) < ?
    `;
    await runAsync(deleteSQL, [`${uploadModeKey}%`, mondayMinus21Days]);
  } catch (error) {
    console.error(
      'Error during deleting older weekly LTE uploads data:',
      error,
    );
  }
};

export const updateStats = async (fileSizeInMB: number) => {
  try {
    const lat = await getStats(LAST_KNOWN_LAT);
    const lon = await getStats(LAST_KNOWN_LON);
    const currentUTCDate = new Date();
    currentUTCDate.setSeconds(0, 0);
    const epochMinute = Math.floor(currentUTCDate.getTime() / 1000);
    const localDateTime = getLocalDateTime(lat, lon);
    const dateToday = localDateTime.split('T')[0];

    const shouldCleanStatsTable = await getStats(CLEAN_STATS_TABLE);
    if (shouldCleanStatsTable) {
      const res = await cleanLTEStatsFromTable();
      if (res) {
        await setStats(CLEAN_STATS_TABLE, false);
      }
    }

    const keys = await getKeysBasedOnUploadMode();

    //Update Uploads per minute stored as "UploadsByMinute-<timestamp>"
    const currentMinuteKey = `${keys?.currentMinute}${epochMinute}`;
    const uploadsLastHour = await getStats(currentMinuteKey);
    const newUploadsLastHour = uploadsLastHour
      ? uploadsLastHour + fileSizeInMB
      : fileSizeInMB;
    await setStats(currentMinuteKey, newUploadsLastHour);

    //Update Daily Uploads stored as "UploadsByDay-<date>"
    const uploadsToday = await getStats(keys?.day + dateToday);
    const newUploadsToday = uploadsToday
      ? uploadsToday + fileSizeInMB
      : fileSizeInMB;
    await setStats(keys?.day + dateToday, newUploadsToday);

    //Update Weekly Uploads stored as "UploadsByWeek-<mondayOfWeek>"
    const mondayOfWeek = getMondayOfWeek(dateToday);
    const uploadsByWeek = await getStats(keys?.week + mondayOfWeek);
    const newUploadsByWeek = uploadsByWeek
      ? uploadsByWeek + fileSizeInMB
      : fileSizeInMB;
    await setStats(keys?.week + mondayOfWeek, newUploadsByWeek);
  } catch (e) {
    console.log('Error while updating stats', e);
  }
};

export const getStatsForLastHour = async (
  keyPart: string,
  timestamp: number, // e.g. 1756504980 (10-digit epoch seconds)
) => {
  const lowerBound = timestamp - 2 * 60 * 60; // -2 hours
  const upperBound = timestamp + 10 * 60; // +10 minutes
  const pattern = `%${keyPart}%`;

  const sql = `
    SELECT key, value
    FROM stats
    WHERE key LIKE ? COLLATE NOCASE
      -- last 10 chars must be digits (the epoch in seconds)
      AND substr(key, -10) GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
      AND CAST(substr(key, -10) AS INTEGER) BETWEEN ? AND ?
    ORDER BY CAST(substr(key, -10) AS INTEGER) ASC
  `;

  try {
    const rows = (await getAsync(sql, [
      pattern,
      lowerBound,
      upperBound,
    ])) as Array<{
      key: string;
      value: string;
    }>;

    const result: Record<string, any> = {};
    for (const { key, value } of rows) {
      try {
        result[key] = JSON.parse(value);
      } catch {
        const n = Number(value);
        result[key] = Number.isNaN(n) ? value : n;
      }
    }
    return result;
  } catch (error) {
    console.error('Error during fetching time-windowed stats:', error);
    return null;
  }
};
