/**
 * @module routes/landmarks
 * @description
 * This module defines the Landmarks router for handling API endpoints related to the
 * object observations and associated landmarks.
 *
 * The available endpoints are:
 *
 * - **GET /latest**
 *   Retrieves the latest (last inserted) observations and landmarks by their rowid.
 *
 * - **GET /**
 *   Returns a list of landmarks joined with a representative timestamp from the
 *   related observations. It accepts two optional query parameters:
 *     - `since`: Unix timestamp to filter results from (inclusive).
 *     - `until`: Unix timestamp to filter results until (inclusive).
 *   If neither parameter is provided, the endpoint returns the last 5000 landmarks.
 *
 * - **GET /last/:n**
 *   Retrieves the last *n* landmarks (in descending order based on their internal id)
 *   along with the most recent associated observation timestamp.
 *   - **Parameters:**
 *       - `n` (path parameter): Specifies the number of landmarks to return.
 *
 * - **GET /id/:id**
 *   Retrieves all landmarks starting with the specified id (inclusive) along with their
 *   associated observation timestamps. If no landmark is found starting with the given id,
 *   the endpoint falls back to returning the last 5000 landmarks.
 *
 * All endpoints return data in JSON format.
 *
 * @example
 * // Retrieve landmarks with observation timestamps after 1715027100000 and before 1716034612300:
 * GET /?since=1715027100000&until=1716034612300
 */

import { Router } from 'express';
import FormData from 'form-data';
import {
  fetchLastLandmark,
  fetchLastMapFeature,
  fetchLandmarksWithTimestampRange,
  fetchLastNLandmarks,
  fetchLandmarksFromId,
  fetchObservationsByLandmarkId,
  fetchLandmarkPositionContextById,
  deleteAllLandmarks,
  getObservation,
  countLandmarks,
  toCamel,
  toSnake,
  fetchRoadworkObservations,
} from 'sqlite/landmarks';
import { Jimp } from 'jimp';
import concave from '@turf/concave';
import buffer from '@turf/buffer';
import convex from '@turf/convex';
import { point, featureCollection, lineString } from '@turf/helpers';
import type {
  Feature,
  FeatureCollection,
  Point,
  Polygon,
  MultiPolygon,
} from 'geojson';

import { existsSync, mkdirSync, readFileSync } from 'fs';
import { basename, join } from 'path';
import { CACHED_OBSERVATIONS_FOLDER } from 'config';
import { proxyFetch } from 'util/api';
import { isPrivateLocation } from 'util/privacy';
import { trackForLogging } from 'util/trackForLogging';
import { distance } from 'util/geomath';

const router = Router();
const GLOBAL_LIMIT = 5000;

const GENERIC_SIGN_LABEL = 'generic-sign';

const LANDMARK_FIELDS = [
  'id',
  'class_label',
  'class_label_confidence',
  'overall_confidence',
  'ts',
  'lat',
  'lon',
  'alt',
  'width',
  'height',
  'pos_confidence',
  'azimuth',
];

const USER_LANDMARK_CLASS_OUTPUTS = new Set([
  // EU
  'speed-sign',
  'turn-restriction',
  'turn-rules-eu',

  // US
  'regulatory-speed-sign',
  'turn-rules-sign',
  'turn-restriction-sign',

  // BOTH US and EU
  'roadwork-cone',
  'roadwork-post',
  'roadwork-panel',
  'roadwork-barrel',
  'roadwork-barricade',
  'stop-sign',
]);

// Trasnform these to be `generic-sign` class for plugin users
const USER_LANDMARK_CLASS_TRANSFORM_OUTPUTS = new Set([
  // EU
  'blue-polygon-sign',
  'blue-circle-sign',
  'general-yellow-sign',
  'warning-sign',

  // US
  'highway-sign',
  'one-way-sign',
  'vehicle-flow-sign',
  'advisory-speed-sign',

  // BOTH US AND EU
  'yield-sign',
  'do-not-enter-sign',
  'other-prohibitory-sign',
]);

const SUBCLASS_LANDMARK_FILTER: any = {
  'speed-sign': {
    speed_type: 'limitStart',
  },
  'turn-restriction': {
    turn_rule: ['noLeftTurn', 'noRightTurn', 'noUTurnNoLeftTurn', 'noUTurn'],
  },
  'turn-rules-eu': {
    turn_rule: ['noLeftTurn', 'noRightTurn', 'noUTurnNoLeftTurn', 'noUTurn'],
  },
  'turn-restriction-sign': {
    turn_rule: ['noLeftTurn', 'noRightTurn', 'noUTurnNoLeftTurn', 'noUTurn'],
  },
  'turn-rules-sign': {
    turn_rule: ['noLeftTurn', 'noRightTurn', 'noUTurnNoLeftTurn', 'noUTurn'],
  },
};

function filterAttributes(mf: any): any {
  const filtered: any = {};
  let attrs: Record<string, any> | undefined = undefined;
  if (mf.attributes) {
    if (typeof mf.attributes === 'string') {
      try {
        attrs = JSON.parse(mf.attributes);
      } catch {
        //
      }
    } else if (typeof mf.attributes === 'object') {
      attrs = mf.attributes;
    }
  }

  for (const f of LANDMARK_FIELDS) {
    if (mf[f] !== undefined) filtered[f] = mf[f];
  }
  if (attrs) {
    // keep original but also make a normalized lookup map
    const normalized: Record<string, any> = {};
    for (const [k, v] of Object.entries(attrs)) {
      normalized[k] = v;
    }
    filtered.attributes = normalized;
  }
  return filtered;
}

function maybeTransformGenericLandmark(landmark: any) {
  const isGenericClass = USER_LANDMARK_CLASS_TRANSFORM_OUTPUTS.has(
    landmark.class_label,
  );

  const maybeTransformSubclass =
    landmark.class_label in SUBCLASS_LANDMARK_FILTER;
  let isSubclassToOverride = false;
  if (maybeTransformSubclass) {
    isSubclassToOverride = true;
    const notGenericMap = SUBCLASS_LANDMARK_FILTER[landmark.class_label];
    const filtered = filterAttributes(landmark);
    for (const [k, v] of Object.entries(notGenericMap)) {
      const valsToNotTransform = (Array.isArray(v) ? v : [v]) as string[];
      if (valsToNotTransform.includes(toCamel(filtered.attributes[k]))) {
        isSubclassToOverride = false;
        break;
      }
    }
  }
  if (isGenericClass || isSubclassToOverride) {
    landmark.class_label = GENERIC_SIGN_LABEL;
    const filtered = filterAttributes(landmark);
    filtered.attributes = {};
    return filtered;
  }

  return landmark;
}

function filterLandmarks(landmarks: any[]): any[] {
  const out: any[] = [];

  for (const lm of landmarks) {
    // Override a subset of landmarks to appear as generic classes to plugins
    const maybeGeneric = maybeTransformGenericLandmark(lm);
    if (maybeGeneric.class_label === GENERIC_SIGN_LABEL) {
      out.push(maybeGeneric);
      continue;
    }
    const cls = lm.class_label;

    if (!USER_LANDMARK_CLASS_OUTPUTS.has(cls)) continue;

    const filtered = filterAttributes(lm);
    const attrs = filtered.attributes;
    if (!attrs) continue;
    const req = SUBCLASS_LANDMARK_FILTER[cls];
    if (req) {
      const keys = Object.keys(req);

      const matches = keys.every(k => {
        const expected = req[k];

        // generate both variants of key
        const camelK = toCamel(k);
        const snakeK = toSnake(k);

        // check if value matches directly or as normalized variant
        const actual = attrs[k] ?? attrs[camelK] ?? attrs[snakeK];

        if (actual == null) return false;

        // allow either snake or camel variant of the expected value
        return Array.isArray(expected)
          ? expected.some(
              e =>
                actual === e || actual === toCamel(e) || actual === toSnake(e),
            )
          : actual === expected ||
              actual === toCamel(expected) ||
              actual === toSnake(expected);
      });

      if (!matches) continue;
    }

    out.push(filtered);
  }

  return out;
}
/**
 * GET /landmarks/
 * @description Retrieves landmarks with an associated observation timestamp.
 * The endpoint supports optional filtering via two query parameters, `since` and `until`.
 * - If both are provided, it returns landmarks with timestamps between the given values.
 * - If only one is provided, it filters accordingly.
 * - If neither is provided, it returns the last 5000 landmarks.
 *
 * @queryparam {string} [since] - Optional. The lower bound (inclusive) for unix timestamp of landmark's first observation.
 * @queryparam {string} [until] - Optional. The upper bound (inclusive) for unix timestamp of landmark's first observation.
 *
 * @returns {Array<Object>} A list of landmark objects with an aggregated observation timestamp.
 */
router.get('/', async (req, res) => {
  try {
    const sinceParam = req.query.since as string;
    const untilParam = req.query.until as string;

    const since = sinceParam ? parseInt(sinceParam, 10) : undefined;
    const until = untilParam ? parseInt(untilParam, 10) : undefined;

    // If neither since nor until is provided, enforce the GLOBAL_LIMIT.
    const limit =
      since === undefined && until === undefined ? GLOBAL_LIMIT : undefined;
    const data = await fetchLandmarksWithTimestampRange(since, until, limit);
    res.send(filterLandmarks(data));
  } catch (error) {
    res.status(500).send({ error });
  }
});

/**
 * GET /landmark/count
 * @description Retrieves the number of landmarks that were first observed within a given time range.
 * The endpoint supports two optional query parameters: `since` and `until`.
 * - If `since` is provided, it filters landmarks observed at or after the timestamp.
 * - If `until` is provided, it filters landmarks observed at or before the timestamp.
 * - If neither is provided, it returns the total count of all landmarks.
 *
 * @queryparam {string} [since] - Optional. Lower bound (inclusive) for the unix timestamp.
 * @queryparam {string} [until] - Optional. Upper bound (inclusive) for the unix timestamp.
 *
 * @returns {Object} An object containing the count of matching landmarks.
 */
router.get('/count', async (req, res) => {
  try {
    const sinceParam = req.query.since as string | undefined;
    const untilParam = req.query.until as string | undefined;

    const since = sinceParam ? parseInt(sinceParam, 10) : undefined;
    const until = untilParam ? parseInt(untilParam, 10) : undefined;

    const count = await countLandmarks(since, until);
    res.send({ count });
  } catch (error) {
    console.error('Error in /landmark/count:', error);
    res.status(500).send({ error: 'Internal server error' });
  }
});

/**
 * GET /landmarks/last/:n
 * @description Retrieves the last N landmarks (with associated observation timestamps).
 *
 * @param {string} n - The number of recent landmark records to retrieve.
 *
 * @returns {Array<Object>} A list of landmark objects sorted by descending id order.
 */
router.get('/last/:n', async (req, res) => {
  try {
    const n = parseInt(req.params.n, 10);
    if (isNaN(n) || n < 1) {
      return res.status(400).send({ error: 'Invalid number provided' });
    }
    const data = await fetchLastNLandmarks(
      n,
      new Set([
        ...USER_LANDMARK_CLASS_OUTPUTS,
        ...USER_LANDMARK_CLASS_TRANSFORM_OUTPUTS,
      ]),
      SUBCLASS_LANDMARK_FILTER,
    );
    res.send(filterLandmarks(data));
  } catch (error) {
    res.status(500).send({ error });
  }
});

/**
 * GET /landmarks/id/:id
 * @description Retrieves all landmarks starting with the specified id (inclusive)
 * along with their associated observation timestamps
 *
 * @param {string} id - The starting landmark identifier.
 *
 * @returns {Array<Object>} A list of landmark objects.
 */
router.get('/id/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).send({ error: 'Invalid id provided' });
    }
    const landmarks = await fetchLandmarksFromId(id, GLOBAL_LIMIT);
    if (!landmarks || landmarks.length === 0) {
      return res.send([]);
    }
    res.send(filterLandmarks(landmarks));
  } catch (error) {
    res.status(500).send({ error });
  }
});

/**
 * GET /landmarks/latest
 * @description Retrieves the latest observation and landmark IDs from the database.
 * @returns {Object} JSON object containing:
 *  - `last_observation_id`: The rowid of the most recent observation.
 *  - `last_landmark_id`: The rowid of the most recent landmark.
 */
router.get('/latest', trackForLogging, async (req, res) => {
  try {
    const lastLandmark = await fetchLastMapFeature(
      USER_LANDMARK_CLASS_OUTPUTS,
      SUBCLASS_LANDMARK_FILTER,
    );

    // Check if results are undefined before accessing rowid
    const lastLandmarkId = lastLandmark ? lastLandmark.rowid : null;

    // Handle case where either ID is missing
    if (lastLandmarkId === null) {
      return res.status(404).send({
        error:
          'No observations or landmarks found within the given class label set.',
      });
    }

    // Send the results with last_observation_id and last_landmark_id
    res.send({
      last_landmark: filterAttributes(lastLandmark),
    });
  } catch (error) {
    console.error('Error fetching latest landmark or observation:', error);
    res
      .status(500)
      .send({ error: 'An error occurred while fetching the latest data.' });
  }
});

async function getObservationsImagePathsByLandmarkId(landmarkId: number) {
  const observations = await fetchObservationsByLandmarkId(landmarkId);
  console.log(observations.map(obs => obs.image_name));
  if (!observations.length) return [];

  const sortedObservations = observations.slice().sort((a, b) => a.ts - b.ts);

  const validPaths = [];
  for (const obs of sortedObservations) {
    const { image_name } = obs;
    const filePath = join(CACHED_OBSERVATIONS_FOLDER, image_name);
    if (existsSync(filePath)) {
      validPaths.push(filePath);
    }
  }
  return validPaths;
}

router.get('/images/:id', async (req, res) => {
  const landmarkId = parseInt(req.params.id, 10);
  if (isNaN(landmarkId)) {
    return res.status(400).send({ error: 'Invalid landmark_id' });
  }

  try {
    const images = await getObservationsImagePathsByLandmarkId(landmarkId);
    if (!images.length) {
      return res
        .status(404)
        .send({ error: `No images found for landmark ${landmarkId}` });
    }

    res.send(images);
  } catch (err) {
    console.error('Error in GET /images/:id:', err);
    res.status(500).send({ error: 'Failed to retrieve images' });
  }
});

router.post('/upload/:id', async (req, res) => {
  const landmarkId = parseInt(req.params.id, 10);
  const { url: targetUrl } = req.body;

  if (isNaN(landmarkId) || typeof targetUrl !== 'string' || !targetUrl) {
    return res
      .status(400)
      .send({ error: 'Must include landmark_id (number) and url (string)' });
  }

  try {
    let toUpload = await getObservationsImagePathsByLandmarkId(landmarkId);
    if (!toUpload.length) {
      return res.status(404).send({ error: 'No valid images found to upload' });
    }
    toUpload = toUpload.slice(0, 3);

    // ensure cache folder exists
    if (!existsSync(CACHED_OBSERVATIONS_FOLDER)) {
      mkdirSync(CACHED_OBSERVATIONS_FOLDER, { recursive: true });
    }

    const upload_status: any = {};
    for (const filePath of toUpload) {
      const form = new FormData();
      const image_name = basename(filePath);
      const fileBuf = readFileSync(filePath);
      form.append('image', fileBuf, {
        filename: image_name,
        contentType: 'image/jpeg',
      });

      try {
        const { status, body } = await proxyFetch(targetUrl, 'POST', form);
        if (status >= 200 && status < 300) {
          console.log(`Uploaded ${image_name}`);
          upload_status[image_name] = {
            uploaded: true,
            status,
            body,
          };
        } else {
          console.error(`Upload failed for ${image_name}:`, status, body);
          upload_status[image_name] = {
            uploaded: false,
            status,
            body,
          };
        }
      } catch (err) {
        console.error(`Error uploading ${image_name}:`, err);
        upload_status[image_name] = {
          uploaded: false,
          error: err,
        };
      }
    }

    res.send({ result: upload_status });
  } catch (err) {
    console.error('Error in POST /upload/:id:', err);
    res.status(500).send({ error: 'Failed to upload images' });
  }
});

/**
 * GET /landmarks/positionContext/:id
 * @description Retrieves position context of the specified map feature id
 *
 * @param {string} id - The map feature identifier.
 *
 * @returns {Array<Object>} A list of position objects.
 */
router.get('/positionContext/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).send({ error: 'Invalid id provided' });
    }
    const positions = await fetchLandmarkPositionContextById(
      id,
      new Set([
        ...USER_LANDMARK_CLASS_OUTPUTS,
        ...USER_LANDMARK_CLASS_TRANSFORM_OUTPUTS,
      ]),
    );
    if (!positions || positions.length === 0) {
      return res.status(404).send({
        error: 'Landmark or positions not found.',
      });
    }
    // Filter out invalid or private positions
    const filtered = [];
    for (const p of positions) {
      const { latitude, longitude } = p;

      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        console.warn('Skipping invalid coordinate in positionContext:', p);
        continue; // skip invalid rows
      }

      const isPrivate = await isPrivateLocation(latitude, longitude);
      if (!isPrivate) {
        filtered.push(p);
      }
    }

    // Return default (empty array) if all filtered out
    res.send(filtered.length > 0 ? filtered : []);
  } catch (error) {
    res.status(500).send({ error });
  }
});

// Delete all landmarks
router.delete('/deleteAll', async (req, res) => {
  const configPath = join('/data', 'external-plugin-config.json');

  try {
    const configRaw = readFileSync(configPath, 'utf8');
    const config = JSON.parse(configRaw);

    if (config.DEV_MODE !== 1) {
      return res
        .status(403)
        .json({ error: 'Not in dev mode. Deletion not allowed.' });
    }
  } catch (err) {
    // File not found or parsing error
    return res
      .status(403)
      .json({ error: 'Not in dev mode. Deletion not allowed.' });
  }

  try {
    await deleteAllLandmarks();
    res.status(200).json({ message: 'All landmarks deleted.' });
  } catch (err) {
    console.error('Error deleting records:', err);
    res.status(500).json({ error: 'Failed to delete landmarks' });
  }
});

router.get('/:id/chips', async (req, res) => {
  const landmarkId = parseInt(req.params.id, 10);
  if (isNaN(landmarkId)) {
    return res.status(400).json({ error: 'Invalid landmark ID' });
  }

  try {
    const observations = await fetchObservationsByLandmarkId(landmarkId);
    if (!observations || observations.length === 0) {
      return res
        .status(404)
        .json({ error: `No observations found for landmark ${landmarkId}` });
    }

    const chips = observations.map((obs: any) => ({
      chip_id: obs.id,
      path: `/landmarks/${landmarkId}/chips/${obs.id}`,
    }));

    return res.json(chips);
  } catch (error) {
    console.error(
      `Error in GET /landmarks/landmark/${landmarkId}/chips:`,
      error,
    );
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/:id/chips/:chip_id', async (req, res) => {
  const chipId = parseInt(req.params.chip_id, 10);
  if (isNaN(chipId)) {
    return res.status(400).send('Invalid chip ID');
  }

  try {
    const obs = await getObservation(chipId);
    if (!obs) {
      return res.status(404).send('Observation not found');
    }
    const { image_name, x1, y1, x2, y2 } = obs;

    const fullImagePath = join(CACHED_OBSERVATIONS_FOLDER, image_name);
    if (!existsSync(fullImagePath)) {
      return res.status(404).send('Base image not found');
    }

    const left = Math.max(0, Number(x1));
    const top = Math.max(0, Number(y1));
    const width = Math.max(1, Number(x2) - Number(x1));
    const height = Math.max(1, Number(y2) - Number(y1));
    const image: any = await Jimp.read(fullImagePath);
    const jpegBuffer = await image
      .crop({ x: left, y: top, w: width, h: height })
      .getBuffer('image/jpeg');
    res.set('Content-Type', 'image/jpeg');
    return res.send(jpegBuffer);
  } catch (error) {
    return res.status(500).send('Internal server error');
  }
});
interface LatLon {
  lat: number;
  lon: number;
}

router.get('/construction/zones', async (req, res) => {
  try {
    const rows = await fetchRoadworkObservations();
    if (!rows || rows.length === 0) {
      return res.json([]);
    }

    const zones: LatLon[][] = [];
    const zoneLabels: string[][] = [];
    const zoneIds: (number | null)[][] = [];
    let current_zone: LatLon[] = [];
    let current_labels: string[] = [];
    let current_ids: (number | null)[] = [];
    let prev_lat: number | null = null;
    let prev_lon: number | null = null;

    for (const row of rows) {
      const { lat, lon, class_label, map_feature_id } = row;
      if (prev_lat !== null && prev_lon !== null) {
        const dist = distance(
          { latitude: prev_lat, longitude: prev_lon },
          { latitude: lat, longitude: lon },
        );
        if (dist > 25) {
          if (current_ids.filter(id => id !== null).length > 0) {
            zones.push(current_zone);
            zoneLabels.push(current_labels);
            zoneIds.push(current_ids);
          }
          current_zone = [{ lat, lon }];
          current_labels = [class_label];
          current_ids = [map_feature_id];
        } else {
          current_zone.push({ lat, lon });
          current_labels.push(class_label);
          current_ids.push(map_feature_id);
        }
      } else {
        current_zone = [{ lat, lon }];
        current_labels = [class_label];
        current_ids = [map_feature_id];
      }
      prev_lat = lat;
      prev_lon = lon;
    }

    if (
      current_zone.length > 0 &&
      current_ids.filter(id => id !== null).length > 0
    ) {
      zones.push(current_zone);
      zoneLabels.push(current_labels);
      zoneIds.push(current_ids);
    }

    const zoneData: Feature<Polygon | MultiPolygon>[] = [];

    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      const labels = zoneLabels[i];
      const ids = zoneIds[i];

      const points: FeatureCollection<Point> = featureCollection(
        zone.map(({ lat, lon }) => point([lon, lat])),
      );

      let polygon: Feature<Polygon | MultiPolygon> | null =
        concave(points, { units: 'degrees', maxEdge: 0.0005 }) || null;

      if (!polygon) {
        if (zone.length === 1) {
          polygon = buffer(points.features[0], 1, { units: 'meters' }) || null;
        } else if (zone.length === 2) {
          const p1 = points.features[0];
          const p2 = points.features[1];
          const line = lineString([
            p1.geometry.coordinates,
            p2.geometry.coordinates,
          ]);

          // Buffer the line to create a capsule/polygon with 1m radius
          polygon = buffer(line, 1, { units: 'meters', steps: 64 }) || null;
          if (!polygon) polygon = convex(points) || null;
        } else {
          polygon =
            convex(points) ||
            buffer(points.features[0], 1, { units: 'meters' }) ||
            null;
        }
      }

      if (polygon) {
        // Count observations by label
        const observationCounts: Record<string, number> = {};
        const landmarkIds: Record<string, number[]> = {};

        for (let j = 0; j < labels.length; j++) {
          const label = labels[j];
          const id = ids[j];

          // Count occurrences
          observationCounts[label] = (observationCounts[label] || 0) + 1;

          // Add map_feature_id if not null
          if (id !== null) {
            if (!landmarkIds[label]) landmarkIds[label] = [];
            if (!landmarkIds[label].includes(id)) {
              landmarkIds[label].push(id);
            }
          }
        }

        polygon.properties = {
          observationCounts,
          landmarkIds,
        };

        zoneData.push(polygon);
      }
    }

    res.json(zoneData);
  } catch (error) {
    console.error('Error processing construction zones:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
