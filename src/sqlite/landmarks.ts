import {
  Landmark,
  MapFeature,
  MergedLandmark,
  MapFeaturePositionContext,
} from 'types/motionModel';
import { getAsync, getDb } from './index';
import { Database } from 'sqlite3';

export const OVERALL_CONFIDENCE_THRESHOLD = 0.6;

export const fetchLandmarksWithMapFeatureData = async (
  frameKmId: number,
  db?: Database,
): Promise<MergedLandmark[]> => {
  if (!db) {
    db = await getDb();
  }

  const query = `SELECT landmarks.*, map_features.lat as mf_lat, map_features.lon as mf_lon, map_features.alt as mf_alt, map_features.azimuth as mf_azimuth, map_features.width as mf_width, map_features.height as mf_height, map_features.pos_confidence as mf_pos_confidence, landmarks.attributes, map_features.attributes as mf_attributes 
                 FROM landmarks JOIN map_features ON landmarks.map_feature_id = map_features.id 
                 WHERE landmarks.framekm_id = ?
                  AND map_features.overall_confidence >= ?`;
  try {
    let rows: any = await getAsync(query, [
      frameKmId,
      OVERALL_CONFIDENCE_THRESHOLD,
      db,
    ]);

    rows = rows.map((landmark: any) => {
      if (landmark.attributes && landmark.attributes !== '') {
        try {
          landmark.attributes = JSON.parse(landmark.attributes);
        } catch (err) {
          console.log(err);
          landmark.attributes = {};
        }
      } else {
        landmark.attributes = {};
      }
      if (landmark.mf_attributes && landmark.mf_attributes !== '') {
        try {
          landmark.mf_attributes = JSON.parse(landmark.mf_attributes);
        } catch (err) {
          console.log(err);
          landmark.mf_attributes = {};
        }
      } else {
        landmark.mf_attributes = {};
      }
      return landmark;
    });
    return rows as MergedLandmark[];
  } catch (error) {
    console.error('Error fetching merged landmarks:', error);
    return [];
  }
};

export function toCamel(str: string): string {
  return str.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

export function toSnake(str: string): string {
  return str.replace(/([A-Z])/g, '_$1').toLowerCase();
}

export const fetchMapFeaturesByFrameKmId = async (
  frameKmId: number,
): Promise<MapFeature[]> => {
  const query = `
        SELECT DISTINCT map_features.*
        FROM map_features
        JOIN landmarks ON landmarks.map_feature_id = map_features.id
        WHERE landmarks.framekm_id = ?
          AND map_features.overall_confidence >= ?
    `;
  try {
    const rows = await getAsync(query, [
      frameKmId,
      OVERALL_CONFIDENCE_THRESHOLD,
    ]);
    return rows as MapFeature[];
  } catch (error) {
    console.error('Error fetching map features:', error);
    return [];
  }
};

export const getObservation = async (
  observationId: number,
): Promise<Landmark | undefined> => {
  const query = `SELECT * FROM landmarks WHERE id = ?`;
  try {
    const rows: any = await getAsync(query, [observationId]);
    return rows.length > 0 ? rows[0] : undefined;
  } catch (error) {
    console.error('Error fetching observation:', error);
    return undefined;
  }
};

export const checkIfLandmarksReady = async (
  frameKmId: number,
): Promise<boolean> => {
  // check if all landmarks related to framekm_id got map_feature_id assigned
  const query = `SELECT COUNT(*) as count FROM landmarks WHERE framekm_id = ? AND map_feature_id IS NULL AND class_label NOT LIKE 'roadwork-%'`;
  const args = [frameKmId];
  const db = await getDb();
  return new Promise(resolve => {
    db.get(query, args, (err: unknown, row: { count: number }) => {
      if (err) {
        console.log(err);
        resolve(false);
      } else {
        resolve(row.count === 0);
      }
    });
  });
};

function getClassFilterQuery(
  classLabelSet: Set<string>,
  subClassFilter?: Record<string, Record<string, string | string[]>>,
): { query: string; params: any[] } {
  if (!classLabelSet || classLabelSet.size === 0) {
    return { query: '', params: [] };
  }

  const classLabels = Array.from(classLabelSet);
  let query = '';
  const params: any[] = [];

  for (let i = 0; i < classLabels.length; i++) {
    const classLabel = classLabels[i];
    query += `${i > 0 ? 'OR ' : ''}(class_label = ? `;
    params.push(classLabel);

    const subFilter = subClassFilter?.[classLabel];
    if (subFilter) {
      // flatten all values (support arrays or single strings)
      const allSubClassLabels: string[] = Object.values(subFilter).flatMap(
        val => (Array.isArray(val) ? val : [val]),
      );

      if (allSubClassLabels.length > 0) {
        query += 'AND (';
        for (let j = 0; j < allSubClassLabels.length; j++) {
          const subClassLabel = allSubClassLabels[j];
          if (typeof subClassLabel !== 'string') continue; // skip invalid

          const camel = toCamel(subClassLabel);
          const snake = toSnake(subClassLabel);

          query += `${j > 0 ? ' OR ' : ''}(attributes LIKE ? OR attributes LIKE ?) `;
          params.push(`%${snake}%`);
          params.push(`%${camel}%`);
        }
        query += ')';
      }
    }

    query += ') ';
  }

  return { query, params };
}

export const fetchLastLandmark = async (
  classLabelSet?: Set<string>,
  subClassFilter?: any,
  db?: Database,
): Promise<Landmark | undefined> => {
  if (!db) {
    db = await getDb();
  }

  let query = `SELECT id AS rowid, * FROM landmarks`;
  const queryParams: any[] = [];

  if (classLabelSet && subClassFilter) {
    const { query: classQuery, params: classParams } = getClassFilterQuery(
      classLabelSet,
      subClassFilter,
    );
    if (classQuery) {
      query += ' WHERE ' + classQuery;
      queryParams.push(...classParams);
    }
  }

  query += ` ORDER BY id DESC LIMIT 1`;

  return new Promise(resolve => {
    db.get(query, [...queryParams], (err: unknown, row: Landmark) => {
      if (err) {
        console.log(err);
        resolve(undefined);
      } else {
        resolve(row);
      }
    });
  });
};

export const fetchLastMapFeature = async (
  classLabelSet?: Set<string>,
  subClassFilter?: any,
  db?: Database,
): Promise<MapFeature | undefined> => {
  if (!db) {
    db = await getDb();
  }

  let query = `
  SELECT
    mf.id AS rowid,
    mf.*,
    (
      SELECT l.confidence
      FROM landmarks l
      WHERE l.map_feature_id = mf.id
      ORDER BY l.ts DESC
      LIMIT 1
    ) AS class_label_confidence
  FROM map_features mf
  WHERE mf.overall_confidence >= ?
`;
  const queryParams: any[] = [];
  queryParams.push(OVERALL_CONFIDENCE_THRESHOLD);

  // If classLabelSet is provided, filter by class_label
  if (classLabelSet && subClassFilter) {
    const { query: classQuery, params: classParams } = getClassFilterQuery(
      classLabelSet,
      subClassFilter,
    );
    if (classQuery) {
      query += ' AND (' + classQuery + ')';
      queryParams.push(...classParams);
    }
  }

  query += ` ORDER BY id DESC LIMIT 1`;

  return new Promise(resolve => {
    db.get(query, [...queryParams], (err: unknown, row: MapFeature) => {
      if (err) {
        console.log(err);
        resolve(undefined);
      } else {
        resolve(row);
      }
    });
  });
};

export const fetchLandmarksWithTimestampRange = async (
  since?: number,
  until?: number,
  limit?: number,
  db?: Database,
): Promise<Array<MapFeature & { ts: number }>> => {
  if (!db) {
    db = await getDb();
  }
  let query = `
      SELECT mf.*, MAX(l.ts) as ts,
      (
      SELECT l2.confidence
      FROM landmarks l2
      WHERE l2.map_feature_id = mf.id
      ORDER BY l2.ts DESC
      LIMIT 1
    ) as class_label_confidence
      FROM map_features mf 
      JOIN landmarks l ON l.map_feature_id = mf.id 
      WHERE mf.overall_confidence >= ? 
    `;
  const args: (number | string)[] = [];
  args.push(OVERALL_CONFIDENCE_THRESHOLD);
  if (since !== undefined && until !== undefined) {
    query += ' AND l.ts >= ? AND l.ts <= ?';
    args.push(since, until);
  } else if (since !== undefined) {
    query += ' AND l.ts >= ?';
    args.push(since);
  } else if (until !== undefined) {
    query += ' AND l.ts <= ?';
    args.push(until);
  }
  query += ' GROUP BY mf.id ORDER BY ts ASC';
  if (limit !== undefined) {
    query += ' LIMIT ?';
    args.push(limit);
  }
  return new Promise((resolve, reject) => {
    db.all(query, args, (err, rows) => {
      if (err) {
        console.error('Error fetching timestamp range:', err);
        return reject(err);
      }
      resolve(rows as Array<MapFeature & { ts: number }>);
    });
  });
};

export const countLandmarks = async (
  since?: number,
  until?: number,
): Promise<number> => {
  const db = await getDb();
  let query: string;
  const args: (number | string)[] = [];

  if (since !== undefined || until !== undefined) {
    query = `
    SELECT COUNT(DISTINCT map_feature_id) AS count
      FROM landmarks
      WHERE map_feature_id IS NOT NULL
        ${since !== undefined ? 'AND ts >= ?' : ''}
        ${until !== undefined ? 'AND ts <= ?' : ''}
    `;

    if (since !== undefined) args.push(since);
    if (until !== undefined) args.push(until);
  } else {
    query = `
      SELECT COUNT(DISTINCT map_feature_id) AS count
      FROM landmarks
      WHERE map_feature_id IS NOT NULL
    `;
  }

  return new Promise((resolve, reject) => {
    db.get(query, args, (err, row: { count: number } | undefined) => {
      if (err) {
        console.error('Error fetching landmark count:', err);
        return reject(err);
      }
      resolve(row?.count ?? 0);
    });
  });
};

export const fetchLandmarkById = async (
  id: number,
  db?: Database,
): Promise<(MapFeature & { ts: number }) | null> => {
  if (!db) {
    db = await getDb();
  }
  const query = `
    SELECT
      mf.*,
      MAX(l.ts) as ts,
      (
        SELECT l2.confidence
        FROM landmarks l2
        WHERE l2.map_feature_id = mf.id
        ORDER BY l2.ts DESC
        LIMIT 1
      ) as class_label_confidence
    FROM map_features mf
    JOIN landmarks l ON l.map_feature_id = mf.id
    WHERE mf.id = ?
      AND mf.overall_confidence >= ?
    GROUP BY mf.id
    ORDER BY ts ASC
  `;
  return new Promise((resolve, reject) => {
    db.get(query, [id, OVERALL_CONFIDENCE_THRESHOLD], (err, row) => {
      if (err) {
        console.error('Error fetching landmark by id:', err);
        return reject(err);
      }
      resolve(row ? (row as MapFeature & { ts: number }) : null);
    });
  });
};

export const fetchLastNLandmarks = async (
  n: number,
  classLabelSet?: Set<string>, // If classLabelSet is not provided, return any class_label
  subClassFilter?: any,
  db?: Database,
): Promise<Array<MapFeature & { ts: number }>> => {
  if (!db) {
    db = await getDb();
  }

  let query = `
    SELECT
      mf.*,
      (
        SELECT l.ts
        FROM landmarks l
        WHERE l.map_feature_id = mf.id
        ORDER BY l.ts DESC
        LIMIT 1
      ) as ts,
      (
        SELECT l.confidence
        FROM landmarks l
        WHERE l.map_feature_id = mf.id
        ORDER BY l.ts DESC
        LIMIT 1
      ) as class_label_confidence
    FROM map_features mf WHERE mf.overall_confidence >= ?
  `;
  const queryParams: any[] = [];
  queryParams.push(OVERALL_CONFIDENCE_THRESHOLD);

  // If classLabelSet is provided, filter by class_label
  if (classLabelSet && subClassFilter) {
    const { query: classQuery, params: classParams } = getClassFilterQuery(
      classLabelSet,
      subClassFilter,
    );
    if (classQuery) {
      query += ' AND (' + classQuery + ')';
      queryParams.push(...classParams);
    }
  }

  query += `
    ORDER BY mf.id DESC
    LIMIT ?
  `;

  queryParams.push(n);

  return new Promise((resolve, reject) => {
    db.all(query, queryParams, (err, rows) => {
      if (err) {
        console.error('Error fetching last N landmarks:', err);
        return reject(err);
      }
      resolve(rows as Array<MapFeature & { ts: number }>);
    });
  });
};

export const fetchLandmarksFromId = async (
  id: number,
  limit: number,
  db?: Database,
): Promise<Array<MapFeature & { ts: number }>> => {
  if (!db) {
    db = await getDb();
  }
  const query = `
    SELECT
      mf.*,
      MAX(l.ts) as ts,
      (
        SELECT l2.confidence
        FROM landmarks l2
        WHERE l2.map_feature_id = mf.id
        ORDER BY l2.ts DESC
        LIMIT 1
      ) AS class_label_confidence
    FROM map_features mf
    JOIN landmarks l ON l.map_feature_id = mf.id
    WHERE mf.id >= ? AND mf.overall_confidence >= ?
    GROUP BY mf.id
    ORDER BY mf.id ASC
    LIMIT ?
  `;
  return new Promise((resolve, reject) => {
    db.all(query, [id, OVERALL_CONFIDENCE_THRESHOLD, limit], (err, rows) => {
      if (err) {
        console.error('Error fetching landmarks from id:', err);
        return reject(err);
      }
      resolve(rows as Array<MapFeature & { ts: number }>);
    });
  });
};

/**
 * Fetch all observations (landmarks) for a given map_feature_id.
 */
export const fetchObservationsByLandmarkId = async (
  mapFeatureId: number,
): Promise<Landmark[]> => {
  const query = `SELECT * FROM landmarks WHERE map_feature_id = ?`;
  try {
    const rows: any = await getAsync(query, [mapFeatureId]);
    return rows || [];
  } catch (error) {
    console.error('Error fetching landmarks by map_feature_id:', error);
    return [];
  }
};

export const fetchLandmarkPositionContextById = async (
  id: number,
  classLabelsSet: Set<string>,
): Promise<Array<MapFeaturePositionContext & { ts: number }>> => {
  // Convert the Set into a parameterized array for SQL
  const classLabels = Array.from(classLabelsSet);
  const placeholders = classLabels.map(() => '?').join(', ');

  const db = await getDb();
  const query = `
WITH feature AS (
  SELECT cam_lat AS lat, cam_lon AS lon
  FROM map_features
  WHERE id = ?
    AND class_label IN (${placeholders})
),

-- Use packed_framekms first
numbered_packed AS (
  SELECT ROW_NUMBER() OVER () AS row_num, *
  FROM packed_framekms
),
match_row AS (
  SELECT row_num
  FROM numbered_packed
  WHERE latitude = (SELECT lat FROM feature)
    AND longitude = (SELECT lon FROM feature)
  LIMIT 1
),
windowed AS (
  SELECT np.*
  FROM numbered_packed np
  JOIN match_row mr ON np.row_num BETWEEN mr.row_num - 12 AND mr.row_num + 12
),
validated AS (
  SELECT *,
         LAG(fkm_id) OVER (ORDER BY row_num) AS prev_fkm_id
  FROM windowed
),
final_rows AS (
  SELECT time AS unix_timestamp, latitude, longitude, altitude, speed AS estimated_speed, eph
  FROM validated
  WHERE prev_fkm_id IS NULL OR abs(fkm_id - prev_fkm_id) <= 1
)

-- Primary result from packed_framekms
SELECT * FROM final_rows

UNION ALL

-- Fallback to framekms only if packed_framekms has no match
SELECT unix_timestamp, latitude, longitude, altitude, estimated_speed, eph
FROM (
  WITH numbered_frame AS (
    SELECT ROW_NUMBER() OVER () AS row_num, *
    FROM framekms
  ),
  match_row AS (
    SELECT row_num
    FROM numbered_frame
    WHERE latitude = (SELECT lat FROM feature)
      AND longitude = (SELECT lon FROM feature)
    LIMIT 1
  ),
  windowed AS (
    SELECT nf.*
    FROM numbered_frame nf
    JOIN match_row mr ON nf.row_num BETWEEN mr.row_num - 12 AND mr.row_num + 12
  ),
  validated AS (
    SELECT *,
           LAG(fkm_id) OVER (ORDER BY row_num) AS prev_fkm_id
    FROM windowed
  )
  SELECT time AS unix_timestamp, latitude, longitude, altitude, speed AS estimated_speed, eph
  FROM validated
  WHERE prev_fkm_id IS NULL OR abs(fkm_id - prev_fkm_id) <= 1
) AS fallback
WHERE NOT EXISTS (SELECT 1 FROM match_row);
  `;

  return new Promise((resolve, reject) => {
    db.all(query, [id, ...classLabels], (err, rows) => {
      if (err) {
        console.error('Error fetching landmarks from id:', err);
        return reject(err);
      }
      resolve(rows as Array<MapFeaturePositionContext & { ts: number }>);
    });
  });
};

export const fixMapFeatureAttributes = async (
  startId: number,
  oldValue: string,
  newValue: string,
): Promise<number> => {
  const db = await getDb();
  return new Promise<number>((resolve, reject) => {
    db.run(
      `UPDATE map_features
         SET attributes = replace(attributes, ?, ?)
       WHERE id >= ?`,
      [oldValue, newValue, startId],
      function (err) {
        if (err) {
          reject(err);
        } else {
          // `this.changes` is the number of rows affected
          resolve(this.changes);
        }
      },
    );
  });
};

export async function deleteAllLandmarks(): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM landmarks');
  db.run('DELETE FROM map_features');
}

/**
 * Fetch all observations (landmarks) for a given map_feature_id.
 */
export const fetchRoadworkObservations = async (): Promise<Landmark[]> => {
  const query = `SELECT * FROM landmarks WHERE class_label LIKE 'roadwork%'`;
  try {
    const rows: any = await getAsync(query, []);
    return rows || [];
  } catch (error) {
    console.error('Error fetching roadwork observations:', error);
    return [];
  }
};
