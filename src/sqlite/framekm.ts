import { getAsync, runAsync } from './index';
import { FrameKM, FrameKmRecord } from 'types/sqlite';
import { distance } from 'util/geomath';
import { join } from 'path';
import {
  CAMERA_TYPE,
  FRAMES_ROOT_FOLDER,
  UNPROCESSED_FRAMEKM_ROOT_FOLDER,
} from 'config';
import { existsSync, promises } from 'fs';
import { isPrivateLocation } from 'util/privacy';
import { getConfig, getCutoffIndex, getDX } from './config';
import { CameraType } from 'types';

let minFrameKmId = 1;

export const isFrameKmComplete = async (): Promise<boolean> => {
  try {
    const unpackedFrameKmsInTable = await getUnpackedFrameKmsCount();
    return unpackedFrameKmsInTable > 1;
  } catch (error) {
    console.error('Error checking if framekm is complete:', error);
    return false;
  }
};

export const getFramesCount = async (): Promise<number> => {
  try {
    const row: any = await getAsync(
      'SELECT COUNT(*) AS count FROM framekms WHERE packed = 0;',
    );
    return row.length ? row[0].count : 0;
  } catch (error) {
    console.error('Error checking frames count:', error);
    return 0;
  }
};

export const getEstimatedProcessingTime = async (): Promise<number> => {
  try {
    // SQL query with conditional aggregation
    const query = `
      SELECT
        SUM(CASE WHEN speed <= 17 THEN 1 ELSE 0 END) AS speed_low,
        SUM(CASE WHEN speed > 17 THEN 1 ELSE 0 END) AS speed_high
      FROM framekms WHERE ml_model_hash IS NULL AND error IS NULL AND postponed != 1;
    `;
    const rows: any = await getAsync(query);

    // Assuming 'rows' will have a single record with the counts
    if (rows && rows.length > 0) {
      const speedLow = rows[0].speed_low || 0;
      const speedHigh = rows[0].speed_high || 0;
      return Math.round(speedLow * 0.6 + speedHigh * 0.3);
    }
    return 0;
  } catch (error) {
    console.error('Error checking frames count:', error);
    return 0;
  }
};

export const getUnpackedFrameKmsCount = async (): Promise<number> => {
  const query = `SELECT COUNT(DISTINCT fkm_id) AS distinctCount FROM framekms WHERE (ml_model_hash IS NOT NULL OR error IS NOT NULL) AND postponed = 0 AND landmarks_processed = 1 AND packed = 0;`;

  try {
    const row: any = await getAsync(query);
    return row.length ? row[0].distinctCount : 0;
  } catch (error) {
    console.error('Error checking distinct fkm_id count:', error);
    return 0;
  }
};

export const getFrameKmsCount = async (): Promise<number> => {
  const query = `SELECT COUNT(DISTINCT fkm_id) AS distinctCount FROM framekms;`;

  try {
    const row: any = await getAsync(query);
    return row.length ? row[0].distinctCount : 0;
  } catch (error) {
    console.error('Error checking distinct fkm_id count:', error);
    return 0;
  }
};

export const getFirstFrameKmId = async (): Promise<number | undefined> => {
  try {
    const query = `SELECT fkm_id FROM framekms WHERE postponed = 0 AND packed = 0 ORDER BY time LIMIT 1;`;
    const firstFkmIdRow: any = await getAsync(query);
    return firstFkmIdRow.length ? firstFkmIdRow[0].fkm_id : undefined;
  } catch (error) {
    console.error('Error fetching first fkm_id:', error);
    return undefined;
  }
};

export const getLastFrameKmId = async (): Promise<number | undefined> => {
  try {
    const query = `SELECT fkm_id FROM framekms WHERE packed = 0 ORDER BY time DESC LIMIT 1;`;
    const lastFkmIdRow: any = await getAsync(query);
    return lastFkmIdRow.length ? lastFkmIdRow[0].fkm_id : undefined;
  } catch (error) {
    console.error('Error fetching first fkm_id:', error);
    return undefined;
  }
};

export const getFirstPostponedFrameKm = async (): Promise<
  number | undefined
> => {
  try {
    const firstPostponed: any = await getAsync(
      `SELECT fkm_id AS firstFkmId FROM framekms WHERE postponed = 1 AND packed = 0 ORDER BY time LIMIT 1;`,
    );
    return firstPostponed.length ? firstPostponed[0].fkm_id : undefined;
  } catch (error) {
    console.error('Error fetching postponed fkm_id:', error);
    return undefined;
  }
};

export const postponeFrameKm = async (frameKmId: number): Promise<boolean> => {
  try {
    await runAsync('UPDATE framekms SET postponed = 1 WHERE fkm_id = ?;', [
      frameKmId,
    ]);
    return true;
  } catch (error) {
    console.error('Error clearing framekms table:', error);
    return false;
  }
};

export const postponeEndTrim = async (frameKmId: number): Promise<boolean> => {
  try {
    await runAsync('UPDATE framekms SET postponed = 2 WHERE fkm_id = ?;', [
      frameKmId,
    ]);
    return true;
  } catch (error) {
    console.error('Error postponing the end trim:', error);
    return false;
  }
};

export const restoreEndTrim = async (): Promise<boolean> => {
  try {
    await runAsync('UPDATE framekms SET postponed = 0 WHERE postponed = 2;');
    return true;
  } catch (error) {
    console.error('Error restoring the end trim:', error);
    return false;
  }
};

export const moveFrameKmBackToQueue = async (
  frameKmId: number,
): Promise<boolean> => {
  try {
    await runAsync(
      'UPDATE framekms SET postponed = 0, error = "" WHERE fkm_id = ?;',
      [frameKmId],
    );
    return true;
  } catch (error) {
    console.error('Error clearing framekms table:', error);
    return false;
  }
};

export const getFrameKm = async (
  fkmId: number | undefined,
  includePacked?: boolean,
): Promise<FrameKM> => {
  if (!fkmId) {
    return [];
  }

  let packed = '';
  if (!includePacked) {
    packed = 'AND packed = 0 ';
  }

  try {
    const rows = await getAsync(
      'SELECT * FROM framekms WHERE fkm_id = ? ' + packed + 'ORDER BY time;',
      [fkmId],
    );
    return rows as FrameKM;
  } catch (error) {
    console.error('Error fetching current framekm:', error);
    return [];
  }
};

export const getFrameKmByName = async (name: string): Promise<FrameKM> => {
  try {
    const rows = await getAsync(
      'SELECT * FROM framekms WHERE name = ? ORDER BY time;',
      [name],
    );
    return rows as FrameKM;
  } catch (error) {
    console.error('Error fetching current framekm:', error);
    return [];
  }
};

export const getPostponedEndTrim = async (): Promise<FrameKM> => {
  try {
    const rows = await getAsync(
      'SELECT * FROM framekms WHERE postponed = 2 ORDER BY time;',
    );
    return rows as FrameKM;
  } catch (error) {
    console.error('Error fetching current framekm:', error);
    return [];
  }
};

export const getAllFrameKms = async (): Promise<FrameKM> => {
  try {
    const rows = await getAsync(
      'SELECT * FROM framekms WHERE packed = 0 ORDER BY time DESC;',
    );
    return rows as FrameKM;
  } catch (error) {
    console.error('Error fetching current framekm:', error);
    return [];
  }
};

export const clearAll = async (): Promise<boolean> => {
  try {
    await runAsync('DELETE FROM framekms;');
    return true;
  } catch (error) {
    console.error('Error clearing framekms table:', error);
    return false;
  }
};

export const deleteFrame = async (
  imageName: string,
  imagePath: string,
): Promise<boolean> => {
  try {
    await runAsync('DELETE FROM framekms WHERE image_name = ?;', [imageName]);
    await promises.rm(join(imagePath, imageName));
    return true;
  } catch (error) {
    console.error('Error deleting framekm:', error);
    return false;
  }
};

export const markAsPacked = async (
  fkmId: number | undefined,
  lastPackedClock?: number,
  name = '',
): Promise<boolean> => {
  if (!fkmId) {
    console.error('No fkmId provided for deletion');
    return false;
  }

  let copySQL = `
    INSERT INTO packed_framekms
    SELECT * FROM framekms WHERE name = ?`;
  let updateSQL = 'UPDATE framekms SET packed=1, name=? WHERE fkm_id = ?';
  const args = [name, fkmId];

  if (lastPackedClock) {
    updateSQL += ' AND clock <= ?;';
    args.push(lastPackedClock);
  } else {
    copySQL += ';';
    updateSQL += ';';
  }

  try {
    await runAsync(updateSQL, args);
    console.log('Succesfully marked as packed: ', fkmId);
  } catch (error) {
    console.error('Error marking framekm:', error);
  }

  try {
    await runAsync(copySQL, [name]);
    await maintainPackedFrameKmTable();
  } catch (error) {
    console.error('Error copying rows:', error);
  }
  return true;
};

export const deleteFrameKmByName = async (name: string): Promise<boolean> => {
  if (!name) {
    console.error('No name provided for deletion');
    return false;
  }
  // Get fkm_id from any record with this name
  const rows: any = await getAsync(
    'SELECT fkm_id FROM framekms WHERE name = ?;',
    [name],
  );
  if (!rows || rows.length === 0) {
    console.error('No fkm_id found for name:', name);
    return false;
  }
  const fkmId = rows[0].fkm_id;

  const deleteSQL = 'DELETE FROM framekms WHERE name = ?';
  const args = [name];

  try {
    await runAsync(deleteSQL, args);
    console.log('Succesfully deleted: ', name);
  } catch (error) {
    console.error('Error deleting framekm:', error);
  }

  try {
    // figure if any rows left for this fkmId
    const results: any = await getAsync(
      'SELECT fkm_id FROM framekms WHERE fkm_id = ?;',
      [fkmId],
    );
    const rowsLeft = results && results.length > 0;

    // We can delete unprocessed FrameKM folder only if this FrameKM is fully processed
    if (!rowsLeft) {
      const framesFolder = join(UNPROCESSED_FRAMEKM_ROOT_FOLDER, String(fkmId));
      await promises.rmdir(framesFolder, { recursive: true });
    } else {
      console.log(
        'Ignoring deletion of unprocessed FrameKM folder, there are more frames to pack',
      );
    }
    return true;
  } catch (e: unknown) {
    console.error('Error deleting framekm folder:', e);
    return false;
  }
};

export const deleteFrameKm = async (
  fkmId: number | undefined,
  lastPackedClock?: number,
): Promise<boolean> => {
  if (!fkmId) {
    console.error('No fkmId provided for deletion');
    return false;
  }

  let deleteSQL = 'DELETE FROM framekms WHERE fkm_id = ? AND packed = 0';
  const args = [fkmId];

  if (lastPackedClock) {
    deleteSQL += ' AND clock <= ?;';
    args.push(lastPackedClock);
  } else {
    deleteSQL += ';';
  }

  try {
    await runAsync(deleteSQL, args);
    console.log('Succesfully deleted: ', fkmId);
  } catch (error) {
    console.error('Error deleting framekm:', error);
  }

  try {
    // We can delete unprocessed FrameKM folder only if this FrameKM is fully processed
    const results: any = await getAsync(
      'SELECT fkm_id FROM framekms WHERE fkm_id = ?;',
      [fkmId],
    );
    const rowsLeft = results && results.length > 0;

    if (!lastPackedClock && !rowsLeft) {
      const framesFolder = join(UNPROCESSED_FRAMEKM_ROOT_FOLDER, String(fkmId));
      await promises.rmdir(framesFolder, { recursive: true });
    } else {
      console.log(
        'Ignoring deletion of unprocessed FrameKM folder, there are more frames to pack',
      );
    }
    return true;
  } catch (e: unknown) {
    console.error('Error deleting framekm folder:', e);
    return false;
  }
};

export const checkMalformedFrameKms = async (): Promise<void> => {
  try {
    const rows: any = await getAsync(
      'SELECT rowid FROM framekms WHERE fkm_id IS NULL',
    );
    if (rows && rows.length) {
      console.warn('Found malformed framekm:', rows);
      await runAsync('DELETE FROM framekms WHERE rowid = ?;', [rows[0].rowid]);
    }
  } catch (error) {
    console.error('Error checking for malformed framekms:', error);
  }
};

export const maintainPackedFrameKmTable = async (): Promise<void> => {
  const maxRows = 5000;
  const checkRowCountSQL = `
    SELECT COUNT(*) AS row_count FROM packed_framekms;
  `;

  try {
    const result: any = await getAsync(checkRowCountSQL);
    if (result?.length) {
      const currentRowCount = result[0].row_count;
      if (currentRowCount && currentRowCount > maxRows) {
        const rowsToDelete = currentRowCount - maxRows;

        const deleteOldestSQL = `
          DELETE FROM packed_framekms WHERE image_name IN (
            SELECT image_name FROM packed_framekms ORDER BY time ASC LIMIT ?
          );
        `;
        await runAsync(deleteOldestSQL, [rowsToDelete]);
        console.log(
          `${rowsToDelete} old rows deleted from framekms to maintain row limit.`,
        );
      }
    }
  } catch (error) {
    console.error('Error maintaining packed_framekm table:', error);
  }
};

export const getLastTimestamp = async (): Promise<number> => {
  try {
    const lastRecord = await getLastRecord();
    return lastRecord?.time || 0;
  } catch (error) {
    console.error('Error fetching last timestamp:', error);
    return Date.now();
  }
};

export const getLastRecord = async (): Promise<any> => {
  try {
    const row: any = await getAsync(
      'SELECT * FROM framekms ORDER BY time DESC LIMIT 1;',
    );
    return row && row.length && row[0].fkm_id ? row[0] : undefined;
  } catch (error) {
    console.error('Error fetching last inserted record:', error);
    return null;
  }
};

export const getFirstRecord = async (): Promise<any> => {
  try {
    const row: any = await getAsync(
      'SELECT * FROM framekms ORDER BY time LIMIT 1;',
    );
    return row && row.length && row[0].fkm_id ? row[0] : undefined;
  } catch (error) {
    console.error('Error fetching last inserted record:', error);
    return null;
  }
};

// Returns either the last N records from framekm, or prev_framekm, or an empty array
export const getExistingFramesMetadata = async (limit = 3): Promise<any[]> => {
  try {
    const rows: any = await getAsync(
      `SELECT * FROM framekms ORDER BY time DESC LIMIT ${limit};`,
    );

    return rows ? rows.reverse() : [];
  } catch (error) {
    console.error('Error fetching frames:', error);
    return [];
  }
};

let metersTrimmed = 0;
let ignoreTrim = false;

export const ignoreTrimStart = () => {
  ignoreTrim = true;
};

export const addFramesToFrameKm = async (
  rows: FrameKmRecord[],
  force = false,
): Promise<void> => {
  console.log(
    'GOING TO ADD ' + rows.length + ' FRAMES. ' + (force ? ' FORCED!!' : ''),
  );
  const { isTripTrimmingEnabled, TrimDistance, FrameKmLengthMeters } =
    await getConfig([
      'isTripTrimmingEnabled',
      'TrimDistance',
      'FrameKmLengthMeters',
    ]);
  const DX = getDX();

  if (isTripTrimmingEnabled && metersTrimmed < TrimDistance) {
    if (ignoreTrim) {
      metersTrimmed = TrimDistance;
    } else {
      const framesLeftToTrim = Math.ceil((TrimDistance - metersTrimmed) / DX);
      const rowsToIgnore = rows.slice(0, framesLeftToTrim);
      metersTrimmed += rowsToIgnore.length * DX;
      rows = rows.slice(framesLeftToTrim);
      console.log('START TRIMMED ' + rowsToIgnore.length);
    }
  }

  if (rows.length) {
    return new Promise(async resolve => {
      const insertSQL = `
        INSERT INTO framekms (
          fkm_id, image_name, image_path, dx, acc_x, acc_y, acc_z, gyro_x, gyro_y, gyro_z,
          latitude, longitude, altitude, speed,
          hdop, gdop, pdop, tdop, vdop, xdop, ydop, orientation,
          time, system_time, satellites_used, dilution, eph, cno, pos_confidence, heading, clock, landmarks_processed, frame_idx, created_at
        ) VALUES `;

      let last = await getLastRecord();
      let batch: any[][] = [];

      async function flushBatch() {
        try {
          if (batch.length === 0) return;
          const startTime = Date.now();
          const numCols = batch[0].length;
          const rowPlaceholder = `(${Array(numCols).fill('?').join(',')})`;
          const allPlaceholders = Array(batch.length)
            .fill(rowPlaceholder)
            .join(',');

          const flatParams = batch.flat();

          const sql = insertSQL + allPlaceholders + ';';
          await runAsync(sql, flatParams);

          console.log(
            `Flushed batch of ${batch.length} rows in ${Date.now() - startTime}ms`,
          );
          batch = [];
        } catch (error: unknown) {
          console.error('Error flushing batch:', error);
        }
      }

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const row_ts = Math.round(Number(row.time));
        if (!row_ts) {
          console.log('WARNING: MALFORMED ROW DATA:', row);
          continue;
        }
        if (await isPrivateLocation(row.latitude, row.longitude)) {
          console.log('PRIVATE ZONE. Ignored');
          continue;
        }
        try {
          const framePath = join(FRAMES_ROOT_FOLDER, row.image_name);
          // const stat = await promises.stat(framePath);
          // if (stat.size < MIN_PER_FRAME_BYTES || stat.size > MAX_PER_FRAME_BYTES) {
          //   continue;
          // }
          let fkm_id = minFrameKmId;
          let frame_idx = 1;
          const cutoffIndex = getCutoffIndex(DX);

          if (last && last.fkm_id) {
            const lastFkmId = Number(last.fkm_id) || 1;
            if (lastFkmId > minFrameKmId) {
              minFrameKmId = lastFkmId;
            }
            const forceFrameKmSwitch = force && i === 0;
            fkm_id = forceFrameKmSwitch ? row_ts : lastFkmId;
            // sanity check for accidental insert of the wrong sample into framekm
            const distanceBetweenFrames = distance(last, row);
            if (row.dx !== last.dx) {
              fkm_id = row_ts;
            } else if (
              distanceBetweenFrames > DX * cutoffIndex &&
              !forceFrameKmSwitch
            ) {
              console.log(
                'Distance between frames is more than allowed: ' +
                  distanceBetweenFrames,
              );
              fkm_id = row_ts;
            }
            if (fkm_id === lastFkmId) {
              frame_idx = Number(last.frame_idx) + 1;
            }
            if (frame_idx > Math.round(FrameKmLengthMeters / DX)) {
              console.log('FRAMEKM IS COMPLETE!! SWITCHING TO NEXT ONE.');
              fkm_id = row_ts;
              frame_idx = 1;
            }
          } else {
            fkm_id = row_ts;
          }
          // Move frame
          const destination = join(
            UNPROCESSED_FRAMEKM_ROOT_FOLDER,
            String(fkm_id),
          );
          if (!existsSync(destination)) {
            await promises.mkdir(destination, { recursive: true });
          }
          last = {
            fkm_id,
            frame_idx,
            dx: row.dx,
            time: Math.round(Number(row.time)),
            latitude: row.latitude,
            longitude: row.longitude,
          };
          if (CAMERA_TYPE !== CameraType.Bee) {
            await promises.copyFile(
              framePath,
              join(destination, row.image_name),
            );
          } else {
            // Bee doesn't save frames to disk, they're in-memory,
            // But there're touched markers for every frame
            const checkTime = Date.now();
            const existsFrame = existsSync('/tmp/rgb/' + row.image_name);
            if (!existsFrame) {
              // Log for now, but we should handle this case
              console.log(
                'Frame DOES NOT EXIST ALREADY: ',
                row.image_name,
                'Took: ',
                Date.now() - checkTime,
                'ms',
              );
              // If we already have some frames in the batch, we should flush it
              await flushBatch();
              continue;
            }
          }
          console.log(
            'About to add frame: ',
            row.image_name,
            fkm_id,
            frame_idx,
          );

          const params = [
            fkm_id,
            row.image_name,
            destination,
            row.dx,
            row.acc_x,
            row.acc_y,
            row.acc_z,
            row.gyro_x,
            row.gyro_y,
            row.gyro_z,
            row.latitude,
            row.longitude,
            row.altitude,
            row.speed,
            row.hdop,
            row.gdop,
            row.pdop,
            row.tdop,
            row.vdop,
            row.xdop,
            row.ydop,
            row.orientation,
            Math.round(Number(row.time)),
            Math.round(Number(row.system_time)),
            row.satellites_used,
            row.dilution,
            row.eph,
            row.cno,
            row.pos_confidence,
            row.heading,
            row.clock || 0,
            CAMERA_TYPE === CameraType.Bee ? 0 : 1,
            frame_idx,
            Date.now(),
          ];
          batch.push(params);

          if (batch.length >= 5) {
            await flushBatch();
          }
        } catch (error) {
          console.error('Error adding row to framekm:', error);
        }
      }
      await flushBatch();
      resolve();
    });
  }
};

export const getFrameKmName = async (
  fkmId: number | undefined,
): Promise<string> => {
  try {
    if (!fkmId) {
      return '';
    }
    const rows: any = await getFrameKm(fkmId);
    if (rows.length) {
      let formattedTime;
      try {
        formattedTime = new Date(Math.round(Number(rows[0].time)))
          .toISOString()
          .replace(/[-:]/g, '')
          .replace('T', '_')
          .split('.')[0];
      } catch {
        return '';
      }
      return 'km_' + formattedTime;
    } else {
      // We can't generate FrameKM Name for empty FrameKM table
      return '';
    }
  } catch (e) {
    console.log('Error getting the name', e);
    return '';
  }
};
