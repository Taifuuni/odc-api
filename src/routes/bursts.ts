import { Request, Response, Router } from 'express';
import { callHmApi } from 'util/api';

const router = Router();

router.get('/near', async (req: Request, res: Response) => {
  const { lat, lon, radius_m, limit } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'lat and lon query params are required' });
    return;
  }

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
  });

  if (radius_m) {
    params.set('radius_m', String(radius_m));
  }

  if (limit) {
    params.set('limit', String(limit));
  }

  try {
    const response = await callHmApi(
      `/developer/bursts/near?${params.toString()}`,
      { method: 'GET' },
      true,
    );

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (e) {
    console.log('Error fetching nearby bursts:', e);
    res
      .status(502)
      .json({ error: 'Failed to fetch nearby bursts from upstream' });
  }
});

export default router;
