import { Router } from 'express';
import {
  deleteVisionAiEventsSince,
  fetchAiEventsSince,
  fetchVisionAiEventsSince,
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

router.get('/getVisionEventsByTimestamp', async (req, res) => {
  const { timestamp } = req.query;

  try {
    if (!timestamp) {
      return res.status(400).send({ error: 'Timestamp is missing' });
    }

    const rows = await fetchVisionAiEventsSince(timestamp as string);
    res.send(rows);
    await deleteVisionAiEventsSince(timestamp as string);
  } catch (error) {
    res.status(500).send({ error });
  }
});

export default router;
