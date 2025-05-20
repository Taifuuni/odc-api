import { getDb, getFusionDb } from 'sqlite';
import { SensorAIEventRecord, VisionAIEventRecord } from 'types/sqlite';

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

export const fetchVisionAiEventsSince = async (
  timestamp: string,
): Promise<VisionAIEventRecord[]> => {
  const query = `SELECT * FROM ai_events_vision WHERE ts >= ? ORDER BY ts DESC`;

  const db = await getDb();
  return new Promise((resolve, reject) => {
    db.all(query, [timestamp], (err: unknown, rows: VisionAIEventRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const deleteVisionAiEventsSince = async (timestamp: string) => {
  const query = `DELETE FROM ai_events_vision WHERE ts >= ?`;
  const db = await getDb();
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
