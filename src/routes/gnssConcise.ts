import { Router } from 'express';
import { DateTime } from 'luxon';
import {
  fetchLastNValidGnssConciseRecords,
  fetchLastValidGnssConciseRecordsAfter,
  fetchLatestValidGnssConciseRecordForSession,
  fetchLocationForTimestamp,
  fetchLocationForUTCTimestamp,
  fetchLocationsForInterval,
  fetchLocationsForUtcTimeInterval,
} from 'sqlite/gnssConcise';
import { GnssConciseRecord } from 'types/sqlite';
import { isPrivateLocation } from 'util/privacy';
const router = Router();

router.get('/validGnssConcise/:n', async (req, res) => {
  const { n } = req.params;
  try {
    const rows = await fetchLastNValidGnssConciseRecords(Number(n));
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/latestValid', async (req, res) => {
  try {
    const row = await fetchLatestValidGnssConciseRecordForSession();

    // If no valid GNSS record found, return empty object (default behavior)
    if (!row || Object.keys(row).length === 0) {
      return res.send({});
    }

    const { latitude, longitude } = row;

    // Reject if coordinates are missing or invalid
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      console.warn('Invalid coordinates in latestValid record');
      return res.send({});
    }

    // Filter out private locations
    if (await isPrivateLocation(latitude, longitude)) {
      console.warn('Filtered out private location from latestValid');
      return res.send({});
    }

    res.send(row);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/validLocationForTimestamp', async (req, res) => {
  const { timestamp, sessionId } = req.query;

  try {
    if (!timestamp || !sessionId) {
      return res
        .status(400)
        .send({ error: 'Timestamp or session id is missing' });
    }

    const rows = await fetchLocationForTimestamp(
      timestamp as string,
      sessionId as string,
    );
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/validLocationForUTCTimestamp', async (req, res) => {
  const { utcTimestamp, sessionId } = req.query;

  try {
    if (!utcTimestamp || !sessionId) {
      return res
        .status(400)
        .send({ error: 'UTC timestamp or session id is missing' });
    }

    const rows = await fetchLocationForUTCTimestamp(
      utcTimestamp as string,
      sessionId as string,
    );
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.post('/gnssConciseForSession', async (req, res) => {
  const { lat, lon, gnssSessionId } = req.body;
  if (!lat || !lon || !gnssSessionId) {
    return res.status(400).send({
      error: 'lat, lon, and gnssSessionId are required for nav pvt session',
    });
  }
  try {
    const rows = await fetchLastValidGnssConciseRecordsAfter(
      lat,
      lon,
      gnssSessionId,
    );
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/locationsBetween', async (req, res) => {
  const { sessionId, startTime, endTime } = req.query;
  try {
    if (!sessionId || !startTime || !endTime) {
      return res
        .status(400)
        .send({ error: 'Session, Start time and End time are needed' });
    }

    const rows = await fetchLocationsForInterval(
      sessionId as string,
      startTime as string,
      endTime as string,
    );
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/locationsBetweenUtcTime', async (req, res) => {
  const { startTime, endTime } = req.query;
  try {
    if (!startTime || !endTime) {
      return res
        .status(400)
        .send({ error: 'Start time and End time are needed' });
    }

    const rows = await fetchLocationsForUtcTimeInterval(
      startTime as string,
      endTime as string,
    );

    // Filter out private or invalid coordinates
    const filteredRows: GnssConciseRecord[] = [];
    for (const row of rows as GnssConciseRecord[]) {
      const { latitude, longitude } = row;

      // Reject rows with invalid coordinates
      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        continue;
      }

      // Skip private locations
      const isPrivate = await isPrivateLocation(latitude, longitude);
      if (!isPrivate) {
        filteredRows.push(row);
      }
    }

    // Always return something (even if empty)
    res.send(filteredRows.length > 0 ? filteredRows : []);
  } catch (error) {
    console.error(error);
    res.status(500).send({ error });
  }
});

router.get('/validLocationForUtcTimestamp', async (req, res) => {
  const { utcTimeInEpochMs } = req.query;

  try {
    if (!utcTimeInEpochMs) {
      return res.status(400).send({ error: 'utcTimeInEpochMs missing' });
    }

    const millis = Number(utcTimeInEpochMs);
    if (isNaN(millis)) {
      return res
        .status(400)
        .send({ error: 'utcTimeInEpochMs must be a valid number' });
    }

    const timestamp = DateTime.fromMillis(millis, { zone: 'utc' });
    if (!timestamp.isValid) {
      return res.status(400).send({ error: 'Invalid UTC timestamp' });
    }

    // Format: 'yyyy-LL-dd HH:mm:ss.SSS000' => pad milliseconds to microseconds
    const format = "yyyy-LL-dd HH:mm:ss.SSS'000'";

    const startTime = timestamp.minus({ milliseconds: 500 }).toFormat(format);
    const endTime = timestamp.plus({ milliseconds: 500 }).toFormat(format);

    const rows = (await fetchLocationsForUtcTimeInterval(
      startTime,
      endTime,
    )) as GnssConciseRecord[];

    if (!rows.length) return res.send([]);

    const targetMillis = timestamp.toMillis();
    const closest = rows.reduce((prev, curr) => {
      const prevDiff = Math.abs(
        DateTime.fromISO(prev.utc_time).toMillis() - targetMillis,
      );
      const currDiff = Math.abs(
        DateTime.fromISO(curr.utc_time).toMillis() - targetMillis,
      );
      return currDiff < prevDiff ? curr : prev;
    });

    res.send([closest]);
  } catch (error) {
    console.error(error);
    res.status(500).send({ error });
  }
});

export default router;
