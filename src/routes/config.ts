import { Router, Request, Response } from 'express';
import { readFileSync, rmSync, writeFileSync } from 'fs';
import {
  CAMERA_BRIDGE_CONFIG_FILE_HASH,
  CAMERA_BRIDGE_CONFIG_FILE_OVERRIDE,
} from '../config';

import {
  isCameraBridgeServiceActive,
  restartCamera,
} from '../services/heartBeat';
import * as console from 'console';
import {
  getConfig,
  getConfigSingle,
  getFullConfig,
  initializeUploadMode,
  setConfig,
  setConfigDataSource,
  updateConfig,
} from 'sqlite/config';
import { FrameKmUploadMode, UPLOAD_MODE_KEY } from 'types/motionModel';
import { clearFrameKmServiceState } from 'services/getFrameKmsService';
import { promiseExec } from 'util/common';
import { WIFI_CLIENT_INTERFACE_NAME } from 'services/wifiClientService';
import { clearAllRedisLTEKeys, RedisLTEKeys } from 'util/redis';

const router = Router();

// Config keys for boolean settings
const USB_RECORDING_CONFIG_KEY = 'isUSBRecordingEnabled';
const LOW_POWER_MODE_CONFIG_KEY = 'isLowPowerModeEnabled';
export const UNITY_CONFIG_KEY = 'isUnity';

router.get('/', async (req: Request, res: Response) => {
  try {
    const config = await getFullConfig();
    res.json(config);
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    if (req?.body?.config) updateConfig(req.body.config);
    res.json({
      output: 'done',
    });
  } catch (e) {
    res.json({ e });
  }
});

router.get('/key/:name', async (req: Request, res: Response) => {
  try {
    const value = await getConfigSingle(req.params.name);
    const response: any = {};
    response[req.params.name] = value;
    res.send(response);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.post('/key', async (req: Request, res: Response) => {
  try {
    if (req?.body?.name) {
      const { name, value } = req.body;
      await setConfigDataSource(name, value);
      res.send({
        [name]: value,
      });
    } else {
      res.send({
        error: 'format is { name, value }',
      });
    }
  } catch (error) {
    res.json({ error });
  }
});

router.get('/processing/toggle', async (req: Request, res: Response) => {
  try {
    const value = await getConfig('isProcessingEnabled');
    if (value) {
      await setConfig('isProcessingEnabled', false);
      res.send({
        processingSetTo: false,
      });
    } else {
      await setConfig('isProcessingEnabled', true);
      res.send({
        processingSetTo: true,
      });
    }
  } catch (error) {
    res.status(500).send({ error });
  }
});

/* TODO: deprecated, do not remove or enhance */
router.get('/motionmodel', async (req: Request, res: Response) => {
  try {
    const config = await getFullConfig();
    res.json(config);
  } catch (error: unknown) {
    res.json({ error });
  }
});

/* TODO: deprecated, do not remove or enhance */
router.post('/motionmodel', async (req: Request, res: Response) => {
  try {
    if (req?.body?.config) updateConfig(req.body.config);
    res.json({
      output: 'done',
    });
  } catch (e) {
    res.json({ e });
  }
});

router.post('/camera_bridge', async (req: Request, res: Response) => {
  console.log('POST: /camera_bridge: receiving config');
  try {
    const config_data = Buffer.from(req.body['data'], 'base64');
    writeFileSync(CAMERA_BRIDGE_CONFIG_FILE_OVERRIDE, config_data, {
      encoding: 'utf-8',
    });
    console.log('POST: /camera_bridge: config written to file');

    writeFileSync(CAMERA_BRIDGE_CONFIG_FILE_HASH, req.body.hash, {
      encoding: 'utf-8',
    });
    console.log('POST: /camera_bridge: config hash written to file');

    const active = await isCameraBridgeServiceActive();
    console.log(
      'POST: /camera_bridge: camera bridge service active: ' + active,
    );
    if (active) {
      restartCamera();
      console.log('POST: /camera_bridge: camera bridge service restarted');
    }
  } catch (e) {
    res.json({ err: e });
  }
  res.json({});
});

router.delete('/camera_bridge', async (req: Request, res: Response) => {
  console.log('DELETE: /camera_bridge: deleting config');
  try {
    rmSync(CAMERA_BRIDGE_CONFIG_FILE_OVERRIDE);
    console.log('DELETE: /camera_bridge: config file deleted');
  } catch (e) {
    console.log('DELETE: /camera_bridge: config file error: ' + e);
  }
  try {
    rmSync(CAMERA_BRIDGE_CONFIG_FILE_HASH);
    console.log('DELETE: /camera_bridge: config hash file deleted');
  } catch (e) {
    console.log('DELETE: /camera_bridge: config hash file error: ' + e);
  }

  try {
    const active = await isCameraBridgeServiceActive();
    console.log(
      'POST: /camera_bridge: camera bridge service active: ' + active,
    );
    if (active) {
      restartCamera();
      console.log('POST: /camera_bridge: camera bridge service restarted');
    }
  } catch (e) {
    res.json({ err: e });
  }
  res.json({});
});

router.get('/camera_bridge/hash', async (req: Request, res: Response) => {
  try {
    const hash = readFileSync(CAMERA_BRIDGE_CONFIG_FILE_HASH, {
      encoding: 'utf-8',
    });
    res.json({ hash: hash.trim() });
  } catch (error: unknown) {
    res.json({ error, hash: '' });
  }
});

router.get('/uploadMode', async (req: Request, res: Response) => {
  try {
    const mode = await getConfig(UPLOAD_MODE_KEY, true);
    if (!mode) {
      return res.status(500).json({ error: 'Upload mode was never set' });
    }
    res.status(200).json({ mode });
  } catch (error) {
    console.error('Error getting upload mode:', error);
    res.status(500).json({ error: 'Error getting upload mode.' });
  }
});

router.post('/uploadMode', async (req: Request, res: Response) => {
  const { mode } = req.body;
  if (!mode) {
    return res.status(400).json({ error: 'Upload mode is required.' });
  }

  let modeEnum = FrameKmUploadMode.LTE;
  if (mode.toLowerCase() === FrameKmUploadMode.WIFI.toLowerCase()) {
    modeEnum = FrameKmUploadMode.WIFI;
  } else if (mode.toLowerCase() === FrameKmUploadMode.APP.toLowerCase()) {
    modeEnum = FrameKmUploadMode.APP;
  } else if (mode.toLowerCase() === FrameKmUploadMode.LTE.toLowerCase()) {
    modeEnum = FrameKmUploadMode.LTE;
  } else {
    return res.status(400).json({
      error: `Invalid upload mode, must be ${Object.values(FrameKmUploadMode)}`,
    });
  }

  try {
    await setConfig(UPLOAD_MODE_KEY, modeEnum);
    console.log(`Upload mode set to ${modeEnum} Clearing upload service state`);
    await clearFrameKmServiceState();
    await initializeUploadMode();
    res.status(200).json({ message: `Upload mode set to ${modeEnum}` });
  } catch (error) {
    console.error('Error setting LTE upload mode:', error);
    res.status(500).json({ error: 'Error setting upload mode.' });
  }
});

// USB Recording Configuration Routes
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

// Low Power Mode Configuration Routes
router.post(
  '/setIsLowPowerModeEnabled/:state',
  async (req: Request, res: Response) => {
    try {
      const state = req.params.state;
      if (state !== 'true' && state !== 'false') {
        return res.status(400).json({ error: 'Invalid state' });
      }

      // set config table
      await setConfig(LOW_POWER_MODE_CONFIG_KEY, state === 'true');
      res.json({ state: state === 'true' });
    } catch (error) {
      console.error('Error setting low power mode state:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.get('/getIsLowPowerModeEnabled', async (req: Request, res: Response) => {
  try {
    const state = await getConfig(LOW_POWER_MODE_CONFIG_KEY);
    res.json({ state });
  } catch (error) {
    console.error('Error getting low power mode state:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
