import express from 'express';
import request from 'supertest';

jest.mock('sqlite/landmarks', () => ({
  fetchObservationsByLandmarkId: jest.fn(),
  getObservation: jest.fn(),
  fetchLandmarksWithTimestampRange: jest.fn(),
  fetchLastMapFeature: jest.fn(),
  fetchLastNLandmarks: jest.fn(),
  fetchLandmarksFromId: jest.fn(),
  fetchLandmarkPositionContextById: jest.fn(),
  deleteAllLandmarks: jest.fn(),
  countLandmarks: jest.fn(),
  fetchRoadworkObservations: jest.fn(),
  toCamel: (s: string) => s,
  toSnake: (s: string) => s,
}));

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs') as typeof import('fs');
  return {
    ...actualFs,
    existsSync: jest.fn(() => true),
    readFileSync: jest.fn(),
  };
});

jest.mock('jimp', () => ({
  Jimp: {
    read: jest.fn(),
  },
}));

jest.mock('util/api', () => ({
  proxyFetch: jest.fn(),
}));

jest.mock('util/privacy', () => ({
  isPrivateLocation: jest.fn(),
}));

jest.mock('services/pluginService', () => ({
  getUserPluginName: jest.fn(() => 'test-plugin'),
  isUserPluginEnabled: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('util/trackForLogging', () => ({
  trackForLogging: jest.fn((req, res, next) => next()),
}));

jest.mock('image-size', () => ({
  imageSize: jest.fn().mockReturnValue({ width: 1920, height: 1080 }),
}));

// Mock Turf modules if necessary, or let them run as actuals if they are pure logic
// For now, we assume they can run unmodified as they are utility libraries

import landmarksRouter from 'routes/landmarks';
import * as sqliteLandmarks from 'sqlite/landmarks';
import { Jimp } from 'jimp';
import { proxyFetch } from 'util/api';
import { isPrivateLocation } from 'util/privacy';
import imageSize from 'image-size';

const fetchObservationsByLandmarkId =
  sqliteLandmarks.fetchObservationsByLandmarkId as jest.Mock;
const getObservation = sqliteLandmarks.getObservation as jest.Mock;
const fetchLandmarksWithTimestampRange =
  sqliteLandmarks.fetchLandmarksWithTimestampRange as jest.Mock;
const fetchLastMapFeature = sqliteLandmarks.fetchLastMapFeature as jest.Mock;
const fetchLastNLandmarks = sqliteLandmarks.fetchLastNLandmarks as jest.Mock;
const fetchLandmarksFromId = sqliteLandmarks.fetchLandmarksFromId as jest.Mock;
const fetchLandmarkPositionContextById =
  sqliteLandmarks.fetchLandmarkPositionContextById as jest.Mock;
const deleteAllLandmarks = sqliteLandmarks.deleteAllLandmarks as jest.Mock;
const countLandmarks = sqliteLandmarks.countLandmarks as jest.Mock;
const fetchRoadworkObservations =
  sqliteLandmarks.fetchRoadworkObservations as jest.Mock;

const mockJimpRead = Jimp.read as jest.Mock;
const mockProxyFetch = proxyFetch as jest.Mock;
const mockIsPrivateLocation = isPrivateLocation as jest.Mock;

function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/landmarks', landmarksRouter);
  return app;
}

describe('landmarks routes – last image/chip behavior', () => {
  let app: express.Express;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /landmarks/images/:id', () => {
    it('returns only the last available image path', async () => {
      // Arrange: three observations with different timestamps & image names
      fetchObservationsByLandmarkId.mockResolvedValue([
        { id: 1, ts: 10, image_name: 'first.jpg' },
        { id: 2, ts: 20, image_name: 'second.jpg' },
        { id: 3, ts: 30, image_name: 'third.jpg' },
      ]);

      // Act
      const res = await request(app).get('/landmarks/images/123');

      // Assert
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      // only one image is returned
      expect(res.body).toHaveLength(1);
      // it should be the latest one
      expect(res.body[0]).toContain('third.jpg');
    });

    it('returns 404 when there are no images for the landmark', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([]);

      const res = await request(app).get('/landmarks/images/123');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: 'No images found for landmark 123',
      });
    });
  });

  describe('GET /landmarks/:id/chips', () => {
    it('returns only the last chip descriptor for a landmark', async () => {
      // Arrange: two observations -> two chips, but API should return only last one
      fetchObservationsByLandmarkId.mockResolvedValue([
        { id: 11, ts: 10, image_name: 'first.jpg' },
        { id: 12, ts: 20, image_name: 'second.jpg' },
      ]);

      const res = await request(app).get('/landmarks/999/chips');

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      // Only single chip is returned
      expect(res.body).toHaveLength(1);
      // Should correspond to the last observation
      expect(res.body[0]).toEqual({
        chip_id: 12,
        path: '/landmarks/999/chips/12',
        image_name: 'second.jpg',
      });
    });

    it('returns 404 when there are no observations for the landmark', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([]);

      const res = await request(app).get('/landmarks/999/chips');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: 'No observations found for landmark 999',
      });
    });
  });

  describe('GET /landmarks/', () => {
    it('returns a list of filtered landmarks', async () => {
      const mockData = [
        {
          id: 1,
          class_label: 'speed-sign',
          attributes: { speed_type: 'limitStart' },
        },
        {
          id: 2,
          class_label: 'roadwork-cone',
          attributes: {},
        },
      ];
      fetchLandmarksWithTimestampRange.mockResolvedValue(mockData);

      const res = await request(app).get('/landmarks');

      expect(res.status).toBe(200);
      expect(fetchLandmarksWithTimestampRange).toHaveBeenCalledWith(
        undefined,
        undefined,
        5000,
      );
      expect(res.body).toHaveLength(2);
      expect(res.body[0].id).toBe(1);
    });

    it('supports since and until params', async () => {
      fetchLandmarksWithTimestampRange.mockResolvedValue([]);

      await request(app).get('/landmarks?since=100&until=200');

      expect(fetchLandmarksWithTimestampRange).toHaveBeenCalledWith(
        100,
        200,
        undefined,
      );
    });

    it('returns 500 on database error', async () => {
      fetchLandmarksWithTimestampRange.mockRejectedValue(new Error('DB Error'));

      const res = await request(app).get('/landmarks');

      expect(res.status).toBe(500);
    });
  });

  describe('GET /landmarks/latest', () => {
    it('returns the last landmark', async () => {
      const mockLandmark = {
        rowid: 123,
        id: 123,
        class_label: 'stop-sign',
        attributes: {},
      };
      fetchLastMapFeature.mockResolvedValue(mockLandmark);

      const res = await request(app).get('/landmarks/latest');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        last_landmark: {
          id: 123,
          class_label: 'stop-sign',
          attributes: {},
        },
      });
    });

    it('returns 404 if no landmark found', async () => {
      fetchLastMapFeature.mockResolvedValue(undefined);

      const res = await request(app).get('/landmarks/latest');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error:
          'No observations or landmarks found within the given class label set.',
      });
    });

    it('returns 500 on error', async () => {
      fetchLastMapFeature.mockRejectedValue(new Error('DB failure'));

      const res = await request(app).get('/landmarks/latest');

      expect(res.status).toBe(500);
    });
  });

  describe('GET /landmarks/last/:n', () => {
    it('returns the last N landmarks', async () => {
      const mockData = [
        { id: 10, class_label: 'stop-sign', attributes: {} },
        { id: 9, class_label: 'stop-sign', attributes: {} },
      ];
      fetchLastNLandmarks.mockResolvedValue(mockData);

      const res = await request(app).get('/landmarks/last/2');

      expect(res.status).toBe(200);
      expect(fetchLastNLandmarks).toHaveBeenCalledWith(
        2,
        expect.any(Set),
        expect.any(Object),
      );
      expect(res.body).toHaveLength(2);
    });

    it('returns 400 for invalid N', async () => {
      await request(app).get('/landmarks/last/abc').expect(400);
      await request(app).get('/landmarks/last/0').expect(400);
    });

    it('returns 500 on error', async () => {
      fetchLastNLandmarks.mockRejectedValue(new Error('DB failure'));
      await request(app).get('/landmarks/last/5').expect(500);
    });
  });

  describe('GET /landmarks/id/:id', () => {
    it('returns landmarks starting from ID', async () => {
      const mockData = [
        { id: 100, class_label: 'stop-sign', attributes: {} },
        { id: 101, class_label: 'stop-sign', attributes: {} },
      ];
      fetchLandmarksFromId.mockResolvedValue(mockData);

      const res = await request(app).get('/landmarks/id/100');

      expect(res.status).toBe(200);
      // default limit is 5000
      expect(fetchLandmarksFromId).toHaveBeenCalledWith(100, 5000);
      expect(res.body).toHaveLength(2);
    });

    it('returns 400 for invalid ID', async () => {
      await request(app).get('/landmarks/id/abc').expect(400);
    });

    it('returns empty array if not found', async () => {
      fetchLandmarksFromId.mockResolvedValue([]);
      const res = await request(app).get('/landmarks/id/9999');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('returns 500 on error', async () => {
      fetchLandmarksFromId.mockRejectedValue(new Error('DB failure'));
      await request(app).get('/landmarks/id/5').expect(500);
    });
  });

  describe('GET /landmarks/boundingBox/:id', () => {
    it('returns bounding box with confidence, timestamp, and camera position for the last observation', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([
        {
          id: 1,
          ts: 100,
          image_name: 'old.jpg',
          x1: 5,
          x2: 15,
          y1: 5,
          y2: 15,
          confidence: 0.8,
          cam_lat: 37.0,
          cam_lon: -122.0,
          cam_heading: 90.0,
        },
        {
          id: 2,
          ts: 200,
          image_name: 'test.jpg',
          x1: 10,
          x2: 20,
          y1: 10,
          y2: 20,
          confidence: 0.95,
          cam_lat: 37.773972,
          cam_lon: -122.431297,
          cam_heading: 120.5,
        },
      ]);

      const res = await request(app).get('/landmarks/boundingBox/1');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        width: 1920,
        height: 1080,
        boundingBox: { x1: 10, x2: 20, y1: 10, y2: 20 },
        chip_id: 2,
        confidence: 0.95,
        ts: 200,
        lat: 37.773972,
        lon: -122.431297,
        heading: 120.5,
      });
    });

    it('returns undefined position fields when observation lacks them', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([
        {
          id: 1,
          ts: 100,
          image_name: 'test.jpg',
          x1: 10,
          x2: 20,
          y1: 10,
          y2: 20,
          confidence: 0.9,
        },
      ]);

      const res = await request(app).get('/landmarks/boundingBox/1');

      expect(res.status).toBe(200);
      expect(res.body.boundingBox).toEqual({ x1: 10, x2: 20, y1: 10, y2: 20 });
      expect(res.body.chip_id).toBe(1);
      expect(res.body.confidence).toBe(0.9);
      expect(res.body.ts).toBe(100);
      expect(res.body).not.toHaveProperty('lat');
      expect(res.body).not.toHaveProperty('lon');
      expect(res.body).not.toHaveProperty('heading');
    });

    it('returns 404 if no observation found', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([]);
      await request(app).get('/landmarks/boundingBox/1').expect(404);
    });

    it('returns 400 for invalid ID', async () => {
      await request(app).get('/landmarks/boundingBox/abc').expect(400);
    });

    it('returns 500 on error', async () => {
      fetchObservationsByLandmarkId.mockRejectedValue(new Error('fail'));
      await request(app).get('/landmarks/boundingBox/1').expect(500);
    });
  });

  describe('GET /landmarks/:id/chips/:chip_id', () => {
    it('returns a JPEG image', async () => {
      getObservation.mockResolvedValue({
        id: 100,
        imageName: 'test.jpg',
        x1: 0,
        y1: 0,
        x2: 100,
        y2: 100,
      });
      mockJimpRead.mockResolvedValue({
        crop: jest.fn().mockReturnThis(),
        getBuffer: jest.fn().mockResolvedValue(Buffer.from('fake-image')),
        bitmap: { width: 100, height: 100 },
      });

      const res = await request(app).get('/landmarks/1/chips/100');

      expect(res.status).toBe(200);
      expect(res.header['content-type']).toBe('image/jpeg');
      expect(mockJimpRead).toHaveBeenCalled();
    });

    it('returns 404 if observation not found', async () => {
      getObservation.mockResolvedValue(undefined);
      await request(app).get('/landmarks/1/chips/100').expect(404);
    });

    it('returns 404 if base image not found', async () => {
      getObservation.mockResolvedValue({
        id: 100,
        imageName: 'missing.jpg',
      });
      // existsSync is mocked to return true by default, override for this test
      (require('fs').existsSync as jest.Mock).mockReturnValueOnce(false);

      await request(app).get('/landmarks/1/chips/100').expect(404);
    });

    it('returns 400 for invalid chip ID', async () => {
      await request(app).get('/landmarks/1/chips/abc').expect(400);
    });

    it('returns 500 on error', async () => {
      getObservation.mockRejectedValue(new Error('fail'));
      await request(app).get('/landmarks/1/chips/100').expect(500);
    });
  });

  describe('PUT /landmarks/upload', () => {
    it('uploads the image successfully', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([
        { id: 1, image_name: 'test.jpg' },
      ]);
      mockProxyFetch.mockResolvedValue({ status: 200, body: 'OK' });
      (require('fs').readFileSync as jest.Mock).mockReturnValue(
        Buffer.from('img'),
      );

      const res = await request(app)
        .put('/landmarks/upload')
        .send({
          url: 'http://example.com',
          landmarkId: 1,
          headers: JSON.stringify({ Authorization: 'Bearer token' }),
        });

      expect(res.status).toBe(200);
      expect(mockProxyFetch).toHaveBeenCalledWith(
        'http://example.com',
        'PUT',
        expect.any(Buffer),
        expect.objectContaining({
          'Content-Type': 'image/jpeg',
          Authorization: 'Bearer token',
        }),
      );
    });

    it('returns 400 if params missing', async () => {
      await request(app).put('/landmarks/upload').send({}).expect(400);
    });

    it('returns 404 if no images found', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([]);
      await request(app)
        .put('/landmarks/upload')
        .send({
          url: 'http://example.com',
          landmarkId: 1,
        })
        .expect(404);
    });

    it('returns 500 on upload error', async () => {
      fetchObservationsByLandmarkId.mockResolvedValue([
        { id: 1, image_name: 'test.jpg' },
      ]);
      mockProxyFetch.mockRejectedValue(new Error('Network error'));
      (require('fs').readFileSync as jest.Mock).mockReturnValue(
        Buffer.from('img'),
      );

      await request(app)
        .put('/landmarks/upload')
        .send({
          url: 'http://example.com',
          landmarkId: 1,
        })
        .expect(500);
    });
  });

  describe('GET /landmarks/positionContext/:id', () => {
    it('returns public position context', async () => {
      fetchLandmarkPositionContextById.mockResolvedValue([
        { latitude: 10, longitude: 10 },
      ]);
      mockIsPrivateLocation.mockResolvedValue(false);

      const res = await request(app).get('/landmarks/positionContext/1');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });

    it('filters out private locations', async () => {
      fetchLandmarkPositionContextById.mockResolvedValue([
        { latitude: 10, longitude: 10 },
      ]);
      mockIsPrivateLocation.mockResolvedValue(true);

      const res = await request(app).get('/landmarks/positionContext/1');

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('returns 404 if db returns nothing', async () => {
      fetchLandmarkPositionContextById.mockResolvedValue([]);
      await request(app).get('/landmarks/positionContext/1').expect(404);
    });

    it('returns 400 for invalid ID', async () => {
      await request(app).get('/landmarks/positionContext/abc').expect(400);
    });

    it('returns 500 on error', async () => {
      fetchLandmarkPositionContextById.mockRejectedValue(new Error('fail'));
      await request(app).get('/landmarks/positionContext/1').expect(500);
    });
  });

  describe('GET /landmarks/construction/zones', () => {
    it('returns empty array if no roadwork observations', async () => {
      fetchRoadworkObservations.mockResolvedValue([]);
      const res = await request(app).get('/landmarks/construction/zones');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('returns geojson polygons for clustered observations', async () => {
      // Mock data that forms a cluster
      fetchRoadworkObservations.mockResolvedValue([
        {
          lat: 10.0,
          lon: 10.0,
          class_label: 'roadwork-cone',
          map_feature_id: 1,
        },
        {
          lat: 10.0001,
          lon: 10.0001,
          class_label: 'roadwork-cone',
          map_feature_id: 2,
        },
      ]);

      const res = await request(app).get('/landmarks/construction/zones');

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(1);
      expect(res.body[0].type).toBe('Feature');
    });

    it('passes startId to fetchRoadworkObservations', async () => {
      const startId = 100;
      await request(app).get(
        `/landmarks/construction/zones?startId=${startId}`,
      );
      expect(fetchRoadworkObservations).toHaveBeenCalledWith(startId);
    });

    it('passes 0 to fetchRoadworkObservations if startId is missing', async () => {
      await request(app).get('/landmarks/construction/zones');
      expect(fetchRoadworkObservations).toHaveBeenCalledWith(0);
    });

    it('returns 500 on error', async () => {
      fetchRoadworkObservations.mockRejectedValue(new Error('fail'));
      await request(app).get('/landmarks/construction/zones').expect(500);
    });
  });
});
