import { getFusionDb } from "sqlite";
import { NavPvtRecord } from "types/sqlite";

export const fetchAiEventsSince = async (
  timestamp: string,
): Promise<NavPvtRecord[]> => {
  const query = `SELECT * FROM ai_events WHERE system_time >= ? ORDER BY id`;
  const db = await getFusionDb();
  return new Promise((resolve, reject) => {
    db.all(query, [timestamp], (err: unknown, rows: NavPvtRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};