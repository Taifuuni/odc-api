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
import { setGnssTime, setTime } from 'util/lock';
import { BEE_COLORS, COLORS, updateLED } from '../util/led';
import * as console from 'console';
import { isPrivateLocation } from 'util/privacy';
import { fileExists } from 'util/index';
import { getConfig } from 'sqlite/config';
import { getUploadMode, isInternetHealthy, isLTEHealthy } from 'util/lte';
import { FrameKmUploadMode } from 'types/motionModel';
import { promiseExec } from 'util/common';

let mostRecentPing = 0;
let lastSuccessfulLock = 0;
let lastSuccessfulPing = process.uptime() * 1000; // Initialize with current uptime in milliseconds
let isFirmwareUpdate = false;
let isPreviewInProgress = false;
let isLedControlledByDashcam = true;
let lastTimeCheckWasPrivate = false;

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

const somethingIsConnectedToDevice = async () => {
  try {
    const { stdout } = await promiseExec('iw dev wlp1s0f0 station dump');
    return stdout.includes('Station');
  } catch (error) {
    console.error('Error checking if something is connected to device:', error);
    return false;
  }
};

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
        setTime();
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
