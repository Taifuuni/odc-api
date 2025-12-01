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
 * @description
 * Retrieves lane count rows. If no filters are provided, returns the last 1000 rows by id (ascending).
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 *
 * @queryparam {string} [since] - Optional. Unix timestamp ms (inclusive). Return rows with ts >= since.
 * @queryparam {string} [until] - Optional. Unix timestamp ms (inclusive). Return rows with ts <= until.
 *
 * @returns {void} Responds with JSON array of lane count objects
 *
 * @example
 * // Success response (200 OK):
 * [
 *   {
 *     "id": 23,
 *     "ts": 1739373464,
 *     "image_name": "1739373454_391000_1128244.jpg",
 *     "cam_lat": 37.891717742293274,
 *     "cam_lon": -122.12098873508988,
 *     "count": 2
 *   }
 * ]
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Failed to fetch lane counts."
 * }
 *
 * @responseFields
 * - id (number): Unique row id
 * - ts (number): Observation timestamp (Unix epoch ms)
 * - image_name (string): Associated image filename
 * - cam_lat (number): Latitude of the dashcam
 * - cam_lon (number): Longitude of the dashcam
 * - count (number): Count of the lanes detected on the image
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
 * @description
 * Retrieves the last n lane count rows, ordered by ascending id (most recent first).
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 * @param {string} req.params.n - Number of rows to return (positive integer)
 *
 * @returns {void} Responds with JSON array of lane count objects
 *
 * @example
 * // Success response (200 OK):
 * [
 *   {
 *     "id": 23,
 *     "ts": 1739373464,
 *     "image_name": "1739373454_391000_1128244.jpg",
 *     "cam_lat": 37.891717742293274,
 *     "cam_lon": -122.12098873508988,
 *     "count": 2
 *   }
 * ]
 *
 * @example
 * // Error response (400 Bad Request):
 * {
 *   "error": "Invalid n. It must be a positive integer."
 * }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Failed to fetch last N lane counts."
 * }
 *
 * @responseFields
 * - id (number): Unique row id
 * - ts (number): Observation timestamp (Unix epoch ms)
 * - image_name (string): Associated image filename
 * - cam_lat (number): Latitude of the dashcam
 * - cam_lon (number): Longitude of the dashcam
 * - count (number): Count of the lanes detected on the image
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
 * @description
 * Retrieves all rows with id >= :id, ordered by ascending id.
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 * @param {string} req.params.id - Starting row id (inclusive)
 *
 * @returns {void} Responds with JSON array of lane count objects
 *
 * @example
 * // Success response (200 OK):
 * [
 *   {
 *     "id": 23,
 *     "ts": 1739373464,
 *     "image_name": "1739373454_391000_1128244.jpg",
 *     "cam_lat": 37.891717742293274,
 *     "cam_lon": -122.12098873508988,
 *     "count": 2
 *   }
 * ]
 *
 * @example
 * // Error response (400 Bad Request):
 * {
 *   "error": "Invalid id. It must be a non-negative integer."
 * }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Failed to fetch lane counts from id."
 * }
 *
 * @responseFields
 * - id (number): Unique row id
 * - ts (number): Observation timestamp (Unix epoch ms)
 * - image_name (string): Associated image filename
 * - cam_lat (number): Latitude of the dashcam
 * - cam_lon (number): Longitude of the dashcam
 * - count (number): Count of the lanes detected on the image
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
