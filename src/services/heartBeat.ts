import { exec, ExecException, spawnSync } from 'child_process';
import {
  CMD,
  FIRMWARE_UPDATE_MARKER,
  GPS_LATEST_SAMPLE,
  HEALTH_MARKER_PATH,
} from 'config';
import { existsSync, readFileSync } from 'fs';
import { jsonrepair } from 'jsonrepair';
import { ILED, IService } from 'types';
import { isTimeSet, setGnssTime, setTime } from 'util/lock';
import { BEE_COLORS, COLORS, updateLED } from '../util/led';
import * as console from 'console';
import { isPrivateLocation } from 'util/privacy';
import { fileExists, getOdcApiState } from 'util/index';
import { getConfig } from 'sqlite/config';
import { getUploadMode, isInternetHealthy, isLTEHealthy } from 'util/lte';
import { FrameKmUploadMode } from 'types/motionModel';
import { promiseExec } from 'util/common';
import { Instrumentation } from 'util/instrumentation';
import { CPU_MEM_LOG_PATH } from 'config/bee';
import { access } from 'fs/promises';
import { createReadStream } from 'fs';
import { constants } from 'fs';
import { createInterface } from 'readline';
import { getValueFromRedis, RedisFrameCountKeys } from 'util/redis';

let mostRecentPing = 0;
let lastSuccessfulLock = 0;
let lastSuccessfulPing = process.uptime() * 1000; // Initialize with current uptime in milliseconds
let isFirmwareUpdate = false;
let isPreviewInProgress = false;
let isLedControlledByDashcam = true;
let lastTimeCheckWasPrivate = false;

const HEARTBEAT_INTERVAL_MS = 4 * 60 * 1000; // 4 minutes
const DIM_GPS_LIGHT_DELAY = 20000;
const DIM_INTERNET_STATUS_LIGHT_DELAY = 90000;

export const setMostRecentPing = (_mostRecentPing: number) => {
  mostRecentPing = _mostRecentPing;
};

export const switchToFirmwareUpdate = (state: boolean) => {
  isFirmwareUpdate = state;
};

export const setPreviewStatus = (state: boolean) => {
  isPreviewInProgress = state;
};

export const getPreviewStatus = () => {
  return isPreviewInProgress;
};

export const setIsLedControlledByDashcam = (state: boolean) => {
  isLedControlledByDashcam = state;
};

export const isCameraBridgeServiceActive = async (): Promise<boolean> => {
  if (await getConfig('isEndToEndTestingEnabled')) {
    return true;
  }

  try {
    const result = spawnSync('systemctl', ['is-active', 'camera-bridge'], {
      encoding: 'utf-8',
    });

    if (result.error) {
      console.log('failed to check if camera running:', result.error);
      return false;
    }
    const res = result.stdout.trim();
    return res === 'active';
  } catch (e) {
    console.log('failed to check if camera running:', e);
  }
  return false;
};

export const fetchGNSSLatestSample = async () => {
  let gpsSample: any = null;

  try {
    const exists = await fileExists(GPS_LATEST_SAMPLE);
    if (exists) {
      const data = readFileSync(GPS_LATEST_SAMPLE, {
        encoding: 'utf-8',
      });
      try {
        gpsSample = JSON.parse(jsonrepair(data));
      } catch (e) {
        // console.log('Latest.log Parse Error:', e);
      }
    }
  } catch (e) {
    console.log('failed to read ', GPS_LATEST_SAMPLE);
  }
  return gpsSample;
};

export const startCamera = () => {
  exec(CMD.START_CAMERA, (error: ExecException | null) => {
    if (!error) {
      console.log('Camera restarted');
    }
  });
};

export const restartCamera = () => {
  exec(CMD.RESTART_CAMERA, (error: ExecException | null) => {
    if (!error) {
      console.log('Camera restarted');
    }
  });
};

const createHealthMarker = () => {
  exec('touch ' + HEALTH_MARKER_PATH);
};

const isFirmwareUpdateInProcess = () => {
  return existsSync(FIRMWARE_UPDATE_MARKER);
};

export const somethingIsConnectedToDevice = async () => {
  try {
    const { stdout } = await promiseExec('iw dev wlp1s0f0 station dump');
    return stdout.includes('Station');
  } catch (error) {
    console.error('Error checking if something is connected to device:', error);
    return false;
  }
};

const getFrameCountValue = async (key: string): Promise<number> => {
  try {
    const value = await getValueFromRedis(key);
    if (value !== null) {
      const parsed = parseFloat(value);
      if (!isNaN(parsed)) return parsed;
    }
  } catch (e) {
    console.error(`Error reading ${key} from Redis:`, e);
  }
  return -1.0; // default
};

async function readLastProcessMetrics(
  logFilePath: string,
): Promise<Record<string, any>> {
  try {
    await access(logFilePath, constants.F_OK); // Check if file exists
  } catch {
    // File doesn't exist, return empty data
    console.error(`Log file not found: ${logFilePath}`);
    return {
      cpu_usage: {},
      memory_usage: {},
      cpu_ticks: {},
      memory_rss: {},
      vmrss_kb: {},
      vmswap_kb: {},
    };
  }

  const stream = createReadStream(logFilePath, { encoding: 'utf-8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  const lines: string[] = [];
  const MAX_LINES = 20; // Read only the last 100 lines

  for await (const line of rl) {
    lines.push(line);
    if (lines.length > MAX_LINES) {
      lines.shift(); // Keep only the last MAX_LINES
    }
  }

  lines.reverse(); // Reverse for processing
  const cpuUsage: Record<string, number> = {};
  const memoryUsage: Record<string, number> = {};
  const cpuTicks: Record<string, number> = {};
  const memoryRss: Record<string, number> = {};
  const vmrssKb: Record<string, number> = {};
  const vmswapKb: Record<string, number> = {};
  const seenProcesses = new Set<string>();

  for (const line of lines) {
    if (
      line.startsWith(
        'timestamp,pid,process_name,cpu_percent,memory_percent,cpu_ticks,memory_rss',
      )
    ) {
      break; // Stop at header row
    }

    const parts = line.split(',');
    if (parts.length !== 9) continue;

    const [
      _timestamp,
      _pid,
      process_name,
      cpu_percent,
      memory_percent,
      cpu_tick_part,
      memory_rss_part,
      vmrss_kb_part,
      vmswap_kb_part,
    ] = parts;
    // replace . and - with _ to avoid issues with JSON keys
    const process_name_key = process_name.replace(/\.|-/g, '_');

    if (seenProcesses.has(process_name_key)) {
      break; // Stop if process name repeats
    }

    cpuUsage[process_name_key] = parseFloat(cpu_percent);
    memoryUsage[process_name_key] = parseFloat(memory_percent);
    cpuTicks[process_name_key] = parseFloat(cpu_tick_part);
    memoryRss[process_name_key] = parseFloat(memory_rss_part);
    vmrssKb[process_name_key] = parseFloat(vmrss_kb_part);
    vmswapKb[process_name_key] = parseFloat(vmswap_kb_part);

    seenProcesses.add(process_name_key);
  }

  const frame_count_rgb = await getFrameCountValue(RedisFrameCountKeys.RGB);
  const frame_count_left = await getFrameCountValue(RedisFrameCountKeys.LEFT);
  const frame_count_right = await getFrameCountValue(RedisFrameCountKeys.RIGHT);

  return {
    cpu_usage: cpuUsage,
    memory_usage: memoryUsage,
    cpu_ticks: cpuTicks,
    memory_rss: memoryRss,
    vmrss_kb: vmrssKb,
    vmswap_kb: vmswapKb,
    frame_count_rgb,
    frame_count_left,
    frame_count_right,
  };
}

export const isGpsLock = (gpsSample: any) => {
  const lock =
    gpsSample &&
    gpsSample.fix === '3D' &&
    Number(gpsSample.hdop) &&
    gpsSample.hdop < 5 &&
    Number(gpsSample.eph) &&
    gpsSample.eph < 15;
  return lock;
};

let blinking = false;
let gpsLED: ILED = BEE_COLORS.BLUE;
let internetStatusLED: ILED = BEE_COLORS.BLUE;

export const getIsInternetLedOn = () => {
  return internetStatusLED === BEE_COLORS.BLUE;
};

export const getIsGnssLedOn = () => {
  return gpsLED === BEE_COLORS.BLUE;
};

export const HeartBeatService: IService = {
  execute: async () => {
    try {
      createHealthMarker();

      if (isFirmwareUpdateInProcess()) {
        blinking = !blinking;
        if (blinking) {
          updateLED(COLORS.BLACK, COLORS.BLACK, COLORS.BLACK);
          return;
        }
      }

      // No need to track GPS and camera status for Bee. It's cool by itself
      const gpsSample = await fetchGNSSLatestSample();

      if (gpsSample && gpsSample.time_resolved === 1) {
        setGnssTime(new Date(gpsSample.utc_time).getTime());
        if (!isTimeSet()) {
          await setTime(new Date(gpsSample.utc_time));
        }
      }

      gpsLED = BEE_COLORS.BLUE;
      internetStatusLED = BEE_COLORS.BLUE;

      const uploadMode = await getUploadMode();
      if (uploadMode !== FrameKmUploadMode.APP) {
        if (await isInternetHealthy()) {
          lastSuccessfulPing = process.uptime() * 1000;
          internetStatusLED = BEE_COLORS.BLUE;
        } else {
          const internetLostPeriod =
            process.uptime() * 1000 - lastSuccessfulPing;
          if (internetLostPeriod > DIM_INTERNET_STATUS_LIGHT_DELAY) {
            internetStatusLED = BEE_COLORS.BLACK;
          }
        }
      } else {
        // For app upload mode, we don't track LTE health
        if (await somethingIsConnectedToDevice()) {
          internetStatusLED = BEE_COLORS.BLUE;
        } else {
          internetStatusLED = BEE_COLORS.BLACK;
        }
      }

      if (isGpsLock(gpsSample)) {
        gpsLED = BEE_COLORS.BLUE;
        lastSuccessfulLock = Date.now();
        if (await isPrivateLocation(gpsSample.latitude, gpsSample.longitude)) {
          lastTimeCheckWasPrivate = true;
          gpsLED = BEE_COLORS.RED;
        } else {
          lastTimeCheckWasPrivate = false;
        }
      } else {
        if (gpsSample) {
          const gpsLostPeriod = lastSuccessfulLock
            ? Math.abs(Date.now() - lastSuccessfulLock)
            : 70000;
          if (gpsLostPeriod > DIM_GPS_LIGHT_DELAY && !lastTimeCheckWasPrivate) {
            gpsLED = BEE_COLORS.WHITE;
          }
        }
      }
      updateLED(internetStatusLED, gpsLED, COLORS.GREEN);
    } catch (e: unknown) {
      console.log('LED service failed with error', e);
    }
  },
  interval: 1000,
};

export const HeartBeatTelemetryService: IService = {
  execute: async () => {
    try {
      const systemPerformanceMetrics =
        await readLastProcessMetrics(CPU_MEM_LOG_PATH);
      const odcApiInfo = await getOdcApiState();

      Instrumentation.add({
        event: 'DashcamHeartbeat',
        message: JSON.stringify({
          systemPerformanceMetrics,
          odcApiInfo,
        }),
      });
    } catch (e: unknown) {
      console.log('Heartbeat Telemetry service failed with error', e);
    }
  },
  interval: HEARTBEAT_INTERVAL_MS,
};
