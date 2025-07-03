import { Router, Request, Response } from 'express';
import { fixMapFeatureAttributes } from 'sqlite/landmarks';

const router = Router();

router.get('/fix_min_start/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (Number.isFinite(id) && id > 0) {
      const numRows = await fixMapFeatureAttributes(
        id,
        'min_start',
        'limit_start',
      );
      res.status(200).json({ message: 'min_start patch applied successfully' });
    } else {
      res.status(400).json({ error: 'Invalid ID provided.' });
    }
  } catch (error) {
    res.json({ error });
  }
});

router.get(
  '/fix_attribute/:old_attr/:new_attr/:id',
  async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const oldAttr = req.params.old_attr;
      const newAttr = req.params.new_attr;
      // sanitise strings
      if (
        Number.isFinite(id) &&
        id > 0 &&
        oldAttr &&
        newAttr &&
        /^[a-zA-Z_-]+$/.test(oldAttr) &&
        /^[a-zA-Z_-]+$/.test(newAttr)
      ) {
        const numRows = await fixMapFeatureAttributes(id, oldAttr, newAttr);
        res
          .status(200)
          .json({ message: 'fix_attribute patch applied successfully' });
      } else {
        res.status(400).json({ error: 'Invalid parameter provided.' });
      }
    } catch (error) {
      res.json({ error });
    }
  },
);

export default router;
