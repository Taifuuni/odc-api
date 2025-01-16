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

export const fetchLastNValidNavPvtRecords = async (
  n: number,
): Promise<NavPvtRecord[]> => {
  const query = `SELECT * FROM nav_pvt WHERE lat_deg != 0 AND lon_deg != 0 AND g_speed_m_s > 0 AND fully_resolved =  1 AND gnss_fix_ok =1 AND h_acc_m < 10 ORDER BY id DESC LIMIT ?`;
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