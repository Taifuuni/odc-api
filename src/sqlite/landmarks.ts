import {
  Landmark,
  MapFeature,
  MergedLandmark,
  MapFeaturePositionContext,
} from 'types/motionModel';
import { Brackets } from 'typeorm';
import { getAppDataSource } from './index';
import { Landmarks } from '../entities/entities/Landmarks';
import { MapFeatures } from '../entities/entities/MapFeatures';
import { PackedFramekms } from '../entities/entities/PackedFramekms';
import { Framekms } from '../entities/entities/Framekms';

export const OVERALL_CONFIDENCE_THRESHOLD = 0.6;

export const fetchLandmarksWithMapFeatureData = async (
  frameKmId: number,
): Promise<MergedLandmark[]> => {
  try {
    const qb = getAppDataSource()
      .getRepository(Landmarks)
      .createQueryBuilder('landmarks')
      .innerJoin(MapFeatures, 'mf', 'landmarks.mapFeatureId = mf.id')
      .select('landmarks')
      .addSelect('mf.lat', 'mf_lat')
      .addSelect('mf.lon', 'mf_lon')
      .addSelect('mf.alt', 'mf_alt')
      .addSelect('mf.azimuth', 'mf_azimuth')
      .addSelect('mf.width', 'mf_width')
      .addSelect('mf.height', 'mf_height')
      .addSelect('mf.pos_confidence', 'mf_pos_confidence')
      .addSelect('mf.attributes', 'mf_attributes')
      .where('landmarks.framekmId = :frameKmId', { frameKmId })
      .andWhere('mf.overallConfidence >= :minConfidence', {
        minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
      });

    let rows: any = await qb.getRawMany();
    rows = unprefix(rows, 'landmarks');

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

function unprefix(rows: any[], prefix: string): any[] {
  const p = prefix + '_';
  return rows.map(row => {
    const newRow: any = {};
    for (const key of Object.keys(row)) {
      const unprefixedKey = key.startsWith(p) ? key.substring(p.length) : key;
      const finalKey = toSnake(unprefixedKey);
      newRow[finalKey] = row[key];
    }
    return newRow;
  });
}

export const fetchMapFeaturesByFrameKmId = async (
  frameKmId: number,
): Promise<MapFeature[]> => {
  try {
    const qb = getAppDataSource()
      .getRepository(MapFeatures)
      .createQueryBuilder('mf')
      .innerJoin(Landmarks, 'l', 'l.mapFeatureId = mf.id')
      .where('l.framekmId = :frameKmId', { frameKmId })
      .andWhere('mf.overallConfidence >= :minConfidence', {
        minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
      })
      .distinct(true);

    const entities = await qb.getRawMany();
    return unprefix(entities, 'mf') as unknown as MapFeature[];
  } catch (error) {
    console.error('Error fetching map features:', error);
    return [];
  }
};

// NOTE: This is the only function that returns type 'Landmarks' instead of 'Landmark'.
// In the future, we should migrate everything to use 'Landmarks' if possible
// due to better type safety.
export const getObservation = async (
  observationId: number,
): Promise<Landmarks | undefined> => {
  try {
    const landmark = await getAppDataSource()
      .getRepository(Landmarks)
      .findOneBy({ id: observationId });
    return landmark || undefined;
  } catch (error) {
    console.error('Error fetching observation:', error);
    return undefined;
  }
};

export const checkIfLandmarksReady = async (
  frameKmId: number,
): Promise<boolean> => {
  // check if all landmarks related to framekmId got mapFeatureId assigned
  try {
    const count = await getAppDataSource()
      .getRepository(Landmarks)
      .createQueryBuilder('l')
      .where('l.framekmId = :frameKmId', { frameKmId })
      .andWhere('l.mapFeatureId IS NULL')
      .andWhere("l.class_label NOT LIKE 'roadwork-%'")
      .getCount();
    return count === 0;
  } catch (err) {
    console.log(err);
    return false;
  }
};

function addClassFilterToQb(
  qb: any,
  classLabelSet: Set<string>,
  subClassFilter?: Record<string, Record<string, string | string[]>>,
): void {
  if (!classLabelSet || classLabelSet.size === 0) {
    return;
  }

  const classLabels = Array.from(classLabelSet);

  qb.andWhere(
    new Brackets((innerQb: any) => {
      for (let i = 0; i < classLabels.length; i++) {
        const classLabel = classLabels[i];
        const classParam = `classLabel${i}`;
        let condition = `class_label = :${classParam}`;
        const params: any = { [classParam]: classLabel };

        const subFilter = subClassFilter?.[classLabel];
        if (subFilter) {
          const allSubClassLabels: string[] = Object.values(subFilter).flatMap(
            val => (Array.isArray(val) ? val : [val]),
          );

          if (allSubClassLabels.length > 0) {
            const subConditions: string[] = [];
            for (let j = 0; j < allSubClassLabels.length; j++) {
              const subClassLabel = allSubClassLabels[j];
              if (typeof subClassLabel !== 'string') continue;

              const camel = toCamel(subClassLabel);
              const snake = toSnake(subClassLabel);
              const subParam1 = `subLabel${i}_${j}_1`;
              const subParam2 = `subLabel${i}_${j}_2`;

              subConditions.push(
                `(attributes LIKE :${subParam1} OR attributes LIKE :${subParam2})`,
              );
              params[subParam1] = `%${snake}%`;
              params[subParam2] = `%${camel}%`;
            }
            if (subConditions.length > 0) {
              condition += ` AND (${subConditions.join(' OR ')})`;
            }
          }
        }
        innerQb.orWhere(condition, params);
      }
    }),
  );
}

export const fetchLastLandmark = async (
  classLabelSet?: Set<string>,
  subClassFilter?: any,
): Promise<Landmark | undefined> => {
  try {
    const qb = getAppDataSource()
      .getRepository(Landmarks)
      .createQueryBuilder('l');

    if (classLabelSet && subClassFilter) {
      addClassFilterToQb(qb, classLabelSet, subClassFilter);
    }

    qb.select('l').addSelect('l.id', 'rowid').orderBy('l.id', 'DESC').limit(1);

    const row = await qb.getRawOne();
    if (!row) return undefined;

    const res = unprefix([row], 'l')[0];
    if (res.rowid && !res.id) {
      res.id = res.rowid;
    }
    return res as Landmark;
  } catch (err) {
    console.log(err);
    return undefined;
  }
};

export const fetchLastMapFeature = async (
  classLabelSet?: Set<string>,
  subClassFilter?: any,
): Promise<MapFeature | undefined> => {
  try {
    const qb = getAppDataSource()
      .getRepository(MapFeatures)
      .createQueryBuilder('mf')
      .select('mf')
      .addSelect(subQb => {
        return subQb
          .select('l.confidence')
          .from(Landmarks, 'l')
          .where('l.mapFeatureId = mf.id')
          .orderBy('l.ts', 'DESC')
          .limit(1);
      }, 'class_label_confidence')
      .where('mf.overallConfidence >= :minConfidence', {
        minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
      });

    // If classLabelSet is provided, filter by class_label
    if (classLabelSet && subClassFilter) {
      addClassFilterToQb(qb, classLabelSet, subClassFilter);
    }

    qb.orderBy('mf.id', 'DESC').limit(1);

    const result = await qb.getRawAndEntities();
    if (result.entities.length === 0) {
      return undefined;
    }

    const entity = result.entities[0];
    const raw = result.raw[0];

    const feature: any = {};
    for (const [key, value] of Object.entries(entity)) {
      feature[toSnake(key)] = value;
    }

    feature.class_label_confidence = raw.class_label_confidence;
    feature.rowid = entity.id;

    return feature as MapFeature;
  } catch (err) {
    console.log(err);
    return undefined;
  }
};

export const fetchLandmarksWithTimestampRange = async (
  since?: number,
  until?: number,
  limit?: number,
): Promise<Array<MapFeature & { ts: number }>> => {
  try {
    const qb = getAppDataSource()
      .getRepository(MapFeatures)
      .createQueryBuilder('mf')
      .innerJoin(Landmarks, 'l', 'l.mapFeatureId = mf.id')
      .select('mf')
      .addSelect('MAX(l.ts)', 'ts')
      .addSelect(subQb => {
        return subQb
          .select('l2.confidence')
          .from(Landmarks, 'l2')
          .where('l2.mapFeatureId = mf.id')
          .orderBy('l2.ts', 'DESC')
          .limit(1);
      }, 'class_label_confidence')
      .where('mf.overallConfidence >= :minConfidence', {
        minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
      });

    if (since !== undefined) {
      qb.andWhere('l.ts >= :since', { since });
    }
    if (until !== undefined) {
      qb.andWhere('l.ts <= :until', { until });
    }

    qb.groupBy('mf.id').orderBy('ts', 'ASC');

    if (limit !== undefined) {
      qb.limit(limit);
    }

    const rows = await qb.getRawMany();
    return unprefix(rows, 'mf') as Array<MapFeature & { ts: number }>;
  } catch (err) {
    console.error('Error fetching timestamp range:', err);
    throw err;
  }
};

export const countLandmarks = async (
  since?: number,
  until?: number,
): Promise<number> => {
  const repo = getAppDataSource().getRepository(Landmarks);
  const qb = repo.createQueryBuilder('landmarks');

  qb.where('landmarks.mapFeatureId IS NOT NULL');

  if (since !== undefined) {
    qb.andWhere('landmarks.ts >= :since', { since });
  }
  if (until !== undefined) {
    qb.andWhere('landmarks.ts <= :until', { until });
  }

  // We need distinct mapFeatureId count. TypeORM count(distinct) might need specific syntax or usage of count(DISTINCT column)
  // qb.select('COUNT(DISTINCT landmarks.mapFeatureId)', 'count');
  // const result = await qb.getRawOne();
  // return result ? parseInt(result.count, 10) : 0;

  // Let's use the explicit select
  const { count } = await qb
    .select('COUNT(DISTINCT landmarks.mapFeatureId)', 'count')
    .getRawOne();

  return count ? parseInt(count, 10) : 0;
};

export const fetchLandmarkById = async (
  id: number,
): Promise<(MapFeatures & { ts: number }) | null> => {
  const mfStatsQb = getAppDataSource()
    .createQueryBuilder()
    .select('mf.id', 'mf_id')
    .addSelect('MAX(l.ts)', 'ts')
    .addSelect(subQb => {
      return subQb
        .select('l2.confidence')
        .from(Landmarks, 'l2')
        .where('l2.mapFeatureId = mf.id')
        .orderBy('l2.ts', 'DESC')
        .limit(1);
    }, 'class_label_confidence')
    .from(MapFeatures, 'mf')
    .innerJoin(Landmarks, 'l', 'l.mapFeatureId = mf.id')
    .where('mf.id = :mfId')
    .andWhere('mf.overallConfidence >= :minConfidence')
    .groupBy('mf.id');

  mfStatsQb.setParameters({
    mfId: id,
    minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
  });

  const result = await mfStatsQb.getRawAndEntities();

  if (result.entities.length === 0) {
    return null;
  }
  const entities = result.entities as (MapFeatures & { ts: number })[];
  entities[0].ts = result.raw[0].ts;
  return entities[0];
};

export const fetchLastNLandmarks = async (
  n: number,
  classLabelSet?: Set<string>, // If classLabelSet is not provided, return any class_label
  subClassFilter?: any,
): Promise<Array<MapFeature & { ts: number }>> => {
  try {
    const qb = getAppDataSource()
      .getRepository(MapFeatures)
      .createQueryBuilder('mf')
      .select('mf')
      .addSelect(subQb => {
        return subQb
          .select('l.ts')
          .from(Landmarks, 'l')
          .where('l.mapFeatureId = mf.id')
          .orderBy('l.ts', 'DESC')
          .limit(1);
      }, 'ts')
      .addSelect(subQb => {
        return subQb
          .select('l.confidence')
          .from(Landmarks, 'l')
          .where('l.mapFeatureId = mf.id')
          .orderBy('l.ts', 'DESC')
          .limit(1);
      }, 'class_label_confidence')
      .where('mf.overallConfidence >= :minConfidence', {
        minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
      });

    // If classLabelSet is provided, filter by class_label
    if (classLabelSet && subClassFilter) {
      addClassFilterToQb(qb, classLabelSet, subClassFilter);
    }

    qb.orderBy('mf.id', 'DESC').limit(n);

    const rows = await qb.getRawMany();
    return (unprefix(rows, 'mf') as Array<MapFeature & { ts: number }>) || [];
  } catch (err) {
    console.error('Error fetching last N landmarks:', err);
    throw err;
  }
};

export const fetchLandmarksFromId = async (
  id: number,
  limit: number,
): Promise<Array<MapFeature & { ts: number }>> => {
  try {
    const qb = getAppDataSource()
      .getRepository(MapFeatures)
      .createQueryBuilder('mf')
      .innerJoin(Landmarks, 'l', 'l.mapFeatureId = mf.id')
      .select('mf')
      .addSelect('MAX(l.ts)', 'ts')
      .addSelect(subQb => {
        return subQb
          .select('l2.confidence')
          .from(Landmarks, 'l2')
          .where('l2.mapFeatureId = mf.id')
          .orderBy('l2.ts', 'DESC')
          .limit(1);
      }, 'class_label_confidence')
      .where('mf.id >= :id', { id })
      .andWhere('mf.overallConfidence >= :minConfidence', {
        minConfidence: OVERALL_CONFIDENCE_THRESHOLD,
      })
      .groupBy('mf.id')
      .orderBy('mf.id', 'ASC')
      .limit(limit);

    const rows = await qb.getRawMany();
    return (unprefix(rows, 'mf') as Array<MapFeature & { ts: number }>) || [];
  } catch (err) {
    console.error('Error fetching landmarks from id:', err);
    throw err;
  }
};

/**
 * Fetch all observations (landmarks) for a given mapFeatureId.
 */
export const fetchObservationsByLandmarkId = async (
  mapFeatureId: number,
): Promise<Landmark[]> => {
  try {
    const qb = getAppDataSource()
      .getRepository(Landmarks)
      .createQueryBuilder('l')
      .where('l.mapFeatureId = :mapFeatureId', { mapFeatureId });
    const rows = await qb.getRawMany();

    return unprefix(rows, 'l') as Landmark[];
  } catch (error) {
    console.error('Error fetching landmarks by mapFeatureId:', error);
    return [];
  }
};

export const fetchLandmarkPositionContextById = async (
  id: number,
  classLabelsSet: Set<string>,
): Promise<Array<MapFeaturePositionContext & { unix_timestamp: number }>> => {
  const classLabels = Array.from(classLabelsSet);

  try {
    // 1. Get the feature's cam_lat/cam_lon
    const feature = await getAppDataSource()
      .getRepository(MapFeatures)
      .createQueryBuilder('mf')
      .select(['mf.camLat', 'mf.camLon'])
      .where('mf.id = :id', { id })
      .andWhere('mf.classLabel IN (:...classLabels)', { classLabels })
      .getOne();

    if (!feature || feature.camLat === null || feature.camLon === null) {
      return [];
    }

    const { camLat, camLon } = feature;

    // Helper to find context in a specific table (packed_framekms or framekms)
    const getContextFromTable = async (tableName: string) => {
      const query = `
        WITH numbered AS (
          SELECT ROW_NUMBER() OVER () AS row_num, *
          FROM ${tableName}
        ),
        match_row AS (
          SELECT row_num
          FROM numbered
          WHERE latitude = ? AND longitude = ?
          LIMIT 1
        ),
        windowed AS (
          SELECT n.*
          FROM numbered n
          JOIN match_row mr ON n.row_num BETWEEN mr.row_num - 12 AND mr.row_num + 12
        ),
        validated AS (
          SELECT *,
                 LAG(fkm_id) OVER (ORDER BY row_num) AS prev_fkm_id
          FROM windowed
        )
        SELECT time AS unix_timestamp, latitude, longitude, altitude, speed AS estimated_speed, eph
        FROM validated
        WHERE prev_fkm_id IS NULL OR abs(fkm_id - prev_fkm_id) <= 1
      `;
      return await getAppDataSource().manager.query(query, [camLat, camLon]);
    };

    // Try packed_framekms first, then fallback to framekms
    let rows = await getContextFromTable('packed_framekms');
    if (rows.length === 0) {
      rows = await getContextFromTable('framekms');
    }

    return rows as Array<
      MapFeaturePositionContext & { unix_timestamp: number }
    >;
  } catch (err) {
    console.error('Error fetching position context:', id, err);
    throw err;
  }
};

export const fixMapFeatureAttributes = async (
  startId: number,
  oldValue: string,
  newValue: string,
): Promise<number> => {
  await getAppDataSource().manager.query(
    `UPDATE map_features
         SET attributes = replace(attributes, ?, ?)
       WHERE id >= ?`,
    [oldValue, newValue, startId],
  );
  // Need to get explicit changes count.
  // For sqlite, we can just run another query immediately?
  // Or we can assume strictness doesn't matter as much IF tests don't strictly assert return value (but they do).
  // Let's try to get changes.
  const [{ count }] = await getAppDataSource().manager.query(
    'SELECT changes() as count',
  );
  return count;
};

export async function deleteAllLandmarks(): Promise<void> {
  const ds = getAppDataSource();
  await ds.getRepository(Landmarks).clear();
  await ds.getRepository(MapFeatures).clear();
}

/**
 * Fetch all observations (landmarks) for a given mapFeatureId.
 */
export const fetchRoadworkObservations = async (
  startId: number,
): Promise<Landmark[]> => {
  try {
    const qb = getAppDataSource()
      .getRepository(Landmarks)
      .createQueryBuilder('l')
      .where("l.classLabel LIKE 'roadwork%'")
      .andWhere('l.mapFeatureId >= :startId', { startId });
    const rows = await qb.getRawMany();

    return unprefix(rows, 'l') as Landmark[];
  } catch (error) {
    console.error('Error fetching roadwork observations:', error);
    return [];
  }
};
