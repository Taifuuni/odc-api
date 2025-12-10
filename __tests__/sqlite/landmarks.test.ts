import { Database } from 'sqlite3';
import * as fs from 'fs/promises';

import {
  fetchLandmarkById,
  fetchLandmarksFromId,
  fetchLandmarksWithMapFeatureData,
  fetchLandmarksWithTimestampRange,
  fetchLastLandmark,
  fetchLastMapFeature,
  fetchLastNLandmarks,
  OVERALL_CONFIDENCE_THRESHOLD,
} from 'sqlite/landmarks';

let db: Database;

const promisifyExec = async (db: Database, query: string) => {
  return new Promise<void>((resolve, reject) => {
    db.exec(query, err => {
      if (err) {
        console.error('Error executing query:', err);
        return reject(err);
      }
      resolve();
    });
  });
};

const setupDb = async () => {
  db = new Database(':memory:');
  const table_query = await fs.readFile(
    `${__dirname}/landmarks-test-db.sql`,
    'utf8',
  );
  await promisifyExec(db, table_query);
};

describe('fetchLandmarksWithTimestampRange', () => {
  beforeEach(setupDb);

  it('should return landmarks with timestamps in range', async () => {
    // Arbitrary times that are known to have 5 landmarks between them
    const startDate = 1746657950000;
    const endDate = 1746657990000;

    const landmarks = await fetchLandmarksWithTimestampRange(
      startDate,
      endDate,
      undefined,
      db,
    );
    expect(landmarks.length).toEqual(4);
    for (const landmark of landmarks) {
      expect(landmark.ts).toBeGreaterThanOrEqual(startDate);
      expect(landmark.ts).toBeLessThanOrEqual(endDate);
    }
  });

  it('should return empty array if no landmarks in range', async () => {
    const startDate = 0;
    const endDate = 1000;

    const landmarks = await fetchLandmarksWithTimestampRange(
      startDate,
      endDate,
      undefined,
      db,
    );
    expect(landmarks.length).toEqual(0);
  });

  it('should return only landmarks above the confidence threshold', async () => {
    const landmarks = await fetchLandmarksWithTimestampRange(
      undefined,
      undefined,
      undefined,
      db,
    );
    expect(landmarks.length).toBeGreaterThan(0);
    expect(landmarks.length).toEqual(36);
    for (const landmark of landmarks) {
      expect((landmark as any).overall_confidence).toBeGreaterThanOrEqual(
        OVERALL_CONFIDENCE_THRESHOLD,
      );
    }
  });
});

describe('fetchLandmarkById', () => {
  beforeEach(setupDb);

  it('should return landmark by id', async () => {
    const landmarkId = 15;
    const landmark = await fetchLandmarkById(landmarkId, db);
    expect(landmark).toBeDefined();
    expect(landmark?.id).toEqual(landmarkId);

    expect((landmark as any).overall_confidence).toBeGreaterThanOrEqual(
      OVERALL_CONFIDENCE_THRESHOLD,
    );
    expect(landmark).toEqual(
      expect.objectContaining({
        id: landmarkId,
        ts: expect.any(Number),
      }),
    );
  });

  it('should return null if landmark not found', async () => {
    const landmarkId = 9999; // Assuming this ID does not exist
    const landmark = await fetchLandmarkById(landmarkId, db);
    expect(landmark).toBeNull();
  });

  it('should return null if the landmark is below the confidence threshold', async () => {
    const landmarkId = 1;
    const landmark = await fetchLandmarkById(landmarkId, db);
    expect(landmark).toBeNull();
  });
});

describe('fetchLastMapFeature', () => {
  beforeEach(setupDb);

  it('should return the last landmark', async () => {
    const lastLandmark = await fetchLastMapFeature(undefined, undefined, db);
    expect(lastLandmark).toBeDefined();
    expect(lastLandmark?.id).toEqual(37);
  });

  it('should return undefined if no landmarks exist', async () => {
    await promisifyExec(db, 'DELETE FROM map_features');
    const lastLandmark = await fetchLastMapFeature(undefined, undefined, db);
    expect(lastLandmark).toBeUndefined();
  });

  // TODO: test with subclass filters
});

describe('fetchLastLandmark', () => {
  beforeEach(setupDb);
  it('should return the last landmark', async () => {
    const lastLandmark = await fetchLastLandmark(undefined, undefined, db);
    expect(lastLandmark).toBeDefined();
    expect(lastLandmark?.id).toEqual(418);
  });

  it('should return undefined if no landmarks exist', async () => {
    await promisifyExec(db, 'DELETE FROM landmarks');
    const lastLandmark = await fetchLastLandmark(undefined, undefined, db);
    expect(lastLandmark).toBeUndefined();
  });

  // TODO: test with subclass filters
});

describe('fetchLastNLandmarks', () => {
  beforeEach(setupDb);
  it('should return the last N landmarks', async () => {
    const numLandmarks = 5;
    const lastLandmarks = await fetchLastNLandmarks(
      numLandmarks,
      undefined,
      undefined,
      db,
    );
    expect(lastLandmarks).toBeDefined();
    expect(lastLandmarks.length).toEqual(5);
    expect(lastLandmarks[0].id).toEqual(37);
    expect(lastLandmarks[numLandmarks - 1].id).toEqual(33);
  });

  it('should return an empty array if no landmarks exist', async () => {
    await promisifyExec(db, 'DELETE FROM map_features');
    const lastLandmarks = await fetchLastNLandmarks(
      5,
      undefined,
      undefined,
      db,
    );
    expect(lastLandmarks).toEqual([]);
  });

  it('should return fewer than N landmarks if not enough exist', async () => {
    const numLandmarks = 100; // More than available
    const lastLandmarks = await fetchLastNLandmarks(
      numLandmarks,
      undefined,
      undefined,
      db,
    );
    expect(lastLandmarks).toBeDefined();
    expect(lastLandmarks.length).toEqual(36); // Total landmarks in the test DB
  });
});

describe('fetchLandmarksFromId', () => {
  beforeEach(setupDb);

  it('should return landmarks starting from a specific ID', async () => {
    const id = 33;
    const landmarks = await fetchLandmarksFromId(id, 100, db);
    expect(landmarks).toBeDefined();
    expect(landmarks.length).toBeGreaterThan(0);
  });

  it('should return an empty array if no landmarks exist after the given ID', async () => {
    const id = 9999; // Assuming this ID does not exist
    const landmarks = await fetchLandmarksFromId(id, 100, db);
    expect(landmarks).toEqual([]);
  });

  it('should return only 3 landmarks if limit is 3', async () => {
    const id = 33;
    const landmarks = await fetchLandmarksFromId(id, 3, db);
    expect(landmarks).toBeDefined();
    expect(landmarks.length).toEqual(3);
  });
});

describe('fetchLandmarksWithMapFeatureData', () => {
  beforeEach(setupDb);

  it('should return landmarks with map feature data', async () => {
    const landmarks = await fetchLandmarksWithMapFeatureData(2, db);
    expect(landmarks).toBeDefined();
    expect(landmarks.length).toBeGreaterThan(0);
    for (const landmark of landmarks) {
      expect(landmark.ts).toBeDefined();
      expect(landmark.id).toBeDefined();
      expect(landmark.class_label).toBeDefined();
    }
  });

  it('should return an empty array if no landmarks exist', async () => {
    await promisifyExec(db, 'DELETE FROM map_features');
    const landmarks = await fetchLandmarksWithMapFeatureData(2, db);
    expect(landmarks).toEqual([]);
  });
});
