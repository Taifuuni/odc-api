import { Router } from 'express';
import { fileExists } from 'util/index';
import { GPS_LATEST_SAMPLE } from 'config';
import { readFileSync } from 'fs';
import { jsonrepair } from 'jsonrepair';
import { getLatestGnssTime } from 'util/lock';
import { execSync } from 'child_process';

const router = Router();

router.get('/', (req, res) => {
  console.log('Received request for current time data');
  res.json(getLatestGnssTime() || Date.now());
});

/**
 * GET /time/latest
 * @description
 * Retrieves the most recent synchronized GNSS time sample, along with the current system uptime
 * at the time of the request.
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 *
 * @returns {void} Responds with JSON object containing GNSS time data and request uptime
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "syncd": {
 *     "system_time": "2025-05-05 17:46:37.593365157",
 *     "uptime_ms": 604185.101204,
 *     "utc_time": "2025-11-12 08:13:57.592856012"
 *   },
 *   "request_uptime_ms": 604370
 * }
 *
 * @example
 * // Error response (404 Not Found):
 * {
 *   "error": "Invalid time information"
 * }
 *
 * @example
 * // Error response (204 No Content):
 * // Returned when GPS sample file exists but is missing required fields
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Invalid time information"
 * }
 * // or
 * {
 *   "error": "Internal server error"
 * }
 *
 * @responseFields
 * - syncd.system_time (string): System timestamp when the GNSS sample was recorded
 * - syncd.uptime_ms (number): System uptime (in milliseconds) when the GNSS sample was recorded
 * - syncd.utc_time (string): UTC timestamp from GNSS time
 * - request_uptime_ms (number): System uptime (in milliseconds) at the moment of this API request, read from /proc/uptime
 */
router.get('/latest', async (req, res) => {
  console.log('Received request for latest time data');
  try {
    const exists = await fileExists(GPS_LATEST_SAMPLE);
    if (!exists) {
      console.warn('GPS latest sample file does not exist');
      return res.status(404).json({ error: 'GPS latest sample not found' });
    }

    // Read and parse the latest GNSS sample file
    const data = readFileSync(GPS_LATEST_SAMPLE, { encoding: 'utf-8' });
    console.log('Read GPS latest sample data:', data);
    let gpsSample: any;
    try {
      gpsSample = JSON.parse(jsonrepair(data));
    } catch (e) {
      console.warn('Failed to parse GPS latest sample:', e);
      return res.status(500).json({ error: 'Invalid GPS sample JSON' });
    }

    // Validate and extract time fields
    const { system_time, uptime_ms, utc_time } = gpsSample || {};

    if (
      system_time === undefined ||
      uptime_ms === undefined ||
      utc_time === undefined
    ) {
      return res.status(204).send(); // No content, valid file but missing fields
    }

    // Get request uptime from /proc/uptime
    let request_uptime_ms: number;
    try {
      const uptimeData = execSync('cat /proc/uptime', { encoding: 'utf-8' });
      const uptimeSeconds = parseFloat(uptimeData.split(' ')[0]);
      request_uptime_ms = uptimeSeconds * 1000;
    } catch (err) {
      console.warn('Failed to read /proc/uptime:', err);
      request_uptime_ms = -1; // fallback
    }

    res.json({
      syncd: {
        system_time,
        uptime_ms,
        utc_time,
      },
      request_uptime_ms,
    });
  } catch (error) {
    console.error('Error in /time/latest route:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
