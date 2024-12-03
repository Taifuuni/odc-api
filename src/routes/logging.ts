
import { Router } from 'express';

const router = Router();

// Note: all logs must be in PUBLIC_FOLDER
router.get('/files', (req, res) => {
  res.json({
    files: [
      'lte-status.log',
      'odc-api.log',
      'hivemapper-data-logger.log',
      'redis-handler.log',
      'map-ai.log'
    ]
  })
});

export default router;
