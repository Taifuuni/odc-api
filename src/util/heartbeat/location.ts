import { getConfig, setConfig } from 'sqlite/config';
import {
  fetchLastNValidGnssConciseRecords,
  fetchGnssConciseRecordsAfterId,
  fetchGnssConciseRecordForId,
} from 'sqlite/gnssConcise';
import { GnssConciseRecord } from 'types/sqlite';
import { latLngToCell } from 'h3-js';
import { getDashcamInfo, getSessionId } from 'util/index';
import { getAnonymousID } from 'sqlite/deviceInfo';
import { callHmApiWithGateway } from 'util/api';

export const LAST_HEART_BEAT_LOCATION_ID_KEY = 'lastHeartBeatLocationIdKey';
export const LAST_HEART_BEAT_LOCATION_SESSION_KEY =
  'lastHeartBeatLocationSessionKey';

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const filterEveryNMeters = (
  rows: GnssConciseRecord[],
  lastKnownSession: string,
  stepM = 8,
): GnssConciseRecord[] => {
  const sessionRows = rows.filter(r => r.session === lastKnownSession);
  if (!sessionRows.length) return [];

  // Find first finite distance
  let startIdx = -1;
  let firstD = 0;

  for (let i = 0; i < sessionRows.length; i++) {
    const d = sessionRows[i].distance_traveled_m;
    if (isFiniteNumber(d)) {
      startIdx = i;
      firstD = d; // <- d is number here
      break;
    }
  }
  if (startIdx === -1) return [];

  const out: GnssConciseRecord[] = [];

  let prevD: number = firstD;
  let nextTarget: number = firstD;

  for (let i = startIdx; i < sessionRows.length; i++) {
    const r = sessionRows[i];
    const d = r.distance_traveled_m;

    if (!isFiniteNumber(d)) continue;

    if (d < prevD) nextTarget = d;
    prevD = d;

    if (d >= nextTarget) {
      out.push(r);
      nextTarget += stepM;
    }
  }

  return out;
};

export const sendHeartBeatCellEvery8m = async (plugins: string[]) => {
  try {
    let lastLocationId: number | null = await getConfig(
      LAST_HEART_BEAT_LOCATION_ID_KEY,
    );
    let lastKnownSession: string = await getConfig(
      LAST_HEART_BEAT_LOCATION_SESSION_KEY,
    );

    //Check if last location Id sent to server is present in config
    if (!lastLocationId || !lastKnownSession) {
      const lastValidLocation: GnssConciseRecord[] | null =
        await fetchLastNValidGnssConciseRecords(1);
      if (!lastValidLocation) {
        throw 'sendHeartBeatCellEvery8m Error: Last valid location is not found in DB';
      }
      lastLocationId = lastValidLocation[0].id;
      lastKnownSession = lastValidLocation[0].session;
      await setConfig(LAST_HEART_BEAT_LOCATION_ID_KEY, lastLocationId);
      await setConfig(LAST_HEART_BEAT_LOCATION_SESSION_KEY, lastKnownSession);
    }

    //Check if last location Id sent to server is present in GNSS table
    const isLocationIdPresentInDb =
      await fetchGnssConciseRecordForId(lastLocationId);

    if (!isLocationIdPresentInDb || isLocationIdPresentInDb.length == 0) {
      const lastValidLocation: GnssConciseRecord[] | null =
        await fetchLastNValidGnssConciseRecords(1);
      if (!lastValidLocation) {
        throw 'sendHeartBeatCellEvery8m Error: Last valid location is not found in DB';
      }
      lastKnownSession = lastValidLocation[0].session;
      await setConfig(LAST_HEART_BEAT_LOCATION_SESSION_KEY, lastKnownSession);
    }
    //1. Fetch 1000 locations at max from the GNSS concise records table
    //2. Filter locations that are roughly 8m apart
    //3. Get H3l12 cells for the filtered locations
    //4. Upload H3L12 cells with timestamp to server
    const locationsAfterLastId = await fetchGnssConciseRecordsAfterId({
      id: lastLocationId,
      limit: 1000,
    });
    if (!locationsAfterLastId || locationsAfterLastId.length == 0) {
      console.log('sendHeartBeatCellEvery8m Log: No locations to process');
      return;
    }

    console.log(
      'sendHeartBeatCellEvery8m Log: Locations to process',
      locationsAfterLastId.length,
      locationsAfterLastId[0],
      locationsAfterLastId[locationsAfterLastId.length - 1],
    );

    const filteredLocations: GnssConciseRecord[] = filterEveryNMeters(
      locationsAfterLastId,
      locationsAfterLastId[0].session,
    );

    console.log(
      'sendHeartBeatCellEvery8m Log: filtered Locations to process',
      lastKnownSession,
      lastLocationId,
      filteredLocations.length,
      filteredLocations[0],
      filteredLocations[filteredLocations.length - 1],
    );

    const dashcamInfo = await getDashcamInfo();
    const unitId = await getAnonymousID();

    const cellsWithTimestamps = [
      filteredLocations.reduce(
        (acc, r) => {
          const ts = Date.parse(r.utc_time);
          if (
            Number.isFinite(r.latitude) &&
            Number.isFinite(r.longitude) &&
            Number.isFinite(ts)
          ) {
            acc.cells.push(latLngToCell(r.latitude, r.longitude, 12));
            acc.timestamps.push(ts);
          }
          return acc;
        },
        {
          cells: [] as string[],
          timestamps: [] as number[],
          id: filteredLocations[0].id,
        },
      ),
    ];

    console.log(
      'sendHeartBeatCellEvery8m Log: cellsWithTimestamps',
      cellsWithTimestamps.length,
      cellsWithTimestamps[0].cells.length,
      cellsWithTimestamps[0].timestamps.length,
      cellsWithTimestamps[0],
    );

    const payload = {
      pluginNames: plugins,
      dataType: 'traversal',
      unit: unitId,
      firmware: dashcamInfo.api_version || 'unknown',
      session: getSessionId(),
      payloads: cellsWithTimestamps,
    };

    const response = await callHmApiWithGateway(
      `/plugins/auditMultiplePlugins`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
        headers: { 'Content-Type': 'application/json' },
      },
    );

    if (response.status === 200 && filteredLocations.length > 0) {
      const lastSent = filteredLocations[filteredLocations.length - 1];
      await setConfig(LAST_HEART_BEAT_LOCATION_ID_KEY, lastSent.id);
      await setConfig(LAST_HEART_BEAT_LOCATION_SESSION_KEY, lastSent.session);
    } else if (response.status !== 200) {
      console.log(`Failed to send heartbeat to auditV2: ${response.status}`);
    }
  } catch (err) {
    console.log('sendHeartBeatCellEvery8m Error:', err);
  }
};
