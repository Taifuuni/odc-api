import { Router } from 'express';
import { getCurrentModels } from 'sqlite/modelZoo';

const router = Router();

router.get('/models', async (req, res) => {
  try {
    const models = await getCurrentModels();
    res.json(models);
  } catch (error) {
    console.error(error);
    res.status(500).json({});
  }
});

export default router;
