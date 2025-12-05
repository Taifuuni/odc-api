import { Request, Response, Router } from 'express';
import console from 'console';
import { readdirSync, statSync, existsSync, rmSync, writeFileSync } from 'fs';
import { DATA_CACHE_MARKER, DATA_CACHE_PATH } from '../config';
import { execSync } from 'child_process';

const router = Router();

router.get('/enable', async (req: Request, res: Response) => {
  try {
    writeFileSync(DATA_CACHE_MARKER, '');
    execSync('systemctl stop map-ai');
    execSync('systemctl stop redis-handler');
    execSync('systemctl stop hivemapper-data-logger');
    execSync('systemctl stop redis');
    execSync('systemctl start redis');
    execSync('systemctl start hivemapper-data-logger');
    execSync('systemctl start redis-handler');
    execSync('systemctl start map-ai');
    res.json({
      cache: true,
    });
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/disable', async (req: Request, res: Response) => {
  try {
    if (existsSync(DATA_CACHE_MARKER)) {
      rmSync(DATA_CACHE_MARKER);
    }
    execSync('systemctl stop map-ai');
    execSync('systemctl stop redis-handler');
    execSync('systemctl stop hivemapper-data-logger');
    execSync('systemctl stop redis');
    execSync('systemctl start redis');
    execSync('systemctl start hivemapper-data-logger');
    execSync('systemctl start redis-handler');
    execSync('systemctl start map-ai');
    res.json({
      cache: false,
    });
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/purge', async (req: Request, res: Response) => {
  try {
    rmSync(DATA_CACHE_PATH, { recursive: true, force: true });
    res.json({
      message: 'Cache purged successfully',
    });
  } catch (error: unknown) {
    console.error('Error purging cache:', error);
    res.status(500).json({ error: 'Failed to purge cache' });
  }
});

router.get('/status', async (req: Request, res: Response) => {
  try {
    const cacheEnabled = existsSync(DATA_CACHE_MARKER);
    // read the size of cache directory
    let cacheSize = 0;
    let samples = 0;
    if (cacheEnabled && existsSync(DATA_CACHE_PATH)) {
      const files = readdirSync(DATA_CACHE_PATH);
      for (const file of files) {
        const filePath = `${DATA_CACHE_PATH}/${file}`;
        cacheSize += statSync(filePath).size;
      }
      samples = files.length;
    }

    res.json({
      cache: cacheEnabled,
      size: `${Number(cacheSize / (1024 * 1024)).toFixed(2)} MB`,
      samples,
    });
  } catch (error: unknown) {
    console.error('Error fetching cache status:', error);
    res.status(500).json({ error: 'Failed to fetch cache status' });
  }
});

export default router;
