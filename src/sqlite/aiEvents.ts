import { getFusionDb } from "sqlite";
import { AIEventRecord } from "types/sqlite";

export const fetchAiEventsSince = async (
  timestamp: string,
  sessionId: string
): Promise<AIEventRecord[]> => {
  const query = `SELECT * FROM ai_events WHERE system_time >= ? AND session = ? ORDER BY id`;
  const db = await getFusionDb();
  return new Promise((resolve, reject) => {
    db.all(query, [timestamp, sessionId], (err: unknown, rows: AIEventRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};