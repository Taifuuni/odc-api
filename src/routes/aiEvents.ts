import { Router } from 'express';
import {
  fetchAiEventsSince,
  fetchLatestVisionEventId,
  fetchVisionAiEventsSinceId,
} from 'sqlite/aiEvents';
const router = Router();

router.get('/getEvents', async (req, res) => {
  const { timestamp, sessionId } = req.query;

  try {
    if (!timestamp || !sessionId) {
      return res.status(400).send({ error: 'Timestamp or session is missing' });
    }

    const rows = await fetchAiEventsSince(
      timestamp as string,
      sessionId as string,
    );
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/getVisionEventsById', async (req, res) => {
  const { id } = req.query;

  try {
    if (!id) {
      return res.status(400).send({ error: 'ID is missing' });
    }
    const rows = await fetchVisionAiEventsSinceId(id as string);
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/getLatestVisionEventId', async (req, res) => {
  try {
    const id: number = await fetchLatestVisionEventId();
    res.send({ id });
  } catch (error) {
    res.status(500).send({ error });
  }
});

export default router;
