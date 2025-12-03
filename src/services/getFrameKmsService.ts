import {
  FRAMEKM_CUSTOM_ROOT_FOLDER,
  FRAMEKM_ROOT_FOLDER,
  FRAMEKM_SHORT_ROOT_FOLDER,
  FRAMEKM_VERSION,
  LANDMARKS_METADATA_ROOT_FOLDER,
  METADATA_ROOT_FOLDER,
} from 'config';
import { existsSync, promises as fs } from 'fs';
import { globSync } from 'glob';
import fetch, { FetchError } from 'node-fetch';
import path from 'path';
import { getAsync, getDb, runAsync } from 'sqlite';
import { Database } from 'sqlite3';
import https from 'https';
import { IService } from '../types';
import {
  LAST_KNOWN_LAT,
  LAST_KNOWN_LON,
  setStats,
  updateStats,
} from 'sqlite/stats';
import {
  getAgent,
  getIPAddressForLTE,
  getUploadMode,
  isInternetHealthy,
  isLTEHealthy,
  isLTEServiceEnabled,
  unlinkIfExists,
  uploadLogsIfIntervalPassed,
} from 'util/lte';
import { Instrumentation } from 'util/instrumentation';
import { statSync } from 'fs';
import { callHmApi } from 'util/api';
import { deleteFrameKmByName } from 'sqlite/framekm';
import { FrameKmUploadMode, UPLOAD_MODE_KEY } from 'types/motionModel';
import { packCustomFrameKm } from 'util/motionModel/packaging';
import { isWifiClientHealthy } from './wifiClientService';
import { getConfig } from 'sqlite/config';
import { getUserPluginName } from './pluginService';
import { UserConfig, UserConfigUpdateListener } from 'types/userConfig';

const DEFAULT_PART_SIZE = 6 * 1000 * 1000; // 6MB, smaller for less timeouts
const LEGACY_PART_SIZE = 8 * 1000 * 1000; // 8MB, for backward compatibility with already initialised framekms
const COOKIE_KEY = 'connect.sid';
const USER_INFO = 'userInfo';
const LAST_FLEET_ID = 'lastFleetId';
const JSON_PARSE_ERROR = 'JSON_PARSE_ERROR';
const ENOENT_ERROR = 'ENOENT';
const NEVER_PINGED = -1; // Initialize with current uptime in milliseconds
const MAX_FRAMEKM_RETRIES = 3; // Maximum retries for failed requests
const byPassDataSaverMap: any = {};
export const LTE_ONLY_APP_BUILD_NUMBER = '10.0.833';
export const WIFI_CONNECT_APP_BUILD_NUMBER = '10.0.8331';
const ODC_API_LOG_INTERVAL_MS = 2 * 60 * 60 * 1000; // 2 hours

export const getAppBuildNumberBasedOnUploadMode = async (): Promise<string> => {
  const uploadMode = await getUploadMode();
  switch (uploadMode) {
    case FrameKmUploadMode.WIFI:
      return WIFI_CONNECT_APP_BUILD_NUMBER;
    case FrameKmUploadMode.LTE:
      return LTE_ONLY_APP_BUILD_NUMBER;
    default:
      return LTE_ONLY_APP_BUILD_NUMBER;
  }
};

class FrameKmRequestError extends Error {
  errorString: string;
  constructor(message: string, errorString?: string) {
    super(message);
    this.errorString = errorString || '';
  }
}

class FrameKmUploadError extends Error {
  errorString: string;
  status: number;
  constructor(message: string, status: number, errorString?: string) {
    super(message);
    this.status = status;
    this.errorString = errorString || '';
  }
}

class FrameKmCommitError extends Error {
  errorString: string;
  status: number;
  constructor(message: string, status: number, errorString?: string) {
    super(message);
    this.status = status;
    this.errorString = errorString || '';
  }
}

interface Part {
  ETag: string;
  PartNumber: number;
  size: number;
}

class SqlStorage {
  db: Database | undefined = undefined;
  tableName: string;

  constructor(tableName: string) {
    this.tableName = tableName;
  }

  async init() {
    this.db = await getDb();
  }

  async setItem(key: string, value: string) {
    if (!this.db) {
      throw new Error('db not initialized');
    }
    console.log('setItem', key);
    await runAsync(
      `INSERT OR REPLACE INTO ${this.tableName} (key, value) VALUES (?, ?)`,
      [key, value],
    );
  }

  async getItem(key: string) {
    if (!this.db) {
      throw new Error('db not initialized');
    }
    const result = (await getAsync(
      `SELECT value FROM ${this.tableName} WHERE key = ?`,
      [key],
    )) as any[];
    if (result.length === 0) {
      return undefined;
    }
    return result[0].value;
  }

  async del(key: string) {
    if (!this.db) {
      throw new Error('db not initialized');
    }
    await runAsync(`DELETE FROM ${this.tableName} WHERE key = ?`, [key]);
  }

  async keys() {
    if (!this.db) {
      throw new Error('db not initialized');
    }

    const result = (await getAsync(
      `SELECT key FROM ${this.tableName}`,
    )) as any[];
    return result.map((row: any) => row.key);
  }
}

export enum LteFkmStatus {
  INIT = 'INIT',
  REQUEST_SUCCESS = 'REQUEST_SUCCESS',
  UPLOAD_SUCCESS = 'UPLOAD_SUCCESS',
  COMMIT_SUCCESS = 'COMMIT_SUCCESS',
  ERROR = 'ERROR',
}

interface CookieAuthResponse {
  username: string;
  loginProvider: string;
}

// null if not logged in, otherwise returns login info
export const getLoginInfo = async (): Promise<CookieAuthResponse | null> => {
  try {
    const cookie = await getAuthCookie();
    if (!cookie) {
      console.log('FKM Uploads - No cookie found, not logged in');
      return null;
    }

    const response = await callHmApi('/companion/session', {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    });

    if (!response.ok) {
      console.log(
        `FKM Uploads - isLoggedIn request failed with status ${response.status}`,
      );
      return null;
    }

    const data: any = await response.json();

    return {
      username: data.username || 'unknown',
      loginProvider: data.loginProvider || 'unknown',
    };
  } catch (error) {
    console.error('FKM Uploads - Error getting login info:', error);
    return null;
  }
};

export async function getLTEUploadStatus() {
  if ((await getUploadMode()) === FrameKmUploadMode.APP) {
    return [];
  }

  const results: any[] = [];
  try {
    const keys = await fkmStorage.keys();
    for (const key of keys) {
      let item = '';
      try {
        item = await fkmStorage.getItem(key);
        const { status } = JSON.parse(item);
        const fkmString = key.split('_');
        const numFrames = parseInt(fkmString[fkmString.length - 2] || '0') || 0;
        const result = {
          name: key,
          status,
          numFrames,
        };
        results.push(result);
      } catch (e) {
        console.log(
          'JSON parse fkmStorage error for key ' + key + ', item: ' + item,
          e,
        );
      }
    }
    return results;
  } catch (e) {
    console.log('getLTEUploadStatus error', e);
  }
  return results;
}

export async function passCookieToStorage(cookie: string) {
  cookie = cookie.replace(/["']/g, ''); // remove quotes if present
  await cookieStorage.setItem(COOKIE_KEY, cookie);
}

export async function getAuthCookie() {
  const cookie = await cookieStorage.getItem(COOKIE_KEY);
  if (typeof cookie !== 'string') {
    return '';
  }
  return cookie.replace(/["']/g, ''); // remove quotes if present
}

export async function passUserInfoToStorage(userInfo: string) {
  await cookieStorage.setItem(USER_INFO, userInfo);
}

export async function getUserInfo() {
  return await cookieStorage.getItem(USER_INFO);
}

export async function passLastFleetIdToStorage(fleetId: string) {
  await cookieStorage.setItem(LAST_FLEET_ID, fleetId);
}

export async function getLastFleetId() {
  return await cookieStorage.getItem(LAST_FLEET_ID);
}

// List of rejection errors. If the request fails with one of these errors, the framekm will be deleted.
const FRAMEKM_UPLOAD_REJECTIONS_TTL = 60 * 60 * 1000; // 1 hour
let frameKmUploadRejections: string[] = [];
let frameKmUploadRejectionsLastFetch = Date.now();

async function getFrameKmUploadRejections() {
  if (
    frameKmUploadRejections.length === 0 ||
    Date.now() - frameKmUploadRejectionsLastFetch >
      FRAMEKM_UPLOAD_REJECTIONS_TTL
  ) {
    console.log('FKM Uploads - rejections empty or expired, attempting fetch');
    const response = await callHmApi('/companion/globalconfig', {
      method: 'GET',
    });
    if (!response.ok) {
      throw new Error(
        `getFrameKmUploadRejections status: ${response.status}, statusText: ${response.statusText}`,
      );
    }
    const responseJson: any = await response.json();
    frameKmUploadRejections = responseJson.frameKmUploadRejections || [];
    frameKmUploadRejectionsLastFetch = Date.now();
    console.log(
      'FKM Uploads - Framekm upload rejections',
      frameKmUploadRejections,
    );
  }
  return frameKmUploadRejections;
}

async function postFrameKmRequest(framekm_name: string) {
  let metadata: any = {};
  let landmarks: any = [];
  try {
    metadata = JSON.parse(
      await fs.readFile(
        path.join(METADATA_ROOT_FOLDER, framekm_name) + '.json',
        'utf-8',
      ),
    );
    await setStats(LAST_KNOWN_LAT, metadata?.frames?.[0]?.lat);
    await setStats(LAST_KNOWN_LON, metadata?.frames?.[0]?.lon);
  } catch (e: any) {
    throw new FrameKmRequestError(
      `postFrameKmRequest error: ${e.message}`,
      `Failed to read metadata file: ${e.message}`,
    );
  }
  try {
    landmarks = JSON.parse(
      await fs.readFile(
        path.join(LANDMARKS_METADATA_ROOT_FOLDER, framekm_name) + '.json',
        'utf-8',
      ),
    );
  } catch (e: any) {
    landmarks = undefined;
    console.log(
      'Landmarks not found. Possibly didnt exist for the outdated Framekm:',
      e,
    );
  }
  const framekmVersion = metadata.bundle.version || FRAMEKM_VERSION;
  const url = `/framekm/request/${framekmVersion}`;

  const supportsDataSaver =
    framekmVersion >= '1.12' && !byPassDataSaverMap[framekm_name];

  const appBuildNumber = await getAppBuildNumberBasedOnUploadMode();

  const data = {
    metadata: {
      numFrames: metadata.bundle.numFrames,
      numBytes: metadata.bundle.size,
      numBytesShort: metadata.bundle.numBytesShort,
      deviceType: metadata.bundle.deviceType,
      loraDeviceId: metadata.bundle.loraDeviceId,
      quality: metadata.bundle.quality,
      keyframeDistance: metadata.bundle.keyframeDistance,
      resolution: metadata.bundle.resolution,
      privacyModelHash: metadata.bundle.privacyModelHash,
      modelHashes: metadata.bundle.modelHashes,
      deviceId: metadata.bundle.deviceId,
      uploadedWithBeeLTE: true,
      calibM2: metadata.bundle.calibM2,
      calibD2: metadata.bundle.calibD2,
      calibRRgb: metadata.bundle.calibRRgb,
      calibFocalLengthPx: metadata.bundle.calibFocalLengthPx,
      calibFx: metadata.bundle.calibFx,
      calibFy: metadata.bundle.calibFy,
      calibCx: metadata.bundle.calibCx,
      calibCy: metadata.bundle.calibCy,
      isUserPluginEnabled: metadata.bundle.isUserPluginEnabled,
    },
    frames: metadata.frames,
    landmarks: supportsDataSaver ? landmarks : undefined,
    appBuildNumber: appBuildNumber,
    firmwareVersion: metadata.bundle.firmwareVersion || '',
    partSize: DEFAULT_PART_SIZE,
  };

  // writeFileSync(
  //   PUBLIC_FOLDER + '/' + framekm_name + '.json',
  //   JSON.stringify(data),
  //   { encoding: 'utf-8' }
  // );

  const response = await callHmApi(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw new FrameKmRequestError(
      `postFrameKmRequest status: ${response.status}, statusText: ${response.statusText}`,
    );
  }

  const responseJson: any = await response.json();
  console.log('framekm request response received');
  if (responseJson.err) {
    throw new FrameKmRequestError(
      `postFrameKmRequest error: ${responseJson.err}`,
      responseJson.err,
    );
  }

  return responseJson;
}

export async function cleanup(framekm: string) {
  await unlinkIfExists(path.join(FRAMEKM_ROOT_FOLDER, framekm));
  await unlinkIfExists(path.join(FRAMEKM_SHORT_ROOT_FOLDER, framekm));
  await unlinkIfExists(path.join(FRAMEKM_CUSTOM_ROOT_FOLDER, framekm));
  await unlinkIfExists(path.join(METADATA_ROOT_FOLDER, framekm) + '.json');
  await unlinkIfExists(
    path.join(LANDMARKS_METADATA_ROOT_FOLDER, framekm) + '.json',
  );
  await fkmStorage.del(framekm);
  await deleteFrameKmByName(framekm);
}

const unexpectedFrameKmErrorCounts = new Map<string, number>();

async function processFrameKms(requestRejectionMessages: string[]) {
  const framekms = await fkmStorage.keys();
  if (framekms.length === 0) {
    return;
  }

  framekms.reverse(); // Process the newest framekms first (see EDGE-1090)
  for (const framekm of framekms) {
    if (
      (unexpectedFrameKmErrorCounts.get(framekm) || 0) >= MAX_FRAMEKM_RETRIES
    ) {
      // Prevent retrying of the same FrameKM unknown error too often
      continue;
    }
    try {
      let { status } = JSON.parse(await fkmStorage.getItem(framekm));
      console.log(`Processing ${framekm} with status ${status}`);
      if (status === LteFkmStatus.INIT) {
        console.log(`Requesting ${framekm}`);
        const res = await postFrameKmRequest(framekm);
        status = LteFkmStatus.REQUEST_SUCCESS;
        let nextState: any = {
          status,
          signedContentUrls: res.signedContentUrls,
          id: res.id,
          type: res.type,
          frameIndicesToUpload: res.frameIndicesToUpload,
        };
        console.log(
          `================== REQUESTED ${res.type} FRAMEKM ===================`,
        );
        let packed = true;
        if (res.type === 'dataSaver') {
          if (res.frameIndicesToUpload?.length) {
            packed = await packCustomFrameKm(
              framekm,
              res.frameIndicesToUpload as number[],
              res.id,
            );
            if (packed) {
              console.log(
                '================== SUCCESSFULLY PACKED CUSTOM ONE ===================',
              );
              console.log(
                `Going to proceed with upload of custom framekm with ${res.frameIndicesToUpload.length} frames included`,
              );
            } else {
              byPassDataSaverMap[framekm] = true;
              await unlinkIfExists(
                path.join(LANDMARKS_METADATA_ROOT_FOLDER, framekm) + '.json',
              );
              throw new FrameKmRequestError(
                `postFrameKmRequest error: Problem Packaging Custom FrameKm`,
                'Custom_Packaging_Error',
              );
            }
          } else {
            console.log(
              '================== DATASAVER MODE: EMPTYING FRAMEKM ===================',
            );
            status = LteFkmStatus.UPLOAD_SUCCESS;
            nextState = {
              status,
              id: res.id,
              type: res.type,
              multiparts: [],
            };
          }
        } else {
          console.log(
            `Going to proceed with upload of ${res.type || 'full'} framekm`,
          );
        }

        await fkmStorage.setItem(framekm, JSON.stringify(nextState));
        Instrumentation.add({
          event: 'DashcamLTEUploadEvent',
          message: JSON.stringify({
            framekm,
            status,
            signedContentUrls: res.signedContentUrls.length,
            id: res.id,
            type: res.type,
            framesLength: res.frameIndicesToUpload?.length || 0,
          }),
        });
      }
      if (status === LteFkmStatus.REQUEST_SUCCESS) {
        console.log(`Uploading ${framekm}`);
        const { signedContentUrls, id, type, frameIndicesToUpload } =
          JSON.parse(await fkmStorage.getItem(framekm));
        let frameKmFolder = FRAMEKM_ROOT_FOLDER;
        if (type === 'dataSaver' && frameIndicesToUpload?.length) {
          frameKmFolder = FRAMEKM_CUSTOM_ROOT_FOLDER;
        } else if (type === 'short') {
          frameKmFolder = FRAMEKM_SHORT_ROOT_FOLDER;
        }
        const startTime = Date.now();
        const multiparts = await uploadFrameKmToS3(
          signedContentUrls,
          id,
          path.join(frameKmFolder, framekm),
          framekm,
          DEFAULT_PART_SIZE,
        );
        status = LteFkmStatus.UPLOAD_SUCCESS;
        const nextState = {
          status,
          id,
          type,
          multiparts,
        };
        await fkmStorage.setItem(framekm, JSON.stringify(nextState));
        Instrumentation.add({
          event: 'DashcamLTEUploadEvent',
          message: JSON.stringify({
            framekm,
            status,
            id,
            type,
            multiparts: multiparts.length,
          }),
        });
        const uploadTime = Date.now() - startTime;
        const size = multiparts.reduce(
          (acc, part) => acc + (part?.size || 0),
          0,
        );
        Instrumentation.add({
          event: 'DashcamUploadPerformance',
          size,
          message: JSON.stringify({
            framekm,
            uploadTime,
          }),
        });
      }
      if (status === LteFkmStatus.UPLOAD_SUCCESS) {
        console.log(`Committing ${framekm}`);
        const { id, type, multiparts } = JSON.parse(
          await fkmStorage.getItem(framekm),
        );
        await commitFrameKm(id, multiparts);
        const fkm_path = path.join(
          type === 'short'
            ? FRAMEKM_SHORT_ROOT_FOLDER
            : type === 'dataSaver'
              ? FRAMEKM_CUSTOM_ROOT_FOLDER
              : FRAMEKM_ROOT_FOLDER,
          framekm,
        );
        let fileSizeInBytes = 0;
        let metadataFileSizeInBytes = 0;
        if (existsSync(fkm_path)) {
          const stats = statSync(fkm_path);
          fileSizeInBytes = stats.size;
        }
        if (existsSync(path.join(METADATA_ROOT_FOLDER, framekm + '.json'))) {
          const metadataStats = statSync(
            path.join(METADATA_ROOT_FOLDER, framekm + '.json'),
          );
          metadataFileSizeInBytes = metadataStats.size;
        }
        await updateStats(fileSizeInBytes + metadataFileSizeInBytes);
        status = LteFkmStatus.COMMIT_SUCCESS;
        const nextState = { status };
        await fkmStorage.setItem(framekm, JSON.stringify(nextState));
        Instrumentation.add({
          event: 'DashcamLTEUploadEvent',
          message: JSON.stringify({
            framekm,
            status,
            type,
            fileSizeInBytes,
            metadataFileSizeInBytes,
          }),
        });
      }
      if (status === LteFkmStatus.COMMIT_SUCCESS) {
        console.log(`Done ${framekm}`);
        await cleanup(framekm);
      }
      unexpectedFrameKmErrorCounts.set(framekm, 0);
    } catch (e) {
      console.log('Frame ', framekm, 'failed');

      let status = LteFkmStatus.ERROR;
      try {
        status =
          JSON.parse(await fkmStorage.getItem(framekm)).status ||
          LteFkmStatus.ERROR;
      } catch (error) {
        console.log('Failed to get status from fkmStorage', error);
      }

      if (e instanceof FetchError) {
        console.log('FetchError', e.message);
        throw e;
      } else if (e instanceof Error && (e as any).code === 'ENOENT') {
        console.log(`Error: ${e}`);
        if (
          e.message.includes('no such file or directory') &&
          e.message.includes(framekm)
        ) {
          console.log(
            `Framekm file ${framekm} not found, deleting leftover framekm data`,
          );
          await cleanup(framekm);
          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status: status,
              error: e.message,
            }),
          });
        } else {
          console.log('File not recognized, taking no action');
        }
      } else if (e instanceof FrameKmRequestError) {
        console.log('FrameKmRequestError', e);
        console.log(e.errorString);
        const modifiedErrorString = e.errorString.replace('Error: ', '');
        if (
          modifiedErrorString.includes(JSON_PARSE_ERROR) ||
          modifiedErrorString.includes(ENOENT_ERROR) ||
          requestRejectionMessages.some(msg =>
            modifiedErrorString.includes(msg),
          )
        ) {
          console.log(
            'Rejecting framekm',
            framekm,
            'for reason',
            e.errorString,
          );
          await cleanup(framekm);
          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status,
              error: e.errorString,
            }),
          });
        }
      } else if (e instanceof FrameKmUploadError) {
        console.log('FrameKmUploadError', e);

        // We're assuming all 400 errors are due to expired tokens, but that's not necessarily true
        // We should add an error message check in the future to be safe.
        if (e.status === 400 || e.status === 403) {
          console.log(
            `Token possibly expired with error ${e.status}, resetting framekm entry to initial state`,
            framekm,
          );
          await fkmStorage.del(framekm);
          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status,
              error: e.message,
            }),
          });
        }
      } else if (e instanceof FrameKmCommitError) {
        console.log('FrameKmCommitError:', e.status, e.message);
        const currentCount =
          (unexpectedFrameKmErrorCounts.get(framekm) || 0) + 1;
        unexpectedFrameKmErrorCounts.set(framekm, currentCount);
        if (currentCount >= MAX_FRAMEKM_RETRIES) {
          console.log(
            `Framekm ${framekm} has reached ${MAX_FRAMEKM_RETRIES} commit errors, removing the framekm.`,
          );
          await cleanup(framekm);
          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status,
              error: e.message,
            }),
          });
        }
      } else {
        console.log('Unexpected Error', e);
        const currentCount = unexpectedFrameKmErrorCounts.get(framekm) || 0;
        unexpectedFrameKmErrorCounts.set(framekm, currentCount + 1);
        console.log(
          `Framekm ${framekm} has ${unexpectedFrameKmErrorCounts.get(
            framekm,
          )} unexpected error(s) so far.`,
        );
        if (unexpectedFrameKmErrorCounts.get(framekm)! >= MAX_FRAMEKM_RETRIES) {
          console.log(
            `Framekm ${framekm} has reached ${MAX_FRAMEKM_RETRIES} unexpected errors. Skipping further retries this session.`,
          );
          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status,
              error: e,
            }),
          });
        }
      }
    }
  }
}

async function uploadPartToS3(url: string, part: Buffer): Promise<string> {
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
    },
    body: part,
    agent: getAgent(),
  });

  if (!response.ok) {
    throw new FrameKmUploadError(
      `uploadPartToS3 status: ${response.status}, statusText: ${response.statusText}`,
      response.status,
    );
  }

  const ETag: string | undefined = response.headers
    .get('etag')
    ?.replace(/^"(.+(?="$))"$/, '$1');
  if (!ETag) {
    throw new FrameKmUploadError('ETag is null', response.status);
  }
  console.log('response etag', ETag);

  return ETag;
}

async function uploadFrameKmToS3(
  signedContentUrls: string[],
  id: string,
  filepath: string,
  name: string,
  partSize: number,
): Promise<Part[]> {
  const contents = await fs.readFile(filepath);

  const multiparts: Part[] = [];
  if (partSize * signedContentUrls.length < contents.length) {
    partSize = LEGACY_PART_SIZE; // support for framekms that were collected and initialised before 5.2.37 update
  }
  for (let i = 0; i < signedContentUrls.length; i++) {
    const part = contents.slice(i * partSize, (i + 1) * partSize);
    const ETag = await uploadPartToS3(signedContentUrls[i], part);
    multiparts.push({ ETag, PartNumber: i + 1, size: part.length });
  }
  return multiparts;
}

async function checkForNewFrameKms() {
  // Important to check metadata and not framekm folder. Metadata is written last and
  // signals that the framekm is complete.
  const metadata = globSync('*', { cwd: METADATA_ROOT_FOLDER });
  const framekms = metadata.map(m => m.replace('.json', ''));
  for (const framekm of framekms) {
    try {
      const dateStr = framekm.split('_')[1]; // km_20250915_...
      const dateNum = parseInt(dateStr);
      // TODO: If current date is known and trustful, Use current date - 10 days
      // For now, just purge everything before May 2025
      if (dateNum < 20250501) {
        console.log('Deleting old framekm', framekm);
        await cleanup(framekm);
        Instrumentation.add({
          event: 'DashcamRemovedOldFiles',
          message: JSON.stringify({
            framekm,
          }),
        });
        continue;
      }
    } finally {
      // do nothing
    }
    if ((await fkmStorage.getItem(framekm)) === undefined) {
      const nextState = { status: LteFkmStatus.INIT };
      console.log(JSON.stringify(nextState));
      await fkmStorage.setItem(framekm, JSON.stringify(nextState));
      console.log(`New framekm ${framekm}`);

      let size = 0;
      try {
        const stats = await fs.stat(path.join(FRAMEKM_ROOT_FOLDER, framekm));
        size = stats.size;
      } catch (e) {
        console.log('Error getting stats for', framekm, e);
      }
      Instrumentation.add({
        event: 'DashcamLTEUploadEvent',
        size,
        message: JSON.stringify({
          framekm,
          status: LteFkmStatus.INIT,
        }),
      });
    }
  }
}

async function commitFrameKm(id: string, multiParts: Part[]) {
  const parts = multiParts.map(p => {
    return { ETag: p.ETag, PartNumber: p.PartNumber };
  });
  const commitResponse = await callHmApi(`/framekm/commit/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      parts,
    }),
  });

  if (!commitResponse.ok) {
    throw new Error(
      `commitFrameKm status: ${commitResponse.status}, statusText: ${commitResponse.statusText}`,
    );
  }

  const respJson: any = await commitResponse.json();
  console.log('commit response', respJson);
  if (respJson.error && respJson.error !== '{}') {
    throw new FrameKmCommitError(
      `commit was rejected: ${respJson.error}`,
      commitResponse.status,
    );
  }
}

export async function getLTEDebugInfo() {
  return {
    uploadMode: await getUploadMode(),
    isLTEServiceEnabled: await isLTEServiceEnabled(),
    isLTEHealthy: await isLTEHealthy(),
    isWiFiHealthy: isWifiClientHealthy(),
    isInternetHealthy: await isInternetHealthy(),
    numFrameKmErrorsInARow,
    timeSinceLastPing:
      lastSuccessfulPing == NEVER_PINGED
        ? 1_000_000
        : process.uptime() - lastSuccessfulPing,
    cookieSet: !!(await getAuthCookie()),
    ipAddressForLTEInterface: getIPAddressForLTE() || 'unknown',
  };
}

export async function initializeLTEStorage() {
  fkmStorage = new SqlStorage('lte_upload');
  await fkmStorage.init();

  cookieStorage = new SqlStorage('config');
  await cookieStorage.init();
}

export const clearFrameKmServiceState = async () => {
  numFrameKmErrorsInARow = 0;
  lastFrameKmsCheck = 0;
  lastSuccessfulPing = NEVER_PINGED;
  unexpectedFrameKmErrorCounts.clear();
};

export let fkmStorage: SqlStorage;
let cookieStorage: SqlStorage;

let busy = false;
let allowLogsOverLTE = false;
let lastFrameKmsCheck = 0;
let lastSuccessfulPing = NEVER_PINGED; // No longer used, kept for debug purposes
let numFrameKmErrorsInARow = 0;
export const GetFrameKmsService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }

    lastFrameKmsCheck++;
    try {
      busy = true;

      const interfaceIPAddress = getIPAddressForLTE();
      if (!interfaceIPAddress) {
        console.log('FKM Uploads - No IP address for LTE interface');
      }

      if ((await getConfig(UPLOAD_MODE_KEY, true)) === FrameKmUploadMode.APP) {
        console.log('FKM Uploads - configured to do app uploads, skipping ');
        return;
      }

      if (await isInternetHealthy()) {
        lastSuccessfulPing = process.uptime(); // seconds
      } else {
        console.log('FKM Uploads - Internet is not healthy');
        return;
      }

      const cookie = await getAuthCookie();
      if (!cookie) {
        console.log('FKM Uploads - Cookie not set');
        return;
      }

      if (allowLogsOverLTE) {
        const userPluginName = getUserPluginName();
        await uploadLogsIfIntervalPassed(
          [
            '/data/recording/odc-api.log',
            '/data/recording/map-ai.log',
            `/data/${userPluginName}.log`,
            '/data/recording/redis-handler.log',
            '/data/recording/cpu-mem-logger.log',
          ],
          ODC_API_LOG_INTERVAL_MS,
        );
      }

      const requestRejectionMessages = await getFrameKmUploadRejections();
      if (requestRejectionMessages.length === 0) {
        console.log('FKM Uploads - Request rejection messages not found.');
        return;
      }

      if (lastFrameKmsCheck >= 0) {
        lastFrameKmsCheck = 0;
        await checkForNewFrameKms();
      }

      await processFrameKms(requestRejectionMessages);
    } finally {
      busy = false;
    }
  },
  interval: 5000, // every 5 seconds, ignores execution if already in progress
};

export const getFrameKmServiceOnUserConfigUpdated: UserConfigUpdateListener =
  async (userConfig: UserConfig) => {
    try {
      console.log('getFrameKmServiceOnDashcamConfigUpdated reached');
      allowLogsOverLTE =
        userConfig?.allowLogsOverLTE === true ||
        userConfig?.allowLogsOverLTE === 'true';
    } catch (e) {
      console.log('Error setting allowLogsOverLTE', e);
    }
  };
