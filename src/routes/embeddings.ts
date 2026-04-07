/**
 * @module routes/embeddings
 * @description
 * API endpoints for reading embeddings stored on the device.
 */

import { Router, Request, Response } from 'express';
import { getAppDataSource } from 'sqlite';
import { Embeddings } from '../../src/entities/entities/Embeddings';

const router = Router();

/**
 * GET /embeddings
 *
 * @queryparam {number} [since] - Optional. Inclusive lower bound (Unix ms).
 * @queryparam {number} [until] - Optional. Inclusive upper bound (Unix ms).
 *
 * @returns {200} Array of embedding objects sorted ascending by `timestamp_ms`:
 *   `{ id, model_name, model_version, image_name, embeddings, classification, timestamp_ms, lat, lon }`
 * @returns {400} If `since` or `until` is negative, or `since` > `until`.
 * @returns {500} If the query fails.
 *
 * @example
 * // Success response (200 OK):
 * [
 *   {
 *     "id": 1,
 *     "model_name": "sign-classifier",
 *     "model_version": "1.0.0",
 *     "image_name": "frame_001.jpg",
 *     "embeddings": "[0.1, 0.4, ...]",
 *     "classification": "stop_sign",
 *     "timestamp_ms": 1715027100000,
 *     "lat": 37.889,
 *     "lon": -122.093
 *   }
 * ]
 *
 * @example
 * // Error response (400 Bad Request):
 * { "error": "Invalid 'since' parameter – must be a non-negative integer." }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * { "error": "Failed to read embeddings." }
 */
router.get('/', async (req: Request, res: Response) => {
  const since = parseInt(req.query.since as string) || 0;
  const until = parseInt(req.query.until as string) || Infinity;

  if (since < 0) {
    return res.status(400).json({
      error: "Invalid 'since' parameter – must be a non-negative integer.",
    });
  }

  if (until < 0) {
    return res.status(400).json({
      error: "Invalid 'until' parameter – must be a non-negative integer.",
    });
  }

  if (since > until) {
    return res.status(400).json({
      error: "'since' parameter must be earlier than 'until'",
    });
  }

  try {
    const repo = getAppDataSource().getRepository(Embeddings);

    const qb = repo.createQueryBuilder('e').orderBy('e.timestamp', 'ASC');

    if (since > 0) {
      qb.andWhere('e.timestamp >= :since', { since });
    }
    if (isFinite(until)) {
      qb.andWhere('e.timestamp <= :until', { until });
    }

    const rows = await qb.getMany();

    // Use 'timestamp_ms' as the canonical timestamp key.
    const result = rows.map(row => ({
      id: row.id,
      model_name: row.modelName,
      model_version: row.modelVersion,
      image_name: row.imageName,
      embeddings: JSON.parse(row.embeddings || '[]'),
      classification: row.classification,
      timestamp_ms: row.timestamp,
      lat: row.lat,
      lon: row.lon,
    }));

    return res.json(result);
  } catch (err) {
    console.error('embeddings GET / error:', err);
    return res.status(500).json({ error: 'Failed to read embeddings.' });
  }
});

export default router;
