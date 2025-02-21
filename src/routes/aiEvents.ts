import { Router } from 'express';
import { fetchAiEventsSince } from 'sqlite/aiEvents';
const router = Router();

router.get('/getEvents', async (req, res) => {
  const { timestamp } = req.query;

  try {
    if (!timestamp) {
      return res
        .status(400)
        .send({ error: 'Timestamp query parameter is required.' });
    }

    const rows = await fetchAiEventsSince(timestamp as string);
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});
export default router;
