import { CAMERA_TYPE, FRAMES_ROOT_FOLDER } from '../config';
import { Request, Response, Router } from 'express';
import { existsSync, readdir, readFile } from 'fs';

import {
  filterBySinceUntil,
  getDateFromUnicodeTimestamp,
  getQuality,
} from '../util';
import { CameraType, ICameraFile } from '../types';
import { exec, ExecException } from 'child_process';
import { Instrumentation } from 'util/instrumentation';
import { getLatestImageMetadata } from 'util/imageViewer';
import { getConfig, setConfig } from 'sqlite/config';
import { glob } from 'glob';
import path from 'path';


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

router.post('/setIsUSBRecordingEnabled/:state', async (req: Request, res: Response) => {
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
});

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
    res.send({ files: matchingFiles });
  },
);

export default router;
