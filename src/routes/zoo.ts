import { Router } from 'express';

const router = Router();

// Deprecated
// Use zoo v2 instead
router.get('/models', async (req, res) => {
  res.json([]);
});

// Deprecated
// Use zoo v2 instead
router.get('/refresh', async (req, res) => {
  res.json({
    output: 'deprecated',
  });
});

export default router;
