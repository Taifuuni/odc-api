import express from 'express';
import request from 'supertest';

jest.mock('sqlite/landmarks', () => ({
  fetchObservationsByLandmarkId: jest.fn(),
  getObservation: jest.fn(),
}));

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs') as typeof import('fs');
  return {
    ...actualFs,
    existsSync: jest.fn(() => true),
  };
});

import landmarksRouter from 'routes/landmarks';
import * as sqliteLandmarks from 'sqlite/landmarks';

const fetchObservationsByLandmarkId =
  sqliteLandmarks.fetchObservationsByLandmarkId as jest.Mock;

function createApp() {
  const app = express();
  app.use(express.json());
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
});
