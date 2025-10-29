import { Router } from 'express';
import { fetchLatestValidGnssConciseRecordForSession } from 'sqlite/gnssConcise';
import { getLastYaw } from 'sqlite/yaw';
import { isPrivateLocation } from 'util/privacy';
const router = Router();

router.get('/latest', async (req, res) => {
  try {
    const row = await fetchLatestValidGnssConciseRecordForSession();

    // If no valid GNSS record found, return empty object (default behavior)
    if (!row || Object.keys(row).length === 0) {
      return res.send({});
    }

    const { latitude, longitude } = row;

    // Reject if coordinates are missing or invalid
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      console.warn('Invalid coordinates in latestValid record');
      return res.send({});
    }

    // Filter out private locations
    if (await isPrivateLocation(latitude, longitude)) {
      console.warn('Filtered out private location from latestValid');
      return res.send({});
    }

    res.send(row);
  } catch (error) {
    res.status(500).send({ error });
  }
});

export default router;
