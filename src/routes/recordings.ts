import { CAMERA_TYPE, FRAMES_ROOT_FOLDER } from '../config';
import { Request, Response, Router } from 'express';
import { existsSync, readdir, readFile } from 'fs';

import {
  filterBySinceUntil,
  getDateFromUnicodeTimestamp,
  getQuality,
} from '../util';
import { CameraType, ICameraFile } from '../types';
import { ExecException, execSync } from 'child_process';
import { Instrumentation } from 'util/instrumentation';
import { getLatestImageMetadata } from 'util/imageViewer';
import { getConfig, setConfig } from 'sqlite/config';
import { glob } from 'glob';
import path from 'path';
import { promiseExec } from 'util/lte';

export const tmpFrameName = 'cam0pipe.jpg';
const USB_RECORDING_CONFIG_KEY = 'isUSBRecordingEnabled';
const VIDEO_PATH = '/data/video';
const router = Router();

let firstFileFetched = false;

router.get('/', async (req: Request, res: Response) => {
  try {
    readdir(
      FRAMES_ROOT_FOLDER,
      (err: NodeJS.ErrnoException | null, files: string[]) => {
        try {
          const jpgFiles: ICameraFile[] = files
            .filter((filename: string) => filename.indexOf('.jpg') !== -1)
            .map(filename => {
              return {
                path: filename,
                date: getDateFromUnicodeTimestamp(filename).getTime(),
              };
            });

          const filteredFiles = filterBySinceUntil(jpgFiles, req);

          if (!firstFileFetched && filteredFiles.length) {
            firstFileFetched = true;
          }

          res.json(filteredFiles);
        } catch (error) {
          res.json({ error });
        }
      },
    );
  } catch (error) {
    res.json({ error });
  }
});

router.get('/pic/:name', (req: Request, res: Response) => {
  try {
    const name = req.params.name;
    if (existsSync(FRAMES_ROOT_FOLDER + '/' + name)) {
      readFile(
        FRAMES_ROOT_FOLDER + '/' + name,
        (err: NodeJS.ErrnoException | null, data: Buffer) => {
          if (!err) {
            res.json({
              binary: data,
            });
          } else {
            res.json({ error: err });
          }
        },
      );
    }
  } catch (error) {
    res.json({ error });
  }
});

router.get('/last', async (req, res) => {
  try {
    const metadata = await getLatestImageMetadata();
    res.json(metadata);
  } catch (error) {
    res.json({ error });
  }
});

router.get('/quality', async (req: Request, res: Response) => {
  try {
    if (CAMERA_TYPE === CameraType.HdcS) {
      return res.json({ quality: 70 });
    }
    res.json({ quality: getQuality() });
  } catch (error) {
    res.json({ error });
  }
});

router.post(
  '/setIsUSBRecordingEnabled/:state',
  async (req: Request, res: Response) => {
    try {
      const state = req.params.state;
      if (state !== 'true' && state !== 'false') {
        return res.status(400).json({ error: 'Invalid state' });
      }

      // set config table
      await setConfig(USB_RECORDING_CONFIG_KEY, state === 'true');
      res.json({ state: state === 'true' });
    } catch (error) {
      console.error('Error setting USB recording state:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.get('/getIsUSBRecordingEnabled', async (req: Request, res: Response) => {
  try {
    const state = await getConfig(USB_RECORDING_CONFIG_KEY);
    res.json({ state });
  } catch (error) {
    console.error('Error getting USB recording state:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.get(
  '/video/query-by-timestamp-ms/:start?/:end?',
  async (req: Request, res: Response) => {
    const start = parseInt(req.params.start || '0');
    const end = parseInt(req.params.end || String(Date.now()));
    if (isNaN(start) || isNaN(end)) {
      res.status(400).json({ error: 'Invalid start or end time' });
      return;
    }

    const files = await glob('*.{h264,mp4}', { cwd: VIDEO_PATH });
    const matchingFiles: string[] = [];

    for (const file of files) {
      const timestamp = parseInt(file.split('.')[0]);
      if (timestamp >= start && timestamp <= end) {
        const filePath = path.join(VIDEO_PATH, file);
        matchingFiles.push(filePath);
      }
    }

    matchingFiles.sort((a, b) => {
      const tsA = parseInt(path.basename(a).split('.')[0]);
      const tsB = parseInt(path.basename(b).split('.')[0]);
      return tsA - tsB;
    });

    res.send({ files: matchingFiles });
  },
);

router.post('/setCameraControls', async (req: Request, res: Response) => {
  try {
    const command = req.body;
    await setConfig('cameraControls', command);
    // send SIGUSR1 to camera process
    await promiseExec('pkill -SIGUSR1 -f map-ai.py');
    res.json({ status: 'success' });
  } catch (error) {
    console.error('Error setting camera controls:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/getCameraControls', async (req: Request, res: Response) => {
  try {
    const cameraControls = await getConfig('cameraControls');
    if (cameraControls) {
      res.json(cameraControls);
    } else {
      res.status(404).json({ error: 'Camera controls not found' });
    }
  } catch (error) {
    console.error('Error getting camera controls:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/video/setVideoSettings', async (req: Request, res: Response) => {
  let { video_width, video_height, bitrate_kbps, rate_control_mode } = req.body;
  video_width = parseInt(video_width);
  video_height = parseInt(video_height);
  bitrate_kbps = parseInt(bitrate_kbps);
  rate_control_mode = rate_control_mode || 'cbr';

  if (rate_control_mode !== 'cbr' && rate_control_mode !== 'vbr') {
    return res.status(400).json({ error: 'Invalid rate control mode' });
  }

  if (!video_width || !video_height || !bitrate_kbps) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }
  if (
    !Number.isInteger(video_width) ||
    !Number.isInteger(video_height) ||
    !Number.isInteger(bitrate_kbps)
  ) {
    return res.status(400).json({ error: 'Parameters must be integers' });
  }
  if (video_width <= 0 || video_height <= 0 || bitrate_kbps <= 0) {
    return res.status(400).json({ error: 'Parameters must be positive' });
  }

  try {
    await setConfig('videoSettings', {
      video_width,
      video_height,
      bitrate_kbps,
      rate_control_mode,
    });
    await promiseExec('systemctl restart map-ai');
    res.json({ status: 'success' });
  } catch (error) {
    console.error('Error setting video settings:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/video/getVideoSettings', async (req: Request, res: Response) => {
  try {
    const videoSettings = await getConfig('videoSettings');
    if (videoSettings) {
      res.json(videoSettings);
    } else {
      res.status(404).json({ error: 'Video settings not found' });
    }
  } catch (error) {
    console.error('Error getting video settings:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
