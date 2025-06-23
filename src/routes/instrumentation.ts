import { Request, Response, Router } from 'express';
import { isUploadingInstrumentationViaLTEEnabled } from 'services/lteInstrumentationUploadService';
import { Instrumentation } from 'util/instrumentation';

const router = Router();

const MAX_EVENTS_COUNT = 30000;

router.get('/', async (req: Request, res: Response) => {
  if (await isUploadingInstrumentationViaLTEEnabled()) {
    res.json({ events: [] });
    return;
  }

  try {
    const events = await Instrumentation.getEvents(MAX_EVENTS_COUNT);
    res.json({ events });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      events: [],
      error: 'Internal Server Error',
    });
  }
});

router.post('/event', async (req: Request, res: Response) => {
  try {
    await Instrumentation.add(req.body);
    res.json({ done: true });
  } catch (error) {
    res.status(500).json({ error });
  }
});

router.post('/clear', async (req: Request, res: Response) => {
  try {
    const { eventIds } = req.body;

    if (!eventIds || !Array.isArray(eventIds)) {
      return res.status(400).json({
        done: false,
        error: 'eventIds array is required',
      });
    }

    await Instrumentation.markAsSent(eventIds);
    res.json({ done: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      done: false,
      error: 'Failed to clear events',
    });
  }
});

export default router;
