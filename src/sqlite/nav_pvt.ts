import { getSensorDb } from 'sqlite';
import { NavPvtRecord } from 'types/sqlite';

export const fetchLastNNavPvtRecords = async (
  n: number,
): Promise<NavPvtRecord[]> => {
  const query = `SELECT * FROM nav_pvt ORDER BY id DESC LIMIT ?`;
  const db = await getSensorDb();
  return new Promise((resolve, reject) => {
    db.all(query, [n], (err: unknown, rows: NavPvtRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const fetchNavPvtRecordsSince = async (
  timestamp: string,
): Promise<NavPvtRecord[]> => {
  const query = `SELECT * FROM nav_pvt WHERE system_time >= ? ORDER BY id LIMIT 1500`;
  const db = await getSensorDb();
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