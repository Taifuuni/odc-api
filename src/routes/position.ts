import { Router } from 'express';
import { fetchLatestValidGnssConciseRecordForSession } from 'sqlite/gnssConcise';
import { isPrivateLocation } from 'util/privacy';
const router = Router();

/**
 * GET /position/latest
 * @description
 * Retrieves the most recent position from the GNSS receiver.
 * Filters out invalid coordinates and private locations.
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 *
 * @returns {void} Responds with JSON object containing latest position or empty object
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "id": 9842,
 *   "utc_time": "2025-10-24 20:04:41.999665",
 *   "latitude": 37.7866631,
 *   "longitude": -122.3981371,
 *   "altitude": -19.985,
 *   "estimated_speed": 0.013,
 *   "hdop": 0.74,
 *   "gdop": 1.41,
 *   "eph": 0.842
 * }
 *
 * @example
 * // Empty response (200 OK) - No valid position or private location:
 * {}
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "..."
 * }
 *
 * @responseFields
 * - id (number): Internal row identifier
 * - utc_time (string): UTC timestamp of the GNSS fix
 * - latitude (number): Latitude in decimal degrees (WGS84)
 * - longitude (number): Longitude in decimal degrees (WGS84)
 * - altitude (number): Height in meters above the WGS84 reference ellipsoid
 * - estimated_speed (number): Estimated ground speed in meters per second (m/s)
 * - hdop (number): Horizontal dilution of precision
 * - gdop (number): Geometric dilution of precision
 * - eph (number): Estimated standard deviation of horizontal position error (meters)
 */
router.get('/latest', async (req, res) => {
  try {
    const row = await fetchLatestValidGnssConciseRecordForSession();

    // If no valid GNSS record found, return empty object (default behavior)
    if (!row || Object.keys(row).length === 0) {
      return res.send({});
    }

    const { latitude, longitude } = row;

    // Reject if coordinates are missing or invalid
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      console.warn('Invalid coordinates in latestValid record');
      return res.send({});
    }

    // Filter out private locations
    if (await isPrivateLocation(latitude, longitude)) {
      console.warn('Filtered out private location from latestValid');
      return res.send({});
    }

    res.send(row);
  } catch (error) {
    res.status(500).send({ error });
  }
});

export default router;
