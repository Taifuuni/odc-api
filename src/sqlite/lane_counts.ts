import { LaneCount } from 'types/sqlite';
import { getAsync, getDb } from './index';

export const fetchLaneCountsWithTimestampRange = async (
  since?: number,
  until?: number,
  limit?: number,
): Promise<LaneCount[]> => {
  try {
    let query = `SELECT * FROM lane_counts`;
    const params: Array<number> = [];

    if (since !== undefined && until !== undefined) {
      query += ` WHERE ts >= ? AND ts <= ?`;
      params.push(since, until);
    } else if (since !== undefined) {
      query += ` WHERE ts >= ?`;
      params.push(since);
    } else if (until !== undefined) {
      query += ` WHERE ts <= ?`;
      params.push(until);
    }

    if (since !== undefined || until !== undefined) {
      query += ` ORDER BY ts ASC`;
      if (limit !== undefined) {
        query += ` LIMIT ?`;
        params.push(limit);
      }
    } else {
      query += ` ORDER BY id ASC LIMIT ?`;
      params.push(limit ?? 1000);
    }

    const rows: any = await getAsync(query, params);
    return (rows || []) as LaneCount[];
  } catch (error) {
    console.error('Error fetchLaneCountsWithTimestampRange:', error);
    return [];
  }
};

export const fetchLastNLaneCounts = async (n: number): Promise<LaneCount[]> => {
  try {
    const query = `SELECT * FROM lane_counts
                    ORDER BY id DESC
                    LIMIT ?`;
    const rows: any = await getAsync(query, [n]);
    return (rows || []) as LaneCount[];
  } catch (error) {
    console.error('Error fetchLastNLaneCounts:', error);
    return [];
  }
};

export const fetchLaneCountsFromId = async (
  id: number,
): Promise<LaneCount[]> => {
  try {
    const query = `SELECT * FROM lane_counts
                    WHERE id >= ?
                    ORDER BY id ASC`;
    const rows: any = await getAsync(query, [id]);
    return (rows || []) as LaneCount[];
  } catch (error) {
    console.error('Error fetchLaneCountsFromId:', error);
    return [];
  }
};

export const fetchLatestLaneCountInfo = async (): Promise<{
  last_lane_count_id: number | null;
  last_ts: number | null;
}> => {
  const db = await getDb();
  return new Promise(resolve => {
    db.get(
      `SELECT * FROM lane_counts
        ORDER BY id ASC
        LIMIT 1`,
      [],
      (err: unknown, row: { id: number; ts: number } | undefined) => {
        if (err || !row) {
          if (err) console.error('Error fetchLatestLaneCountInfo:', err);
          resolve({ last_lane_count_id: null, last_ts: null });
        } else {
          resolve({ last_lane_count_id: row.id, last_ts: row.ts });
        }
      },
    );
  });
};
