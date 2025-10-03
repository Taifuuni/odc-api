import { CLEAN_STATS_TABLE, getAsync, runAsync } from 'sqlite';
import { getLocalDateTime, getMondayOfWeek } from 'util/dateTimeUtil';

export const LAST_KNOWN_LAT = 'lte-lastKnownLat';
export const LAST_KNOWN_LON = 'lte-lastKnownLon';
export const LTE_UPLOADS_LAST_HOUR = 'lteUploadsLastHour-';
export const LTE_UPLOADS_TODAY = 'lteUploadsToday-';
export const LTE_UPLOADS_BY_WEEK = 'lteUploadsByWeek-';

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

export const getStatsForKeyLike = async (keyPattern: string) => {
  const selectSQL = `SELECT key, value FROM stats WHERE key LIKE ?`;

  try {
    const rows = (await getAsync(selectSQL, [keyPattern])) as {
      key: string;
      value: string;
    }[];

    const result = rows.reduce(
      (acc, row) => {
        try {
          acc[row.key] = JSON.parse(row.value);
        } catch (e) {
          console.error('Error parsing value for key:', row.key, e);
          acc[row.key] = row.value;
        }
        return acc;
      },
      {} as Record<string, any>,
    );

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
    const dateToday = localDateTime.split('T')[0];
    const dateTodayKey = `${LTE_UPLOADS_TODAY}${dateToday}`;
    const mondayOfWeek = getMondayOfWeek(dateToday);

    const mondayMinus21Days = mondayOfWeek
      ? new Date(
          new Date(mondayOfWeek).setDate(new Date(mondayOfWeek).getDate() - 21),
        )
          .toISOString()
          .split('T')[0]
      : null;

    await Promise.all([
      deleteLastHourLTEUploads(),
      deleteTodayLTEUploads(dateTodayKey),
      deleteOldWeeklyLTEUploads(mondayMinus21Days),
    ]);

    return true;
  } catch (error) {
    console.error('Error cleaning LTE stats from table:', error);
    return false;
  }
};

const deleteLastHourLTEUploads = async () => {
  try {
    const deleteSQL = `DELETE FROM stats WHERE key LIKE ?`;
    await runAsync(deleteSQL, [`${LTE_UPLOADS_LAST_HOUR}%`]);
  } catch (error) {
    console.error('Error during deleting last hour LTE uploads data:', error);
  }
};

const deleteTodayLTEUploads = async (dateTodayKey: string) => {
  try {
    const deleteSQL = `DELETE FROM stats WHERE key LIKE ? AND key != ?`;
    await runAsync(deleteSQL, [`${LTE_UPLOADS_TODAY}%`, dateTodayKey]);
  } catch (error) {
    console.error('Error during deleting LTE uploads data for today:', error);
  }
};

const deleteOldWeeklyLTEUploads = async (mondayMinus21Days: string | null) => {
  if (!mondayMinus21Days) return;

  try {
    const deleteSQL = `
      DELETE FROM stats
      WHERE key LIKE ?
        AND SUBSTR(key, LENGTH(key) - 9, 10) < ?
    `;
    await runAsync(deleteSQL, [`${LTE_UPLOADS_BY_WEEK}%`, mondayMinus21Days]);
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
    const localDateTime = getLocalDateTime(lat, lon);
    const dateToday = localDateTime.split('T')[0];

    const shouldCleanStatsTable = await getStats(CLEAN_STATS_TABLE);
    if (shouldCleanStatsTable) {
      const res = await cleanLTEStatsFromTable();
      if (res) {
        await setStats(CLEAN_STATS_TABLE, false);
      }
    }

    //Update Hourly Uploads
    const hour = parseInt(localDateTime.split('T')[1].split(':')[0], 10);
    const uploadsLastHour = await getStats(
      LTE_UPLOADS_LAST_HOUR + dateToday + '-' + hour.toString(),
    );
    const newUploadsLastHour = uploadsLastHour
      ? uploadsLastHour + fileSizeInMB
      : fileSizeInMB;
    await setStats(
      LTE_UPLOADS_LAST_HOUR + dateToday + '-' + hour,
      newUploadsLastHour,
    );

    //Update Daily Uploads
    const uploadsToday = await getStats(LTE_UPLOADS_TODAY + dateToday);
    const newUploadsToday = uploadsToday
      ? uploadsToday + fileSizeInMB
      : fileSizeInMB;
    await setStats(LTE_UPLOADS_TODAY + dateToday, newUploadsToday);

    //Update Weekly Uploads
    const mondayOfWeek = getMondayOfWeek(dateToday);
    const uploadsByWeek = await getStats(LTE_UPLOADS_BY_WEEK + mondayOfWeek);
    const newUploadsByWeek = uploadsByWeek
      ? uploadsByWeek + fileSizeInMB
      : fileSizeInMB;
    await setStats(LTE_UPLOADS_BY_WEEK + mondayOfWeek, newUploadsByWeek);
  } catch (e) {
    console.log('Error while updating stats', e);
  }
};
