import { getDb, getFusionDb } from 'sqlite';
import { Database } from 'sqlite3';
import { SensorAIEventRecord, VisionAIEventRecord } from 'types/sqlite';

const VISION_EVENTS_RETENTION_TIME_MS = 5 * 24 * 60 * 60 * 1000; // 5 days

export const fetchAiEventsSince = async (
  timestamp: string,
  sessionId: string,
): Promise<SensorAIEventRecord[]> => {
  const query = `SELECT * FROM ai_events WHERE system_time >= ? AND session = ? ORDER BY id`;
  const db = await getFusionDb();
  return new Promise((resolve, reject) => {
    db.all(
      query,
      [timestamp, sessionId],
      (err: unknown, rows: SensorAIEventRecord[]) => {
        if (err) {
          console.log(err);
          reject([]);
        } else {
          resolve(rows);
        }
      },
    );
  });
};

export const fetchVisionAiEventsSinceId = async (
  id: string,
): Promise<VisionAIEventRecord[]> => {
  const query = `SELECT * FROM ai_events_vision WHERE id > ? ORDER BY id ASC`;

  const db = await getDb();
  return new Promise((resolve, reject) => {
    db.all(query, [id], (err: unknown, rows: VisionAIEventRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const fetchLatestVisionEventId = async (): Promise<number> => {
  const query = `SELECT id FROM ai_events_vision ORDER BY ts DESC LIMIT 1`;
  const db = await getDb();
  return new Promise((resolve, reject) => {
    db.get(query, (err: unknown, row: { id: number }) => {
      if (err) {
        console.log(err);
        reject(0);
      } else {
        resolve(row?.id ?? 0);
      }
    });
  });
};

export const deleteOldVisionAiEvents = async (db: Database) => {
  const timestamp = String(Date.now() - VISION_EVENTS_RETENTION_TIME_MS);
  const query = `DELETE FROM ai_events_vision WHERE ts <= ?`;
  return new Promise((resolve, reject) => {
    db.run(query, [timestamp], (err: unknown) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve([]);
      }
    });
  });
};
