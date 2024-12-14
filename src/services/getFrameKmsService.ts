import { exec } from 'child_process';
import { IService } from '../types';
import { getConfig } from 'sqlite/config';
import { globSync } from 'glob';
import {promises as dns} from 'dns';

import { FRAMEKM_ROOT_FOLDER, METADATA_ROOT_FOLDER, FRAMEKM_VERSION } from 'config';
import fs from 'fs';
import path from 'path';
import fetch, { FetchError } from 'node-fetch';
import { promisify } from 'util';
import { getAsync, getDb, runAsync } from 'sqlite';
import { Database } from 'sqlite3';
import { promiseWithTimeout } from 'util/index';

const DEFAULT_PART_SIZE = 8 * 1000 * 1000; // 8MB
const BASE_URL = 'https://hivemapper.com/api';
const COOKIE_KEY = 'connect.sid';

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
        await runAsync(`INSERT OR REPLACE INTO ${this.tableName} (key, value) VALUES (?, ?)`, [key, value]);
    }

    async getItem(key: string) {
        if (!this.db) {
            throw new Error('db not initialized');
        }
        const result = (await getAsync(`SELECT value FROM ${this.tableName} WHERE key = ?`, [key])) as any[];
        if (result.length === 0) {
            return undefined;
        }
        console.log('getItem', key);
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
        
        const result = (await getAsync(`SELECT key FROM ${this.tableName}`)) as any[];
        return result.map((row: any) => row.key);
    }
}

enum LteFkmStatus {
    INIT = 'INIT',
    REQUEST_SUCCESS = 'REQUEST_SUCCESS',
    UPLOAD_SUCCESS = 'UPLOAD_SUCCESS',
    COMMIT_SUCCESS = 'COMMIT_SUCCESS',
    ERROR = 'ERROR',
}

let isLTEUploadEnabled = false; // set if we ever successfully ping hivemapper
export function getIsLTEUploadEnabled() {
    return isLTEUploadEnabled;
}

async function isLTEServiceEnabled() {
    try {
        await promiseExec('systemctl is-enabled lte');
        return true;
    } catch(e) {
        return false;
    }
}

export async function getLTEUploadStatus() {
    if (!isLTEUploadEnabled) {
        return [];
    }

    const results: any[] = [];
    try {
        const keys = await fkmStorage.keys();
        for (const key of keys) {
            const {status} = JSON.parse(await fkmStorage.getItem(key));
            const fkmString = key.split('_');
            const numFrames = parseInt(fkmString[fkmString.length - 2] || '0') || 0;
            const result = {
                name: key,
                status,
                numFrames,
            }
            results.push(result);
        }
        return results;
    } catch(e) {
        console.log('getLTEUploadStatus error', e);
    }
    return results;
}

export async function passCookieToStorage(cookie: string) {
    await cookieStorage.setItem(COOKIE_KEY, cookie);
}

async function isLTEHealthy() {
    try {
        await promiseWithTimeout(dns.resolve('hivemapper.com'), 10000);
    } catch(e) {
        console.log('LTE health check failed', e);
        return false;
    }

    return true;
}

const promiseExec = promisify(exec);


async function postFrameKmRequest(framekm_name: string) {
    const metadata = JSON.parse(fs.readFileSync(path.join(METADATA_ROOT_FOLDER, framekm_name) + '.json', 'utf-8'));
    const framekmVersion = metadata.bundle.version || FRAMEKM_VERSION;
    const url = `${BASE_URL}/framekm/request/${framekmVersion}`;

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
    }

    const cookie = await cookieStorage.getItem(COOKIE_KEY);
    const response = await fetch(url, {
        method: 'POST', 
        headers: {
            'Content-Type': 'application/json',
            'Cookie': cookie
        },
        body: JSON.stringify(data),
    });
    
    if (!response.ok) {
        throw new Error(`postFrameKmRequest status: ${response.status}, statusText: ${response.statusText}`);
    }

    const responseJson = await response.json();
    console.log('request response', responseJson);
    if (responseJson.err) {
        throw new Error(`postFrameKmRequest error: ${responseJson.error}`);
    }

    return responseJson;
}

async function processFrameKms() {
    const framekms = await fkmStorage.keys();
    if (framekms.length === 0) {
        console.log('No framekms to process');
        return;
    }

    for (const framekm of framekms) {
        try {
            const {status} = JSON.parse(await fkmStorage.getItem(framekm));
            console.log(`Processing ${framekm} with status ${status}`);
            if (status === LteFkmStatus.INIT) {
                console.log(`Requesting ${framekm}`);
                const res = await postFrameKmRequest(framekm);
                const nextState = {status: LteFkmStatus.REQUEST_SUCCESS, signedContentUrls: res.signedContentUrls, id: res.id};
                await fkmStorage.setItem(framekm, JSON.stringify(nextState));
            } else if (status === LteFkmStatus.REQUEST_SUCCESS) {
                console.log(`Uploading ${framekm}`);
                const {signedContentUrls, id} = JSON.parse(await fkmStorage.getItem(framekm));
                const multiparts = await uploadFrameKmToS3(signedContentUrls, id, path.join(FRAMEKM_ROOT_FOLDER, framekm), framekm, DEFAULT_PART_SIZE);
                const nextState = {status: LteFkmStatus.UPLOAD_SUCCESS, id, multiparts};
                await fkmStorage.setItem(framekm, JSON.stringify(nextState));
            } else if (status === LteFkmStatus.UPLOAD_SUCCESS) {
                console.log(`Committing ${framekm}`);
                const {id, multiparts} = JSON.parse(await fkmStorage.getItem(framekm));
                await commitFrameKm(id, multiparts);
                const nextState = {status: LteFkmStatus.COMMIT_SUCCESS};
                await fkmStorage.setItem(framekm, JSON.stringify(nextState));
            } else if (status === LteFkmStatus.COMMIT_SUCCESS) {
                console.log(`Done ${framekm}`);
                fs.unlinkSync(path.join(FRAMEKM_ROOT_FOLDER, framekm));
                fs.unlinkSync(path.join(METADATA_ROOT_FOLDER, framekm) + '.json');
                await fkmStorage.del(framekm);
            }
            numFrameKmErrorsInARow = 0;
        } catch (e) {
            console.log('Frame ', framekm, ' failed with error ', e);
            // FetchErrors indicate something is wrong with the network, so we should stop processing
            // and try to recover LTE in the main loop
            if (e instanceof FetchError) {
                throw e;
            }

            numFrameKmErrorsInARow++;

            if (numFrameKmErrorsInARow >= 100) {
                console.log('Too many framekm errors in a row, stopping processing');
                forceLTEUploadsDisabled = true;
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
        throw new Error(`uploadPartToS3 status: ${response.status}, statusText: ${response.statusText}`);
    }

    const ETag: string | undefined = response.headers.get('etag')?.replace(/^"(.+(?="$))"$/, '$1');
    if (!ETag) {
        throw new Error('ETag is null');
    }
    console.log('response etag', ETag);
    console.log('upload part response', response);

    return ETag;
}

async function uploadFrameKmToS3(signedContentUrls: string[], id: string, filepath: string, name: string, partSize: number): Promise<Part[]> {
    const contents = fs.readFileSync(filepath);

    const multiparts: Part[] = [];
    for (let i = 0; i < signedContentUrls.length; i++) {
        const part = contents.slice(i * partSize, (i + 1) * partSize);
        const ETag = await uploadPartToS3(signedContentUrls[i], part);
        multiparts.push({ETag, PartNumber: i + 1});
    }
    return multiparts;
}

async function checkForNewFrameKms() {
    const framekms = globSync('*', { cwd: FRAMEKM_ROOT_FOLDER });
    for (const framekm of framekms) {
        if (await fkmStorage.getItem(framekm) === undefined) {
            const nextState = {status: LteFkmStatus.INIT};
            console.log(JSON.stringify(nextState));
            await fkmStorage.setItem(framekm, JSON.stringify(nextState));
            console.log(`New framekm ${framekm}`);
        }
    }
}

async function commitFrameKm(id: string, multiParts: Part[]) {
    const commitUrl = `${BASE_URL}/framekm/commit/${id}`;
    const cookie = await cookieStorage.getItem(COOKIE_KEY);
    const commitResponse = await fetch(commitUrl, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'Cookie': cookie
        },
        body: JSON.stringify({
            parts: multiParts,
        }),
    });

    if (!commitResponse.ok) {
        throw new Error(`commitFrameKm status: ${commitResponse.status}, statusText: ${commitResponse.statusText}`);
    }

    const respJson = await commitResponse.json();
    console.log('commit response', respJson);
    if (respJson.error !== '{}') {
        throw new Error(`commitFrameKm error: ${respJson.error}`);
    }
}

let fkmStorage: SqlStorage;
let cookieStorage: SqlStorage;

let init = false;
let busy = false;
let lastFrameKmsCheck = 0;
let fetchErrorCount = 0;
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

        if (forceLTEUploadsDisabled) {
            console.log('LTE - too many framekm errors, falling back to Wi-Fi');
            isLTEUploadEnabled = false;
            return;
        }

        if (!await isLTEServiceEnabled()) {
            console.log('LTE - Service not enabled');
            return;
        }

        if (!(await isLTEHealthy())) {
            console.log('LTE - Could not ping hivemapper');
            fetchErrorCount++;
            if (fetchErrorCount >= 5) {
                console.log('Too many fetch errors, restarting lte');
                let timeout = 0;
                do {
                    if (timeout <= 0) {
                        console.log('Restarting lte');
                        lteRestartAttempts++;
                        if (lteRestartAttempts >= 5) {
                            console.log('Too many lte restart attempts, disabling LTE uploads');
                            isLTEUploadEnabled = false;
                            return;
                        }
                        await promiseExec('systemctl restart lte');
                        timeout = 60;
                    }
                    console.log('Waiting for lte to work...');
                    await new Promise((resolve) => setTimeout(resolve, 1000));
                    timeout--;
                } while(!(await isLTEHealthy()));
                fetchErrorCount = 0;
                lteRestartAttempts = 0;
            }
            return;
        }
            
        fetchErrorCount = 0;
        isLTEUploadEnabled = true;

        if (await cookieStorage.getItem(COOKIE_KEY) === undefined) {
            console.log('LTE - Cookie not set');
            return;
        }

        if (lastFrameKmsCheck >= 0) {
            lastFrameKmsCheck = 0;
            await checkForNewFrameKms();
        }

        await processFrameKms();
    } finally {
        busy = false;
    }
  },
  interval: 1000, // every 1 seconds
};
