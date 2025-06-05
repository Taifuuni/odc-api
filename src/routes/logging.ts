import { PUBLIC_FOLDER } from 'config';
import { Router } from 'express';
import { glob } from 'glob';

const router = Router();

router.get('/files', async (req, res) => {
  res.json({
    files: await glob('*.log*', { cwd: PUBLIC_FOLDER }),
  });
});

export default router;
