import { getAsync, getFusionDb } from 'sqlite';
import { GnssConciseRecord } from 'types/sqlite';

export const fetchLocationForTimestamp = async (
  timestamp: string, // Given in ISO format example: '2025-02-03 19:13:07.311820214'
  sessionId: string,
): Promise<GnssConciseRecord[]> => {
  const query = `
    SELECT * FROM gnss
    WHERE
      ABS(
        (strftime('%s', system_time) * 1000 + SUBSTR(system_time, 21, 3)) -
        (strftime('%s', ?) * 1000 + SUBSTR(?, 21, 3))
      ) <= 500
      AND latitude != 0
      AND longitude != 0
      AND speed > 0
      AND time_resolved = 1
      AND gnss_fix_ok = 1
      AND eph < 10
      AND session = ?
    ORDER BY ABS(
      (strftime('%s', system_time) * 1000 + SUBSTR(system_time, 21, 3)) -
      (strftime('%s', ?) * 1000 + SUBSTR(?, 21, 3))
    )
    LIMIT 1;
  `;
  const db = await getFusionDb();

  return new Promise((resolve, reject) => {
    db.get(
      query,
      [timestamp, timestamp, sessionId, timestamp, timestamp],
      (err: unknown, row: GnssConciseRecord | undefined) => {
        if (err) {
          console.error(err);
          reject([]);
        } else {
          resolve(row ? [row] : []);
        }
      },
    );
  });
};

export const fetchLastNValidGnssConciseRecords = async (
  n: number,
): Promise<GnssConciseRecord[]> => {
  const query = `SELECT * FROM gnss WHERE latitude != 0 AND longitude != 0 AND speed > 0 AND time_resolved =  1 AND gnss_fix_ok =1 AND eph < 10 ORDER BY id DESC LIMIT ?`;
  const db = await getFusionDb();
  return new Promise((resolve, reject) => {
    db.all(query, [n], (err: unknown, rows: GnssConciseRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const fetchLatestValidGnssConciseRecordForSession = async (): Promise<
  Partial<GnssConciseRecord>
> => {
  const db = await getFusionDb();

  // First, retrieve the session from the last row in the gnss table
  const sessionQuery = `SELECT session FROM gnss ORDER BY id DESC LIMIT 1`;
  const sessionRow = await new Promise<any>((resolve, reject) => {
    db.get(sessionQuery, (err, row) => {
      if (err) {
        console.log(err);
        return resolve(null);
      }
      resolve(row);
    });
  });

  if (!sessionRow || !sessionRow.session) {
    console.warn('No session found in the gnss table');
    return {};
  }

  // Now, retrieve the latest record from gnss where the session matches the one from gnss
  const query = `
    SELECT id, utc_time, latitude, longitude, altitude, ROUND(speed,3) AS estimated_speed, hdop, gdop, eph
    FROM gnss
    WHERE session = ? AND latitude != 0 AND longitude != 0
      AND speed > 0 AND time_resolved = 1 AND gnss_fix_ok = 1 AND eph < 10
    ORDER BY id DESC
    LIMIT 1`;

  return new Promise(resolve => {
    db.get(query, [sessionRow.session], (err, row: GnssConciseRecord) => {
      if (err) {
        console.log(err);
        return resolve({});
      }
      resolve(row || {}); // Always return an object
    });
  });
};

export const fetchLastValidGnssConciseRecordsAfter = async (
  lat: number,
  lon: number,
  gnssSessionId: string,
): Promise<GnssConciseRecord[]> => {
  if (!gnssSessionId) {
    throw new Error('GNSS session ID is required.');
  }

  const db = await getFusionDb();

  const idResult = (await getAsync(
    `SELECT id FROM gnss WHERE session = ? AND latitude = ? AND longitude = ? ORDER BY id LIMIT 1`,
    [gnssSessionId, lat, lon],
    db,
  )) as { id: number }[];

  const queryWithIdFilter = `
    SELECT *
    FROM gnss
    WHERE latitude != 0
      AND longitude != 0
      AND speed > 0
      AND time_resolved = 1
      AND gnss_fix_ok = 1
      AND eph < 10
      AND id > ?
      AND session = ?
    ORDER BY id;
  `;

  const queryWithoutIdFilter = `
    SELECT *
    FROM gnss
    WHERE latitude != 0
      AND longitude != 0
      AND speed > 0
      AND time_resolved = 1
      AND gnss_fix_ok = 1
      AND eph < 10
      AND session = ?
    ORDER BY id;
  `;

  const query =
    idResult && idResult.length > 0 ? queryWithIdFilter : queryWithoutIdFilter;
  const params =
    idResult && idResult.length > 0
      ? [idResult[0].id, gnssSessionId]
      : [gnssSessionId];

  return new Promise((resolve, reject) => {
    db.all(query, params, (err: unknown, rows: GnssConciseRecord[]) => {
      if (err) {
        console.error('Error fetching GNSS records:', err);
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
};

export const fetchLocationsForInterval = async (
  sessionId: string,
  startTime: string,
  endTime: string,
) => {
  const query = `
  SELECT * FROM gnss
  WHERE
    (strftime('%s', system_time) * 1000 + SUBSTR(system_time, 21, 3)) BETWEEN
    (strftime('%s', ?) * 1000 + SUBSTR(?, 21, 3)) AND
    (strftime('%s', ?) * 1000 + SUBSTR(?, 21, 3))
    AND latitude != 0
    AND longitude != 0
    AND speed > 0
    AND time_resolved = 1
    AND gnss_fix_ok = 1
    AND eph < 10
    AND session = ?
  ORDER BY id;
`;
  const db = await getFusionDb();

  return new Promise((resolve, reject) => {
    db.all(
      query,
      [startTime, startTime, endTime, endTime, sessionId],
      (err: unknown, rows: GnssConciseRecord[]) => {
        if (err) {
          console.error('Error fetching locations:', err);
          reject(err);
        } else {
          resolve(rows);
        }
      },
    );
  });
};

export const fetchLocationsForUtcTimeInterval = async (
  startTime: string,
  endTime: string,
) => {
  const query = `
  SELECT id, utc_time, latitude, longitude, altitude, speed AS estimated_speed, hdop, gdop, eph FROM gnss
  WHERE
    utc_time >= ?
    AND utc_time <= ?
    AND latitude != 0
    AND longitude != 0
    AND speed > 0
    AND time_resolved = 1
    AND gnss_fix_ok = 1
    AND eph < 10
  ORDER BY id;
`;
  const db = await getFusionDb();

  return new Promise((resolve, reject) => {
    db.all(
      query,
      [startTime, endTime],
      (err: unknown, rows: GnssConciseRecord[]) => {
        if (err) {
          console.error('Error fetching locations:', err);
          reject(err);
        } else {
          resolve(rows);
        }
      },
    );
  });
};

export const fetchGnssConciseRecordsAfterId = async ({
  id,
  limit,
}: {
  id: number;
  limit: number;
}): Promise<GnssConciseRecord[]> => {
  const query = `SELECT * FROM gnss WHERE latitude != 0 AND longitude != 0 AND speed > 0 AND time_resolved =  1 AND gnss_fix_ok =1 AND eph < 10 AND id > ? ORDER BY id ASC LIMIT ?`;
  const db = await getFusionDb();
  return new Promise((resolve, reject) => {
    db.all(query, [id, limit], (err: unknown, rows: GnssConciseRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const fetchGnssConciseRecordForId = async (
  id: number,
): Promise<GnssConciseRecord[]> => {
  const query = `SELECT * FROM gnss WHERE latitude != 0 AND longitude != 0 AND speed > 0 AND time_resolved =  1 AND gnss_fix_ok =1 AND eph < 10 AND id = ?`;
  const db = await getFusionDb();
  return new Promise((resolve, reject) => {
    db.all(query, [id], (err: unknown, rows: GnssConciseRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const fetchLocationForUTCTimestamp = async (
  utcTimestamp: string, // Given in ISO format example: '2025-02-03 19:13:07.311820214'
  sessionId: string,
): Promise<GnssConciseRecord[]> => {
  const query = `
    SELECT * FROM gnss
    WHERE
      ABS(
        (strftime('%s', utc_time) * 1000 + SUBSTR(utc_time, 21, 3)) -
        (strftime('%s', ?) * 1000 + SUBSTR(?, 21, 3))
      ) <= 500
      AND latitude != 0
      AND longitude != 0
      AND speed > 0
      AND time_resolved = 1
      AND gnss_fix_ok = 1
      AND eph < 10
      AND session = ?
    ORDER BY ABS(
      (strftime('%s', utc_time) * 1000 + SUBSTR(utc_time, 21, 3)) -
      (strftime('%s', ?) * 1000 + SUBSTR(?, 21, 3))
    )
    LIMIT 1;
  `;
  const db = await getFusionDb();

  return new Promise((resolve, reject) => {
    db.get(
      query,
      [utcTimestamp, utcTimestamp, sessionId, utcTimestamp, utcTimestamp],
      (err: unknown, row: GnssConciseRecord | undefined) => {
        if (err) {
          console.error(err);
          reject([]);
        } else {
          resolve(row ? [row] : []);
        }
      },
    );
  });
};
