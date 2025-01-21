import {
  FRAMEKM_ROOT_FOLDER,
  FRAMEKM_VERSION,
  METADATA_ROOT_FOLDER,
  WEBSERVER_LOG_PATH,
} from 'config';
import { promises as fs } from 'fs';
import { globSync } from 'glob';
import fetch, { FetchError } from 'node-fetch';
import path from 'path';
import { getAsync, getDb, runAsync } from 'sqlite';
import { Database } from 'sqlite3';
import { IService } from '../types';
import {
  LAST_KNOWN_LAT,
  LAST_KNOWN_LON,
  setStats,
  updateStats,
} from 'sqlite/stats';
import {
  BASE_URL,
  getIPAddressForLTE,
  isLTEHealthy,
  isLTEServiceEnabled,
  promiseExec,
  unlinkIfExists,
  uploadLogIfIntervalPassed,
} from 'util/lte';
import { Instrumentation } from 'util/instrumentation';
import { statSync } from 'fs';

const DEFAULT_PART_SIZE = 8 * 1000 * 1000; // 8MB
const NUM_ERRORS_TO_SWITCH_TO_WIFI = 500;
const COOKIE_KEY = 'connect.sid';
const ODC_API_LOG_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
const JSON_PARSE_ERROR = 'JSON_PARSE_ERROR';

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

interface Part {
  ETag: string;
  PartNumber: number;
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

let isLTEUploadEnabled = true; // set if we ever successfully ping hivemapper
export function getIsLTEUploadEnabled() {
  return isLTEUploadEnabled;
}

export async function getLTEUploadStatus() {
  if (!isLTEUploadEnabled) {
    return [];
  }

  const results: any[] = [];
  try {
    const keys = await fkmStorage.keys();
    for (const key of keys) {
      const { status } = JSON.parse(await fkmStorage.getItem(key));
      const fkmString = key.split('_');
      const numFrames = parseInt(fkmString[fkmString.length - 2] || '0') || 0;
      const result = {
        name: key,
        status,
        numFrames,
      };
      results.push(result);
    }
    return results;
  } catch (e) {
    console.log('getLTEUploadStatus error', e);
  }
  return results;
}

export async function passCookieToStorage(cookie: string) {
  await cookieStorage.setItem(COOKIE_KEY, cookie);
}

export async function getAuthCookie() {
  return await cookieStorage.getItem(COOKIE_KEY);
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
    console.log(
      'LTE - Framekm upload rejections empty or expired, attempting fetch',
    );
    const cookie = await cookieStorage.getItem(COOKIE_KEY);
    const response = await fetch(`${BASE_URL}/api/companion/globalconfig`, {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    });
    if (!response.ok) {
      throw new Error(
        `getFrameKmUploadRejections status: ${response.status}, statusText: ${response.statusText}`,
      );
    }
    const responseJson = await response.json();
    frameKmUploadRejections = responseJson.frameKmUploadRejections || [];
    frameKmUploadRejectionsLastFetch = Date.now();
    console.log('LTE - Framekm upload rejections', frameKmUploadRejections);
  }
  return frameKmUploadRejections;
}

async function postFrameKmRequest(framekm_name: string) {
  let metadata: any = {};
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
      JSON_PARSE_ERROR,
    );
  }
  const framekmVersion = metadata.bundle.version || FRAMEKM_VERSION;
  const url = `${BASE_URL}/api/framekm/request/${framekmVersion}`;

  const data = {
    metadata: {
      numFrames: metadata.bundle.numFrames,
      numBytes: metadata.bundle.size,
      deviceType: metadata.bundle.deviceType,
      loraDeviceId: metadata.bundle.loraDeviceId,
      quality: metadata.bundle.quality,
      keyframeDistance: metadata.bundle.keyframeDistance,
      resolution: metadata.bundle.resolution,
      privacyModelHash: metadata.bundle.privacyModelHash,
      deviceId: metadata.bundle.deviceId,
      uploadedWithBeeLTE: true,
    },
    frames: metadata.frames,
    appBuildNumber: '10.0.833', // BEE
    firmwareVersion: metadata.bundle.firmwareVersion || '',
    partSize: DEFAULT_PART_SIZE,
  };

  const cookie = await cookieStorage.getItem(COOKIE_KEY);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw new FrameKmRequestError(
      `postFrameKmRequest status: ${response.status}, statusText: ${response.statusText}`,
    );
  }

  const responseJson = await response.json();
  console.log('framekm request response received');
  if (responseJson.err) {
    throw new FrameKmRequestError(
      `postFrameKmRequest error: ${responseJson.err}`,
      responseJson.err,
    );
  }

  return responseJson;
}

async function processFrameKms(requestRejectionMessages: string[]) {
  const framekms = await fkmStorage.keys();
  if (framekms.length === 0) {
    console.log('No framekms to process');
    return;
  }

  for (const framekm of framekms) {
    try {
      const { status } = JSON.parse(await fkmStorage.getItem(framekm));
      console.log(`Processing ${framekm} with status ${status}`);
      if (status === LteFkmStatus.INIT) {
        console.log(`Requesting ${framekm}`);
        const res = await postFrameKmRequest(framekm);
        const nextState = {
          status: LteFkmStatus.REQUEST_SUCCESS,
          signedContentUrls: res.signedContentUrls,
          id: res.id,
        };
        await fkmStorage.setItem(framekm, JSON.stringify(nextState));
        Instrumentation.add({
          event: 'DashcamLTEUploadEvent',
          message: JSON.stringify({
            framekm,
            status: LteFkmStatus.REQUEST_SUCCESS,
            signedContentUrls: res.signedContentUrls.length,
            id: res.id,
          }),
        });
      } else if (status === LteFkmStatus.REQUEST_SUCCESS) {
        console.log(`Uploading ${framekm}`);
        const { signedContentUrls, id } = JSON.parse(
          await fkmStorage.getItem(framekm),
        );
        const multiparts = await uploadFrameKmToS3(
          signedContentUrls,
          id,
          path.join(FRAMEKM_ROOT_FOLDER, framekm),
          framekm,
          DEFAULT_PART_SIZE,
        );
        const nextState = {
          status: LteFkmStatus.UPLOAD_SUCCESS,
          id,
          multiparts,
        };
        await fkmStorage.setItem(framekm, JSON.stringify(nextState));
        Instrumentation.add({
          event: 'DashcamLTEUploadEvent',
          message: JSON.stringify({
            framekm,
            status: LteFkmStatus.UPLOAD_SUCCESS,
            id,
            multiparts: multiparts.length,
          }),
        });
      } else if (status === LteFkmStatus.UPLOAD_SUCCESS) {
        console.log(`Committing ${framekm}`);
        const { id, multiparts } = JSON.parse(
          await fkmStorage.getItem(framekm),
        );
        await commitFrameKm(id, multiparts);
        const fkm_path = path.join(FRAMEKM_ROOT_FOLDER, framekm);
        const stats = statSync(fkm_path);
        const fileSizeInMB = stats.size / (1024 * 1024);
        await updateStats(fileSizeInMB);
        const nextState = { status: LteFkmStatus.COMMIT_SUCCESS };
        await fkmStorage.setItem(framekm, JSON.stringify(nextState));
        Instrumentation.add({
          event: 'DashcamLTEUploadEvent',
          message: JSON.stringify({
            framekm,
            status: LteFkmStatus.COMMIT_SUCCESS,
          }),
        });
      } else if (status === LteFkmStatus.COMMIT_SUCCESS) {
        console.log(`Done ${framekm}`);
        await unlinkIfExists(path.join(FRAMEKM_ROOT_FOLDER, framekm));
        await unlinkIfExists(
          path.join(METADATA_ROOT_FOLDER, framekm) + '.json',
        );
        await fkmStorage.del(framekm);
      }
      numFrameKmErrorsInARow = 0;
    } catch (e) {
      console.log('Frame ', framekm, 'failed');
      // FetchErrors indicate something is wrong with the network, so we should stop processing
      // and try to recover LTE in the main loop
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
          await unlinkIfExists(path.join(FRAMEKM_ROOT_FOLDER, framekm));
          await unlinkIfExists(
            path.join(METADATA_ROOT_FOLDER, framekm) + '.json',
          );
          await fkmStorage.del(framekm);

          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status: LteFkmStatus.ERROR,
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
          await unlinkIfExists(path.join(FRAMEKM_ROOT_FOLDER, framekm));
          await unlinkIfExists(
            path.join(METADATA_ROOT_FOLDER, framekm) + '.json',
          );
          await fkmStorage.del(framekm);

          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status: LteFkmStatus.ERROR,
              error: e.errorString,
            }),
          });
        }
      } else if (e instanceof FrameKmUploadError) {
        console.log('FrameKmUploadError', e);
        // We're assuming all 400 errors are due to expired tokens, but that's not necessarily true
        // We should add an error message check in the future to be safe.
        if (e.status === 400) {
          console.log(
            'Token possibly expired, resetting framekm entry to initial state',
            framekm,
          );
          fkmStorage.del(framekm);

          Instrumentation.add({
            event: 'DashcamLTEUploadEvent',
            message: JSON.stringify({
              framekm,
              status: LteFkmStatus.ERROR,
              error: e.message,
            }),
          });
        }
      } else {
        console.log('Unexpected Error', e);
      }

      numFrameKmErrorsInARow++;

      if (numFrameKmErrorsInARow >= NUM_ERRORS_TO_SWITCH_TO_WIFI) {
        console.log('Too many framekm errors in a row, stopping processing');
        forceLTEUploadsDisabled = true;
        Instrumentation.add({
          event: 'DashcamLTEConnectivityEvent',
          message: JSON.stringify({
            status: 'ERROR',
            error: 'Too many framekm errors in a row, stopping processing',
          }),
        });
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
  console.log('upload part response', response);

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
  for (let i = 0; i < signedContentUrls.length; i++) {
    const part = contents.slice(i * partSize, (i + 1) * partSize);
    const ETag = await uploadPartToS3(signedContentUrls[i], part);
    multiparts.push({ ETag, PartNumber: i + 1 });
  }
  return multiparts;
}

async function checkForNewFrameKms() {
  // Important to check metadata and not framekm folder. Metadata is written last and
  // signals that the framekm is complete.
  const metadata = globSync('*', { cwd: METADATA_ROOT_FOLDER });
  const framekms = metadata.map(m => m.replace('.json', ''));
  for (const framekm of framekms) {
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
  const commitUrl = `${BASE_URL}/api/framekm/commit/${id}`;
  const cookie = await cookieStorage.getItem(COOKIE_KEY);
  const commitResponse = await fetch(commitUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({
      parts: multiParts,
    }),
  });

  if (!commitResponse.ok) {
    throw new Error(
      `commitFrameKm status: ${commitResponse.status}, statusText: ${commitResponse.statusText}`,
    );
  }

  const respJson = await commitResponse.json();
  console.log('commit response', respJson);
  if (respJson.error && respJson.error !== '{}') {
    throw new Error(`commitFrameKm error: ${respJson.error}`);
  }
}

export async function getLTEDebugInfo() {
  return {
    isLTEUploadEnabled,
    isLTEServiceEnabled: await isLTEServiceEnabled(),
    forceLTEUploadsDisabled,
    isLTEHealthy: await isLTEHealthy(),
    numFrameKmErrorsInARow,
    lteRestartAttempts,
    lastSuccessfulPing,
    cookieSet: (await cookieStorage.getItem(COOKIE_KEY)) !== undefined,
    ipAddressForLTEInterface: getIPAddressForLTE() || 'unknown',
  };
}

export let fkmStorage: SqlStorage;
let cookieStorage: SqlStorage;

let init = false;
let busy = false;
let lastFrameKmsCheck = 0;
let lastSuccessfulPing = new Date(Date.now() + 2 * 60 * 60); // allow some extra time on boot to ping
let numFrameKmErrorsInARow = 0;
let forceLTEUploadsDisabled = false;
let lteRestartAttempts = 0;
export const GetFrameKmsService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }

    lastFrameKmsCheck++;
    try {
      busy = true;
      if (!init) {
        fkmStorage = new SqlStorage('lte_upload');
        await fkmStorage.init();

        cookieStorage = new SqlStorage('config');
        await cookieStorage.init();

        init = true;
      }

      const interfaceIPAddress = getIPAddressForLTE();
      if (!interfaceIPAddress) {
        console.log('LTE - No IP address for LTE interface');
      }

      if (forceLTEUploadsDisabled) {
        console.log('LTE - too many framekm errors, falling back to Wi-Fi');
        isLTEUploadEnabled = false;
        return;
      }

      // Temporarily disabled due to issues observed in the field
      // if (!await isLTEServiceEnabled()) {
      //     console.log('LTE - Service not enabled');
      //     isLTEUploadEnabled = false;
      //     return;
      // }
      if (!(await isLTEHealthy())) {
        console.log('LTE - Could not ping hivemapper');
        if (lastSuccessfulPing.getTime() < Date.now() - 2 * 60 * 1000) {
          console.log('Too long since last successful ping, restarting lte');
          let timeout = 0;
          do {
            if (timeout <= 0) {
              console.log('Restarting lte');
              lteRestartAttempts++;
              if (lteRestartAttempts >= 2) {
                console.log(
                  'Too many lte restart attempts, disabling LTE uploads',
                );
                isLTEUploadEnabled = false;

                Instrumentation.add({
                  event: 'DashcamLTEConnectivityEvent',
                  message: JSON.stringify({
                    status: 'ERROR',
                    error: 'Too many lte restart attempts',
                  }),
                });
              }
              await promiseExec('systemctl stop lte');
              try {
                await promiseExec('python3 /usr/bin/lte-init.py --reset');
              } catch (e) {
                // do nothing
              }
              await promiseExec('sleep 30');
              await promiseExec('systemctl start lte');
              timeout = 180;
            }
            console.log('Waiting for lte to work...');
            await new Promise(resolve => setTimeout(resolve, 1000));
            timeout--;
          } while (!(await isLTEHealthy()));
        }
        return;
      }

      lteRestartAttempts = 0;
      lastSuccessfulPing = new Date();
      isLTEUploadEnabled = true;

      const cookie = await cookieStorage.getItem(COOKIE_KEY);
      if (cookie === undefined) {
        console.log('LTE - Cookie not set');
        return;
      }

      await uploadLogIfIntervalPassed(
        WEBSERVER_LOG_PATH,
        ODC_API_LOG_INTERVAL_MS,
        cookie,
      );

      const requestRejectionMessages = await getFrameKmUploadRejections();
      if (requestRejectionMessages.length === 0) {
        console.log('LTE - Request rejection messages not found.');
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
  interval: 1000, // every 1 seconds
};
