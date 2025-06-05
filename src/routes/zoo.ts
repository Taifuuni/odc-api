import { execSync } from 'child_process';
import { Router } from 'express';
import { getCurrentModels } from 'sqlite/modelZoo';

const router = Router();

router.get('/models', async (req, res) => {
  try {
    const models = await getCurrentModels();
    res.json(models);
  } catch (error) {
    res.json({});
  }
});

router.get('/refresh', async (req, res) => {
  try {
    execSync('systemctl restart model-zoo');
    res.json({
      output: 'done',
    });
  } catch (error) {
    res.json({
      error,
    });
  }
});

export default router;
