import { Router } from 'express';
import {
  fetchLastNValidGnssConciseRecords,
  fetchLatestValidGnssConciseRecordForSession,
  fetchLastValidGnssConciseRecordsAfter,
  fetchLocationForTimestamp } from 'sqlite/gnssConcise';
const router = Router();

router.get('/validGnssConcise/:n', async (req, res) => {
  const { n } = req.params;
  try {
    const rows = await fetchLastNValidGnssConciseRecords(Number(n));
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/latestValid', async (req, res) => {
  try {
    const rows = await fetchLatestValidGnssConciseRecordForSession();
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/validLocationForTimestamp', async (req, res) => {
  const { timestamp, sessionId } = req.query;

  try {
    if (!timestamp || !sessionId) {
      return res
        .status(400)
        .send({ error: 'Timestamp or session id is missing' });
    }

    const rows = await fetchLocationForTimestamp(timestamp as string, sessionId as string);
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.post('/gnssConciseForSession', async (req, res) => {
  const { lat, lon, gnssSessionId } = req.body;
  if (!lat || !lon || !gnssSessionId) {
    return res.status(400).send({
      error: 'lat, lon, and gnssSessionId are required for nav pvt session',
    });
  }
  try {
    const rows = await fetchLastValidGnssConciseRecordsAfter(
      lat,
      lon,
      gnssSessionId,
    );
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});
export default router;
