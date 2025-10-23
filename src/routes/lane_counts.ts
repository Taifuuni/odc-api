import { Router } from 'express';
import {
  fetchLaneCountsWithTimestampRange,
  fetchLastNLaneCounts,
  fetchLaneCountsFromId,
} from 'sqlite/lane_counts';

export const router = Router();
export default router;

const GLOBAL_LIMIT = 1000;

function parseIntStrict(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^[+-]?\d+$/.test(value)) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * GET /lane_counts/
 * Optional query params:
 *   - since (number, ms) inclusive
 *   - until (number, ms) inclusive
 * Behavior:
 *   - If neither is provided, returns last 5000 rows by id desc.
 *   - If either/both provided, returns rows matching range ordered by ts asc.
 */
router.get('/', async (req, res) => {
  try {
    const since = parseIntStrict(req.query.since as string | undefined);
    const until = parseIntStrict(req.query.until as string | undefined);

    const data = await fetchLaneCountsWithTimestampRange(
      since,
      until,
      GLOBAL_LIMIT,
    );
    res.json(data);
  } catch (err) {
    console.error('lane_counts / error:', err);
    res.status(500).json({ error: 'Failed to fetch lane counts.' });
  }
});

/**
 * GET /lane_counts/last/:n
 * Returns the last N rows by ascending id.
 */
router.get('/last/:n', async (req, res) => {
  try {
    const n = parseIntStrict(req.params.n);
    if (n === undefined || n < 1) {
      return res
        .status(400)
        .json({ error: 'Invalid n. It must be a positive integer.' });
    }
    const data = await fetchLastNLaneCounts(Math.min(n, GLOBAL_LIMIT));
    res.json(data);
  } catch (err) {
    console.error('lane_counts /last/:n error:', err);
    res.status(500).json({ error: 'Failed to fetch last N lane counts.' });
  }
});

/**
 * GET /lane_counts/id/:id
 * Returns rows with id >= :id, ordered by ascending id.
 */
router.get('/id/:id', async (req, res) => {
  try {
    const id = parseIntStrict(req.params.id);
    if (id === undefined || id < 0) {
      return res
        .status(400)
        .json({ error: 'Invalid id. It must be a non-negative integer.' });
    }
    const data = await fetchLaneCountsFromId(id);
    res.json(data);
  } catch (err) {
    console.error('lane_counts /id/:id error:', err);
    res.status(500).json({ error: 'Failed to fetch lane counts from id.' });
  }
});
