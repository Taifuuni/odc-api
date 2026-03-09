/**
 * @module routes/embeddings
 * @description
 * API endpoints for reading embeddings JSON files from the on-device cache.
 *
 * Files in the cache directory follow the naming convention:
 *   `<unix_timestamp_ms>_<lat>_<lon>.json`
 *
 * The available endpoints are:
 *
 * - **GET /**
 *   Returns all embedding JSON files whose filename timestamp falls within the
 *   optional `since` / `until` query range. If neither is provided, all files
 *   are returned.
 *
 * @example
 * // Retrieve all embeddings between two timestamps:
 * GET /embeddings?since=1715027100000&until=1716034612300
 */

import { EMBEDDINGS_CACHE_DIR } from 'config/bee';
import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';

const router = Router();

/**
 * Parse the leading numeric timestamp from a filename such as
 * "1715027100000_37.88949734255468_-122.09337339296127.json".
 * Returns `NaN` if the filename does not start with a valid integer.
 */
function parseTimestampFromFilename(filename: string): number {
  const match = filename.match(/^\d+/);
  if (!match) return NaN;
  return parseInt(match[0], 10);
}

/**
 * GET /embeddings
 * @description
 * Returns the parsed contents of all `.json` embedding files in
 * `/data/embeddings-cache` whose filename timestamp falls within the given
 * time range.
 *
 * @queryparam {string} [since] - Optional. Inclusive lower bound (Unix ms).
 * @queryparam {string} [until] - Optional. Inclusive upper bound (Unix ms).
 *
 * @returns {Array<Object>} Array of `{ filename, timestamp, data }` objects,
 *   sorted ascending by timestamp.
 *
 * @example
 * // Success response (200 OK):
 * [
 *   {
 *     "filename": "1715027100000_embeddings.json",
 *     "timestamp": 1715027100000,
 *     "data": { ... }
 *   }
 * ]
 *
 * @example
 * // Error response (400 Bad Request):
 * { "error": "Invalid 'since' parameter – must be a non-negative integer." }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * { "error": "Failed to read embeddings cache." }
 */
router.get('/', (req: Request, res: Response) => {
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
    if (!fs.existsSync(EMBEDDINGS_CACHE_DIR)) {
      return res.json([]);
    }

    const entries = fs.readdirSync(EMBEDDINGS_CACHE_DIR);

    const matched: { filename: string; timestamp_ms: number; data: unknown }[] =
      [];

    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;

      const ts = parseTimestampFromFilename(entry);
      if (isNaN(ts)) continue;

      if (since !== undefined && ts < since) continue;
      if (until !== undefined && ts > until) continue;

      const filePath = path.join(EMBEDDINGS_CACHE_DIR, entry);
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const data = JSON.parse(raw);
        matched.push({ filename: entry, timestamp_ms: ts, data });
      } catch (parseErr) {
        console.error(
          `embeddings: skipping unreadable file ${entry}:`,
          parseErr,
        );
      }
    }

    // Sort ascending by timestamp
    matched.sort((a, b) => a.timestamp_ms - b.timestamp_ms);

    return res.json(matched);
  } catch (err) {
    console.error('embeddings GET / error:', err);
    return res.status(500).json({ error: 'Failed to read embeddings cache.' });
  }
});

export default router;
