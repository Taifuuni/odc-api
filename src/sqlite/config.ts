import { getAppDataSource, getAsync, getDb, runAsync } from './index';
import {
  FrameKmUploadMode,
  SystemConfig,
  UPLOAD_MODE_KEY,
} from 'types/motionModel';
import { isWifiDevice } from 'util/wifiModel';
import { promiseExec } from 'util/common';
import { killWifiClient } from 'util/wifiClient/wifiClientStatusHelpers';
import { LTE_INTERFACE_NAME } from 'util/lte';
import { Config } from '../entities/entities/Config';
import { In } from 'typeorm';
import { sendUploadModeToBK } from 'util/bkutils';
import { isBKEnabledAndLteDevice } from 'util/gnssAuth';

export const DEFAULT_TRIP_TRIM_DISTANCE = 100;
export const DEFAULT_TRIM_DISTANCE_FROM_SERVER_KEY =
  'defaultTrimDistanceFromServer';

const defaultConfig: SystemConfig = {
  DX: 8,
  GnssFilter: {
    '3dLock': true,
    minSatellites: 4,
    hdop: 4,
    gdop: 6,
    eph: 10,
  },
  Privacy: {},
  MaxPendingTime: 1000 * 60 * 60 * 24 * 10,
  isCornerDetectionEnabled: true,
  isLightCheckDisabled: false,
  isDebugLogEnabled: true,
  isInitialised: false,
  isGyroCalibrationEnabled: false,
  isAccelerometerCalibrationEnabled: false,
  isTripTrimmingEnabled: true,
  TrimDistance: DEFAULT_TRIP_TRIM_DISTANCE, // in meters
  ChanceOfGnssAuthCheck: 0,
  lastTrimmed: 0,
  FrameKmLengthMeters: 1000,
  privacyRadius: 200,
  SpeedToIncreaseDx: 24, // in meters per second
  HdcSwappiness: 20,
  HdcsSwappiness: 60,
  BeeSwappiness: 20,
  isProcessingEnabled: true,
  isBrokenImageFixForHdcsEnabled: true,
  isEndToEndTestingEnabled: false,
  isUSBRecordingEnabled: true,
  isLowPowerModeEnabled: false,
  pluginsLocked: false,
};

const cachedConfig: { [key: string]: any } = {};

export const initializeUploadMode = async (): Promise<void> => {
  const db = await getDb();
  if (!db) {
    console.error('Database not initialized, cannot set upload mode');
    return;
  }

  const config = await getConfig(UPLOAD_MODE_KEY, true);
  if (!config) {
    console.log('Upload mode not set, initializing to default');
    if (await isWifiDevice()) {
      console.log('Setting default upload mode to APP for WiFi device');
      await setConfig(UPLOAD_MODE_KEY, FrameKmUploadMode.APP);
    } else {
      console.log('Setting default upload mode to LTE for non-WiFi device');
      await setConfig(UPLOAD_MODE_KEY, FrameKmUploadMode.LTE);
    }
  } else {
    console.log(`Upload mode already set to ${config}`);
  }

  const uploadMode = await getConfig(UPLOAD_MODE_KEY, true);
  if (uploadMode === FrameKmUploadMode.LTE) {
    console.log(`Upload mode is set to ${uploadMode}, killing wifi.`);
    await killWifiClient();
    await promiseExec('systemctl restart lte');
    await promiseExec(`ip link set ${LTE_INTERFACE_NAME} up`);
  } else {
    try {
      await promiseExec(`ip link set ${LTE_INTERFACE_NAME} down`);
    } catch (error) {
      console.error('Error bringing down LTE interface:', error);
    }
  }

  if (uploadMode === FrameKmUploadMode.WIFI) {
    console.log('Switching to WiFi client mode');
    try {
      await promiseExec('systemctl restart wpa_supplicant');
    } catch (error) {
      console.error('Error restarting wpa_supplicant:', error);
    }
  } else {
    console.log('Not in WiFi client mode, stopping wpa_supplicant');
    try {
      await promiseExec('systemctl stop wpa_supplicant');
    } catch (error) {
      console.error('Error stopping wpa_supplicant:', error);
    }
  }

  if (await isBKEnabledAndLteDevice()) {
    const success = await sendUploadModeToBK(uploadMode);
    if (!success) {
      console.error('Failed to send upload mode to BK');
    }
  }
};

export const getConfig = async (
  keys: string | string[],
  ignoreCache = false,
) => {
  const selectSQL = Array.isArray(keys)
    ? `SELECT key, value FROM config WHERE key IN (${keys
        .map(() => '?')
        .join(', ')})`
    : `SELECT value FROM config WHERE key = ?`;

  try {
    const rows = (
      Array.isArray(keys)
        ? await getAsync(selectSQL, keys)
        : await getAsync(selectSQL, [keys])
    ) as { key: string; value: any }[];

    // Transform the result based on the input type
    if (Array.isArray(keys)) {
      // Return an object with key-value pairs
      return rows.reduce((acc: any, row: any) => {
        let value = row?.value ? JSON.parse(row.value) : undefined;
        if ((value === undefined || value === null) && !ignoreCache) {
          value = getCachedValue(row.key);
        } else {
          // cache it
          cachedConfig[row.key] = value;
        }
        acc[row.key] = value;
        return acc;
      }, {});
    } else {
      // Return the value for the single key
      let value = rows[0]?.value ? JSON.parse(rows[0].value) : undefined;
      if ((value === undefined || value === null) && !ignoreCache) {
        value = getCachedValue(keys);
      } else {
        // cache it
        cachedConfig[keys] = value;
      }
      return value;
    }
  } catch (error) {
    console.error('Error during retrieving from config table:', error);
    if (ignoreCache) {
      return undefined;
    }
    return Array.isArray(keys)
      ? keys.reduce((acc: any, key: any) => {
          acc[key] = getCachedValue(key);
          return acc;
        }, {})
      : getCachedValue(keys);
  }
};

export const getConfigMulti = async (
  keys: string[],
  ignoreCache = false,
): Promise<Record<string, any>> => {
  const configRepository = getAppDataSource().getRepository(Config);
  try {
    const rows = await configRepository.find({
      where: {
        key: In(keys),
      },
    });
    console.log('Config rows:', rows);

    const acc: Record<string, any> = {};
    for (const row of rows) {
      let value = row.value ? JSON.parse(row.value) : undefined;
      if ((value === undefined || value === null) && !ignoreCache) {
        value = getCachedValue(row.key);
      } else {
        // cache it
        cachedConfig[row.key] = value;
      }
      acc[row.key] = value;
    }

    // populate any cached values for keys not found in DB
    for (const key of keys) {
      if ((acc[key] === undefined || acc[key] === null) && !ignoreCache) {
        acc[key] = getCachedValue(key);
      }
    }
    return acc;
  } catch (error) {
    console.error('Error during retrieving from config table:', error);
    if (ignoreCache) {
      return {};
    }
    return keys.reduce((acc: any, key: any) => {
      acc[key] = getCachedValue(key);
      return acc;
    }, {});
  }
};

export const getConfigSingle = async (
  key: string,
  ignoreCache = false,
): Promise<any> => {
  return (await getConfigMulti([key], ignoreCache))[key];
};

export const getFullConfig = async () => {
  const configRepository = getAppDataSource().getRepository(Config);
  try {
    const rows = await configRepository.find();
    const config: { [key: string]: any } = {};
    rows.forEach(row => {
      if (row && row.value !== undefined) {
        try {
          // row.value might be null but that's ok
          config[row.key] = JSON.parse(row.value as string);
        } catch (e) {
          config[row.key] = row.value;
        }
      }
    });
    return config;
  } catch (error) {
    console.error('Error during retrieving from config table:', error);
    return {};
  }
};

export const setConfigDataSource = async (key: string, value: any) => {
  try {
    const configRepository = getAppDataSource().getRepository(Config);
    await configRepository.upsert(
      {
        key,
        value: JSON.stringify(value),
      },
      ['key'],
    );
  } catch (error) {
    console.error('Error during inserting into config table:', error);
  }
};

export const setConfig = async (key: string, value: any) => {
  const insertSQL = `INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`;
  const valueJSON = JSON.stringify(value);

  try {
    await runAsync(insertSQL, [key, valueJSON]);
  } catch (error) {
    console.error('Error during inserting into config table:', error);
  }
};

export const updateConfig = async (configItems: SystemConfig) => {
  let insertSQL = `INSERT OR REPLACE INTO config (key, value) VALUES `;

  const valueTuples = [];
  const queryParams = [];

  if (!isValidConfig(configItems)) {
    console.log('Config is invalid');
    return;
  }

  for (const key of Object.keys(configItems)) {
    valueTuples.push(`(?, ?)`);
    queryParams.push(
      key,
      JSON.stringify(configItems[key as keyof SystemConfig]),
    );
  }
  insertSQL += valueTuples.join(', ');

  try {
    await runAsync(insertSQL, queryParams);
  } catch (error) {
    console.error('Error during bulk inserting/updating config table:', error);
  }
};

export const updateConfigKey = async (key: string, value: any) => {
  const insertSQL = `INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`;
  const valueJSON = JSON.stringify(value);

  try {
    await runAsync(insertSQL, [key, valueJSON]);
  } catch (error) {
    console.error('Error during inserting into config table:', error);
  }
};

export const getDefaultConfig = (): SystemConfig => {
  return defaultConfig;
};

export const updateTrimDistanceInDefaultConfig = (trimDistance: number) => {
  defaultConfig.TrimDistance = trimDistance;
};

/**
 * The purpose of this function to provide a safe-check for cases,
 * when SQLite read operation fails, and we can return the result of last successful read
 * Random BUSY or LOCKED errors are common for SQLite
 * @param key
 * @returns cached value if exists, otherwise default value
 */
export const getCachedValue = (key: string) => {
  return cachedConfig[key] !== undefined
    ? cachedConfig[key]
    : defaultConfig[key as keyof SystemConfig];
};

let FAST_SPEED_COLLECTION_MODE = false;
export const getDX = () => {
  let dx = getCachedValue('DX');
  if (FAST_SPEED_COLLECTION_MODE) {
    dx *= 1.5;
  }
  return Math.round(dx);
};

export const setFastSpeedCollectionMode = (value: boolean) => {
  FAST_SPEED_COLLECTION_MODE = value;
};

export const getCutoffIndex = (currentDx: number) => {
  // let dx = getCachedValue('DX');
  // if (currentDx > dx) {
  //   return 1.5;
  // }
  // Temporarily change to 2 for frame drop investigation
  return 2;
};

export const isValidConfig = (_config: SystemConfig) => {
  const isValid =
    _config &&
    Number(_config.DX) &&
    Number(_config.MaxPendingTime) &&
    typeof _config.isCornerDetectionEnabled === 'boolean' &&
    typeof _config.isLightCheckDisabled === 'boolean' &&
    typeof _config.GnssFilter === 'object';

  _config.isLightCheckDisabled = false;
  return isValid;
};
