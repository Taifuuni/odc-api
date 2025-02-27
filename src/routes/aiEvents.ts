import { Router } from 'express';
import { fetchAiEventsSince } from 'sqlite/aiEvents';
const router = Router();

router.get('/getEvents', async (req, res) => {
  const { timestamp, sessionId } = req.query;

  try {
    if (!timestamp || !sessionId) {
      return res
        .status(400)
        .send({ error: 'Timestamp or session is missing' });
    }

    const rows = await fetchAiEventsSince(timestamp as string, sessionId as string);
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});
export default router;
