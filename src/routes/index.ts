import { Request, Response, Router } from 'express';
import { existsSync, stat, Stats, writeFile, writeFileSync } from 'fs';
import path from 'path';
import { getConfig, setConfig } from 'sqlite/config';
import {
  getAuthCookie,
  getLTEDebugInfo,
  getLTEUploadStatus,
  passUserInfoToStorage,
} from 'services/getFrameKmsService';
import { exec, execSync, spawn } from 'child_process';

import {
  CAMERA_TYPE,
  configureOnBoot,
  HEALTH_MARKER_PATH,
  WEBSERVER_LOG_PATH,
} from '../config';
import recordingsRouter from './recordings';
import gpsRouter from './gps';
import loraRouter from './lora';
import uploadRouter from './upload';
import otaRouter from './ota';
import aclRouter from './acl';
import configRouter, { UNITY_CONFIG_KEY } from './config';
import kpiRouter from './kpi';
import framekmRouter from './framekm';
import metadataRouter from './metadata';
import utilRouter from './util';
import privacyRouter from './privacy';
import mlRouter from './ml';
import ledRouter from './led';
import loggingRouter from './logging';
import dbRouter from './db';
import networkRouter from './network';
import previewRouter from './preview';
import pluginRouter from './plugin';
import aiEventsRouter from './aiEvents';
import landmarksRouter from './landmarks';
import positionRouter from './position';
import timeRouter from './time';
import instrumentationRouter from './instrumentation';
import firmwareRouter from './firmware';
import fileRouter from './file';
import gnssConciseRouter from './gnssConcise';
import modelZooRouter from './zoo';
import modelZooV2Router from './zoo2';
import beekeeperRouter from './beekeeper';
import lteRouter from './lte';
import laneCountsRouter from './lane_counts';
import cacheRouter from './cache';
import embeddingsRouter from './embeddings';
import wifiClientRouter from './wifiClient';
import gatewayRouter from './gateway';
import gatewayVideoRouter from './gatewayVideo';
import burstsRouter from './bursts';
import { setMostRecentPing } from 'services/heartBeat';
import { getLatestGnssTime, getLockTime, isTimeSet } from 'util/lock';
import {
  addAppConnectedLog,
  getDashcamInfo,
  getHash,
  getSessionId,
  readLast2MB,
} from 'util/index';
import { getAllPlugins, PluginState } from 'sqlite/plugins';
import { allPluginConfigs } from 'services/pluginService';
import { getPathsForPlugin } from 'services/pluginUpdateService';
import { getCurrentLEDs } from 'util/led';
import { getDeviceInfo } from 'services/deviceInfo';
import { scheduleCronJobs } from 'util/cron';
import { querySensorData } from 'sqlite/common';
import { SensorRecord, SensorQueryResponse } from 'types/sqlite';
import { getAnonymousID } from 'sqlite/deviceInfo';
import { makeFrameKmFolder } from 'util/framekm';
import { passCookieToStorage } from 'services/getFrameKmsService';
import {
  getStatsForKeyLike,
  getStatsForLastHour,
  UPLOADS_BY_DAY,
  UPLOADS_BY_MINUTE,
  UPLOADS_BY_WEEK,
} from 'sqlite/stats';
import { CookieSource, getCookieSource } from 'util/gnssAuth';
import { getLTEServiceStatus } from 'util/lte';
import { getLTEFirmwareUpdateStatus } from 'services/lteFirmwareUpdateService';
import { callHmApi } from 'util/api';
import { getLteDataUsageHourly } from 'util/dataUsage';
import { saveUserConfig } from 'services/getUserConfigService';

const router = Router();
let isAppConnected = false;

router.use('/api/1', router);
router.use('/recordings', recordingsRouter);
router.use('/gps', gpsRouter);
router.use('/lora', loraRouter);
router.use('/upload', uploadRouter);
router.use('/ota', otaRouter);
router.use('/acl', aclRouter);
router.use('/config', configRouter);
router.use('/kpi', kpiRouter);
router.use('/framekm', framekmRouter);
router.use('/ml', mlRouter);
router.use('/metadata', metadataRouter);
router.use('/util', utilRouter);
router.use('/privacy', privacyRouter);
router.use('/led', ledRouter);
router.use('/logging', loggingRouter);
router.use('/db', dbRouter);
router.use('/instrumentation', instrumentationRouter);
router.use('/network', networkRouter);
router.use('/preview', previewRouter);
router.use('/firmware', firmwareRouter);
router.use('/plugin', pluginRouter);
router.use('/lane_counts', laneCountsRouter);
router.use('/embeddings', embeddingsRouter);
router.use('/aiEvents', aiEventsRouter);
router.use('/gnssConcise', gnssConciseRouter);
router.use('/zoo', modelZooRouter);
router.use('/zoo/2', modelZooV2Router);
router.use('/landmarks', landmarksRouter);
router.use('/position', positionRouter);
router.use('/time', timeRouter);
router.use('/beekeeper', beekeeperRouter);
router.use('/bursts', burstsRouter);
router.use('/file', fileRouter);
router.use('/lte', lteRouter);
router.use('/cache', cacheRouter);
router.use('/wifiClient', wifiClientRouter);
router.use('/gateway', gatewayRouter);
router.use('/gatewayVideo', gatewayVideoRouter);

router.get('/init', configureOnBoot);

router.get('/info', async (req: Request, res: Response) => {
  setMostRecentPing(Date.now());
  const dashcamInfo = await getDashcamInfo();
  res.json(dashcamInfo);
  await makeFrameKmFolder();
});

router.get('/ping', (req, res) => {
  const deviceInfo = getDeviceInfo();
  setMostRecentPing(Date.now());
  res.json({
    healthy: true,
    cameraTime: getLatestGnssTime() || Date.now(),
    leds: getCurrentLEDs(),
    dashcam: CAMERA_TYPE,
    sessionId: getSessionId(),
    ...getLockTime(),
    ...deviceInfo,
  });
  exec('touch ' + HEALTH_MARKER_PATH);
  if (!isAppConnected) {
    isAppConnected = true;
    addAppConnectedLog();
  }
});

router.get('/locktime', (req, res) => {
  res.json(getLockTime());
  if (!isAppConnected) {
    isAppConnected = true;
    addAppConnectedLog();
  }
});

router.post('/cron', (req, res) => {
  try {
    scheduleCronJobs(req && req.body && req.body.config ? req.body.config : []);
    res.json({
      output: 'done',
    });
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/full_reset', async (req: Request, res: Response) => {
  const cmds = [
    'rm -f /data/recording/framekm/*',
    'rm -f /data/recording/framekm_short/*',
    'rm -f /data/recording/framekm_custom/*',
    'rm -f /data/recording/metadata/*',
    'rm -f /data/recording/landmarks/*',
    'rm -f /data/recording/csv/*',
    'rm -f /data/recording/data-logger*',
    'rm -f /data/recording/odc-api*',
    'rm -rf /data/redis_handler/',
    'rm -rf /data/recording/redis_handler/',
    'rm -f /data/recording/*.log*',
  ];

  const results: {
    cmd: string;
    ok: boolean;
    output?: string;
    error?: string;
  }[] = [];

  for (const cmd of cmds) {
    try {
      const output = execSync(cmd, { encoding: 'utf-8' });
      results.push({ cmd, ok: true, output: output.trim() });
    } catch (err: any) {
      console.error(`full_reset failed: ${cmd}\n`, err.message);
      results.push({ cmd, ok: false, error: err.message });
    }
  }

  res.json({ success: true, results });
});

router.get('/cleanup_cache', async (req: Request, res: Response) => {
  const cmds = [
    'rm -rf /data/cache/',
    'rm -rf /data/recording/cached_observations/',
  ];

  const results: {
    cmd: string;
    ok: boolean;
    output?: string;
    error?: string;
  }[] = [];

  for (const cmd of cmds) {
    try {
      const output = execSync(cmd, { encoding: 'utf-8' });
      results.push({ cmd, ok: true, output: output.trim() });
    } catch (err: any) {
      console.error(`remove_cache failed: ${cmd}\n`, err.message);
      results.push({ cmd, ok: false, error: err.message });
    }
  }

  res.json({ success: true, results });
});

router.get('/log', async (req: Request, res: Response) => {
  let log = '';
  try {
    log = await readLast2MB(WEBSERVER_LOG_PATH);
    if (log) {
      stat(
        WEBSERVER_LOG_PATH,
        (err: NodeJS.ErrnoException | null, stats: Stats) => {
          if (stats.size > 1024 * 1024 * 2) {
            // if log is getting bigger than 2Megs,
            // wipe it
            writeFile(
              WEBSERVER_LOG_PATH,
              '',
              {
                encoding: 'utf-8',
              },
              () => {},
            );
            log += '/n===== CUT =====';
          }
        },
      );
    }
  } catch (error) {
    console.log('Webserver Log file is missing');
  }
  res.json({
    log,
  });
});

router.delete('/log', async (req: Request, res: Response) => {
  try {
    writeFileSync(WEBSERVER_LOG_PATH, '', {
      encoding: 'utf-8',
    });
  } catch (error) {
    console.log('Webserver Log file is missing');
  }
  res.json({
    output: 'done',
  });
});

router.post('/cmd', async (req, res) => {
  try {
    exec(
      req.body.cmd,
      {
        encoding: 'utf-8',
      },
      (error, stdout, stderr) => {
        if (error) {
          console.log(error);
          res.json({ error: stdout || stderr });
        } else {
          console.log(stdout);
          res.json({
            output: stdout,
          });
        }
      },
    );
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.post('/cmd/sync', async (req, res) => {
  try {
    const command = req?.body?.cmd || '';
    if (command.indexOf('install') !== -1) {
      const cmdArgs = command.split(' ');
      const installer = cmdArgs[0];
      const args = [cmdArgs[1], cmdArgs[2]];

      const options: any = {
        stdio: ['inherit', 'pipe', 'inherit'],
      };

      const child = spawn(installer, args, options);
      let output = '';

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', data => {
        output += data.toString();
      });

      child.on('error', error => {
        res.json({ error });
      });

      child.on('close', () => {
        output += ' succeeded';
        res.json({
          output,
        });
      });
    } else {
      const output = execSync(req.body.cmd, {
        encoding: 'utf-8',
      });
      console.log(output);
      res.json({
        output,
      });
    }
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/health', (req, res) => {
  res.status(200).json({ success: true, version: 2 });
});

router.get('/sensorquery', async (req: Request, res: Response) => {
  let since = 0;
  let until = 0;

  try {
    since = parseInt(req.query.since as string);
  } catch (e) {
    console.log(e);
    res.status(400).json('Failed to parse required field: since');
  }
  try {
    until = parseInt(req.query.until as string);
  } catch (e) {
    console.log(e);
    until = getLatestGnssTime();
  }

  if (!isTimeSet()) {
    res.statusCode = 400;
    res.json({ err: 'dashcam is not ready' });
    return;
  }

  const { gnss, imu, magnetometer } = await querySensorData(since, until);
  const sensordata: SensorRecord[] = [];
  gnss.forEach(value => {
    sensordata.push({ sensor: 'gnss', ...value });
  });
  imu.forEach(value => {
    sensordata.push({ sensor: 'imu', ...value });
  });
  magnetometer.forEach(value => {
    sensordata.push({ sensor: 'magnetometer', ...value });
  });

  const device_id = await getAnonymousID();
  const payload: SensorQueryResponse = {
    metadata: {
      device_id,
      dashcam: CAMERA_TYPE,
    },
    sensordata,
  };
  res.json(payload);
});

router.get('/auth', async (req: Request, res: Response) => {
  const cookie = req.headers.cookie;
  if (!cookie) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if ((await getCookieSource()) !== CookieSource.APP_USER) {
    res
      .status(403)
      .json({ error: 'Beekeeper is enabled, cannot overwrite cookie' });
    return;
  }

  // authenticate with cookie
  const fetchRes = await callHmApi('/companion/session', {
    method: 'GET',
    headers: {
      Cookie: cookie,
    },
  });
  if (fetchRes.status === 200) {
    console.log('Authenticated with Hivemapper');
    await passCookieToStorage(cookie);
    const fetchJson: any = await fetchRes.json();
    console.log('Username is', fetchJson?.username || 'unknown');
    await passUserInfoToStorage(JSON.stringify(fetchJson));
    res.json(fetchJson);
    return;
  }

  res.status(401).json({ error: 'Unauthorized' });
});

router.get('/lte-debug-check-auth', async (req: Request, res: Response) => {
  const cookie = await getAuthCookie();
  const result = {
    cookieSet: !!cookie,
    authenticated: false,
    username: 'unknown',
    status: '',
  };
  if (!cookie) {
    result.status = 'Could not find auth cookie';
    res.json(result);
    return;
  }

  try {
    const fetchRes = await callHmApi('/companion/session', {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    });

    if (fetchRes.status === 200) {
      const fetchJson: any = await fetchRes.json();
      result.username = fetchJson?.username || 'unknown';
      result.authenticated = true;
      result.status = 'Connected to Hivemapper and authenticated';
    } else {
      result.status = 'Connected to Hivemapper but not authenticated';
    }
  } catch (e) {
    console.log('Unexpected error when checking auth:', e);
    result.status = 'Failed to connect to Hivemapper, check LTE connection';
  }

  res.json(result);
});

router.get('/lte-data-usage', async (req: Request, res: Response) => {
  res.status(200).json(await getLteDataUsageHourly());
});

router.post('/lte-apn-config', async (req: Request, res: Response) => {
  const { apn, ip } = req.body;
  console.log('Setting APN:', apn, 'IP:', ip);
  await setConfig('lteAPNOverride', apn);
  await setConfig('lteProtoOverride', ip);

  const authentication = req.body.authentication || 'none';
  console.log('Setting APN authentication:', authentication);
  await setConfig('lteAPNAuthenticationOverride', authentication);

  const username = req.body.username || '';
  console.log('Setting APN username:', username);
  await setConfig('lteAPNUsernameOverride', username);

  const password = req.body.password || '';
  console.log('Setting APN password:', password);
  await setConfig('lteAPNPasswordOverride', password);
  res.json({ success: true });
});

router.get('/lte-upload-state', async (req: Request, res: Response) => {
  const status = await getLTEUploadStatus();
  res.json({ status });
});

router.get('/lte-debug-info', async (req: Request, res: Response) => {
  res.json(await getLTEDebugInfo());
});

router.get(
  '/lte-debug-fw-update-status',
  async (req: Request, res: Response) => {
    res.json(await getLTEFirmwareUpdateStatus());
  },
);

router.get(
  '/lte-debug-connectivity-status',
  async (req: Request, res: Response) => {
    res.json(await getLTEServiceStatus());
  },
);

router.get('/upload-stats/:timestamp', async (req: Request, res: Response) => {
  const timestamp = parseInt(req.params.timestamp, 10);
  if (isNaN(timestamp)) {
    res.status(400).json({ error: 'Invalid timestamp' });
    return;
  }
  const uploadsLastTwoLastHours = await getStatsForLastHour(
    UPLOADS_BY_MINUTE + '%',
    timestamp,
  );
  const uploadsToday = await getStatsForKeyLike(UPLOADS_BY_DAY + '%');
  const uploadsWeekly = await getStatsForKeyLike(UPLOADS_BY_WEEK + '%');
  res.json({ uploadsLastTwoLastHours, uploadsToday, uploadsWeekly });
});

router.get('/unity-config', async (req: Request, res: Response) => {
  const unityConfig = await getConfig(UNITY_CONFIG_KEY);
  res.json({ unityConfig });
});

router.post('/saveUserConfig', async (req: Request, res: Response) => {
  try {
    const userConfig = req.body;
    await saveUserConfig(userConfig);
    res.json({ success: true });
  } catch (error) {
    console.log('saveUserConfig error', error);
    res.status(500).json({ error: 'Failed to save user config' });
  }
});

router.get('/plugins', async (req: Request, res: Response) => {
  const result: Record<
    string,
    { hash: string; service_status: string; enabled: boolean }
  > = {};

  try {
    const plugins = await getAllPlugins();
    if (!plugins) {
      res.json(result);
      return;
    }

    for (const { plugin, state } of plugins) {
      const pluginConfig = allPluginConfigs.find(c => c.name === plugin);
      if (!pluginConfig) continue;

      const paths = getPathsForPlugin(pluginConfig);
      const executablePath = paths.pluginExecutablePath;
      if (!existsSync(executablePath)) continue;

      const hash = await getHash(executablePath);

      let serviceStatus = 'unknown';
      try {
        execSync(`systemctl is-active ${plugin}`, { encoding: 'utf-8' });
        serviceStatus = 'running';
      } catch {
        try {
          const output = execSync(
            `systemctl is-active ${plugin} 2>&1 || true`,
            {
              encoding: 'utf-8',
            },
          ).trim();
          serviceStatus = output === 'inactive' ? 'stopped' : output;
        } catch {
          serviceStatus = 'stopped';
        }
      }

      const enabled = state === PluginState.ENABLED;

      result[plugin] = { hash, service_status: serviceStatus, enabled };
    }

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to list plugins' });
  }
});

export default router;
