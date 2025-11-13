import { Router } from 'express';
import { fileExists } from 'util/index';
import { GPS_LATEST_SAMPLE } from 'config';
import { readFileSync } from 'fs';
import { jsonrepair } from 'jsonrepair';
import { getLatestGnssTime } from 'util/lock';
import { execSync } from 'child_process';

const router = Router();

router.get('/', (req, res) => {
  console.log('Received request for current time data');
  res.json(getLatestGnssTime() || Date.now());
});

router.get('/latest', async (req, res) => {
  console.log('Received request for latest time data');
  try {
    const exists = await fileExists(GPS_LATEST_SAMPLE);
    if (!exists) {
      console.warn('GPS latest sample file does not exist');
      return res.status(404).json({ error: 'GPS latest sample not found' });
    }

    // Read and parse the latest GNSS sample file
    const data = readFileSync(GPS_LATEST_SAMPLE, { encoding: 'utf-8' });
    console.log('Read GPS latest sample data:', data);
    let gpsSample: any;
    try {
      gpsSample = JSON.parse(jsonrepair(data));
    } catch (e) {
      console.warn('Failed to parse GPS latest sample:', e);
      return res.status(500).json({ error: 'Invalid GPS sample JSON' });
    }

    // Validate and extract time fields
    const { system_time, uptime_ms, utc_time } = gpsSample || {};

    if (
      system_time === undefined ||
      uptime_ms === undefined ||
      utc_time === undefined
    ) {
      return res.status(204).send(); // No content, valid file but missing fields
    }

    // Get request uptime from /proc/uptime
    let request_uptime_ms: number;
    try {
      const uptimeData = execSync('cat /proc/uptime', { encoding: 'utf-8' });
      const uptimeSeconds = parseFloat(uptimeData.split(' ')[0]);
      request_uptime_ms = uptimeSeconds * 1000;
    } catch (err) {
      console.warn('Failed to read /proc/uptime:', err);
      request_uptime_ms = -1; // fallback
    }

    res.json({
      syncd: {
        system_time,
        uptime_ms,
        utc_time,
      },
      request_uptime_ms,
    });
  } catch (error) {
    console.error('Error in /time/latest route:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
