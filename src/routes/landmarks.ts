import { Router } from 'express';
import { fetchLastLandmark, fetchLastMapFeature } from 'sqlite/landmarks';

const router = Router();

router.get('/info', async (req, res) => {
  try {
    const lastLandmark = await fetchLastLandmark();
    const lastMapFeature = await fetchLastMapFeature();
    res.send({
        last_landmark_id: lastLandmark?.rowid,
        last_map_feature_id: lastMapFeature?.rowid,
    });
  } catch (error) {
    res.status(500).send({ error });
  }
});

export default router;
