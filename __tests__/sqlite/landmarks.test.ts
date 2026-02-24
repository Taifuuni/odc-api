import { DataSource } from 'typeorm';
import {
  checkIfLandmarksReady,
  countLandmarks,
  deleteAllLandmarks,
  fetchLandmarkById,
  fetchLandmarkPositionContextById,
  fetchLandmarksFromId,
  fetchLandmarksWithMapFeatureData,
  fetchLandmarksWithTimestampRange,
  fetchLastLandmark,
  fetchLastMapFeature,
  fetchLastNLandmarks,
  fetchMapFeaturesByFrameKmId,
  fetchObservationsByLandmarkId,
  fetchRoadworkObservations,
  fixMapFeatureAttributes,
  getObservation,
  OVERALL_CONFIDENCE_THRESHOLD,
} from '../../src/sqlite/landmarks';
import { Landmarks } from '../../src/entities/entities/Landmarks';
import { MapFeatures } from '../../src/entities/entities/MapFeatures';
import { PackedFramekms } from '../../src/entities/entities/PackedFramekms';
import { Framekms } from '../../src/entities/entities/Framekms';

// Mock getAppDataSource
const mockDataSource = new DataSource({
  type: 'sqlite',
  database: ':memory:',
  entities: [Landmarks, MapFeatures, PackedFramekms, Framekms],
  synchronize: true,
});

jest.mock('sqlite/index', () => ({
  getAppDataSource: () => mockDataSource,
}));

describe('landmarks sqlite tests', () => {
  let db: DataSource;

  beforeAll(async () => {
    db = await mockDataSource.initialize();
  });

  afterAll(async () => {
    if (db && db.isInitialized) {
      await db.destroy();
    }
  });

  beforeEach(async () => {
    // Clear tables
    if (db && db.isInitialized) {
      await db.synchronize(true); // Re-create schema and clear data
      const mfRepo = db.getRepository(MapFeatures);
      const lmRepo = db.getRepository(Landmarks);
    }
  });

  const createLandmark = async (
    id: number,
    ts: number,
    overallConf = 0.9,
    classLabel = 'test-label',
    framekmId = 1,
  ) => {
    await db.query(
      `INSERT INTO map_features (id, overall_confidence, class_label, lat, lon) VALUES (?, ?, ?, 0.0, 0.0)`,
      [id, overallConf, classLabel],
    );
    await db.query(
      `INSERT INTO landmarks (map_feature_id, ts, confidence, image_name, class_label, framekm_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, ts, 0.9, 'img.jpg', classLabel, framekmId],
    );
  };

  const populateTestDb = async () => {
    const start = 1746657950000;
    for (let i = 1; i <= 37; i++) {
      const ts = start - 10000 + i * 1000;
      await createLandmark(i, ts, 0.8, 'speed-limit');
    }

    await db.query(`DELETE FROM landmarks`);
    await db.query(`DELETE FROM map_features`);

    for (let i = 1; i <= 30; i++) {
      await createLandmark(i, 100000 + i * 1000);
    }

    await createLandmark(31, 1746657950000);
    await createLandmark(32, 1746657960000);
    await createLandmark(33, 1746657970000);
    await createLandmark(34, 1746657980000);
    await createLandmark(35, 1746658000000);

    await createLandmark(36, 1746658000000);
    await createLandmark(37, 1746658000000);
  };

  it('should return total count of landmarks', async () => {
    await populateTestDb();
    const count = await countLandmarks();
    expect(count).toBeGreaterThan(0);
    expect(count).toBe(37);
  });

  describe('fetchLandmarksWithMapFeatureData', () => {
    it('should return merged landmarks', async () => {
      await createLandmark(50, 1000, 0.9, 'test', 123);
      const res = await fetchLandmarksWithMapFeatureData(123);
      expect(res.length).toBe(1);
      expect(res[0].framekm_id).toBe(123);
      expect(res[0].mf_lat).toBeDefined();
    });
  });

  describe('fetchMapFeaturesByFrameKmId', () => {
    it('should return map features for framekm', async () => {
      await createLandmark(60, 1000, 0.9, 'test', 456);
      const res = await fetchMapFeaturesByFrameKmId(456);
      expect(res.length).toBe(1);
      expect(res[0].id).toBe(60);
    });
  });

  describe('getObservation', () => {
    it('should return a specific observation', async () => {
      await db.query(
        `INSERT INTO landmarks (id, ts, image_name, class_label) VALUES (500, 1000, 'img.jpg', 'test')`,
      );
      const res = await getObservation(500);
      expect(res).toBeDefined();
      expect(res?.id).toBe(500);
      expect(res?.imageName).toBe('img.jpg');
    });
  });

  describe('checkIfLandmarksReady', () => {
    it('should return true if all landmarks have map_feature_id', async () => {
      await db.query(
        `INSERT INTO landmarks (id, ts, image_name, class_label, framekm_id, map_feature_id) VALUES (600, 1000, 'img.jpg', 'test', 789, 10)`,
      );
      const ready = await checkIfLandmarksReady(789);
      expect(ready).toBe(true);
    });

    it('should return false if some landmarks missing map_feature_id', async () => {
      await db.query(
        `INSERT INTO landmarks (id, ts, image_name, class_label, framekm_id, map_feature_id) VALUES (601, 1000, 'img.jpg', 'test', 790, NULL)`,
      );
      const ready = await checkIfLandmarksReady(790);
      expect(ready).toBe(false);
    });
  });

  describe('fetchLastLandmark', () => {
    it('should return the last landmark', async () => {
      await db.query(
        `INSERT INTO landmarks (id, ts, image_name, class_label) VALUES (700, 1000, 'img1.jpg', 'test')`,
      );
      await db.query(
        `INSERT INTO landmarks (id, ts, image_name, class_label) VALUES (701, 2000, 'img2.jpg', 'test')`,
      );
      const last = await fetchLastLandmark();
      expect(last).toBeDefined();
      expect(last!.id).toBe(701);
    });
  });

  describe('fetchLastNLandmarks', () => {
    it('should return last N landmarks', async () => {
      await createLandmark(800, 1000);
      await createLandmark(801, 2000);
      const landmarks = await fetchLastNLandmarks(2);
      expect(landmarks.length).toBe(2);
      expect(landmarks[0].id).toBe(801);
    });
  });

  describe('fetchLandmarksFromId', () => {
    it('should return landmarks starting from id', async () => {
      await createLandmark(900, 1000);
      await createLandmark(901, 2000);
      const landmarks = await fetchLandmarksFromId(900, 10);
      expect(landmarks.length).toBe(2);
      expect(landmarks[0].id).toBe(900);
    });
  });

  describe('fetchObservationsByLandmarkId', () => {
    it('should return observations for a map feature', async () => {
      await createLandmark(1000, 1000);
      await db.query(
        `INSERT INTO landmarks (map_feature_id, ts, image_name, class_label) VALUES (1000, 2000, 'img2.jpg', 'test')`,
      );
      const observations = await fetchObservationsByLandmarkId(1000);
      expect(observations.length).toBe(2);
    });
  });

  describe('fetchLandmarksWithTimestampRange', () => {
    it('should return landmarks with timestamps in range', async () => {
      await populateTestDb();
      const startDate = 1746657950000;
      const endDate = 1746657990000;

      const landmarks = await fetchLandmarksWithTimestampRange(
        startDate,
        endDate,
      );
      expect(landmarks.length).toEqual(4);
      for (const landmark of landmarks) {
        expect(landmark.ts).toBeGreaterThanOrEqual(startDate);
        expect(landmark.ts).toBeLessThanOrEqual(endDate);
      }
    });

    it('should return empty array if no landmarks in range', async () => {
      await populateTestDb();
      const startDate = 0;
      const endDate = 1000;
      const landmarks = await fetchLandmarksWithTimestampRange(
        startDate,
        endDate,
      );
      expect(landmarks.length).toEqual(0);
    });
  });

  describe('fetchLandmarkById', () => {
    it('should return landmark by id', async () => {
      await createLandmark(15, 12345);
      const landmark = await fetchLandmarkById(15);
      expect(landmark).not.toBeNull();
      expect(landmark!.id).toBe(15);
    });

    it('should return null if not found', async () => {
      const landmark = await fetchLandmarkById(99999);
      expect(landmark).toBeNull();
    });
  });

  describe('fetchLastMapFeature', () => {
    it('should return last map feature', async () => {
      await createLandmark(100, 9999999999);
      const last = await fetchLastMapFeature();
      expect(last).toBeDefined();
      expect(last!.id).toBe(100);
    });
  });

  it('should fetch roadwork observations', async () => {
    await createLandmark(200, 1000, 0.9, 'roadwork-cone');
    await createLandmark(201, 1000, 0.9, 'roadwork-another-cone');
    await createLandmark(202, 1000, 0.9, 'something-unrelated');
    const res = await fetchRoadworkObservations(0);
    expect(res.length).toEqual(2);
    expect(res[0].class_label).toContain('roadwork');
  });

  it('should fetch roadwork observations from startId', async () => {
    await createLandmark(199, 1000, 0.9, 'roadwork-too-old');
    await createLandmark(200, 1000, 0.9, 'roadwork-cone');
    const res = await fetchRoadworkObservations(200);
    expect(res.length).toEqual(1);
    expect(res[0].class_label).toContain('roadwork');
  });

  describe('deleteAllLandmarks', () => {
    it('should delete all', async () => {
      await createLandmark(1, 1000);
      await deleteAllLandmarks();
      const count = await countLandmarks();
      expect(count).toBe(0);
    });
  });

  describe('fixMapFeatureAttributes', () => {
    it('should update attributes', async () => {
      await db.query(
        `INSERT INTO map_features (id, attributes, class_label, overall_confidence) VALUES (999, '{"color":"red"}', 'test', 0.9)`,
      );
      const affected = await fixMapFeatureAttributes(999, 'red', 'blue');
      const rows = await db.query(
        'SELECT attributes FROM map_features WHERE id=999',
      );
      expect(rows[0].attributes).toContain('blue');
    });
  });

  describe('fetchLandmarkPositionContextById', () => {
    it('should return context', async () => {
      // Setup packed_framekms and framekms
      await db.query(
        `INSERT INTO packed_framekms (fkm_id, image_name, latitude, longitude, time, speed, eph) VALUES (1, 'img1', 10.0, 10.0, 1000, 30, 0.5)`,
      );
      await db.query(
        `INSERT INTO map_features (id, cam_lat, cam_lon, class_label, overall_confidence, lat, lon) VALUES (10, 10.0, 10.0, 'sign', 0.9, 10.0, 10.0)`,
      );

      const res = await fetchLandmarkPositionContextById(10, new Set(['sign']));

      // Expect match (simple)
      expect(res.length).toBeGreaterThan(0);
      expect(res[0].latitude).toBe(10.0);
      expect(Math.floor(res[0].unix_timestamp)).toBe(1000);
    });
  });
});
