import { exec } from 'child_process';
import { IService } from '../types';
import { getConfig } from 'sqlite/config';
import { globSync } from 'glob';
import storage  from 'node-persist';

import { FRAMEKM_ROOT_FOLDER, METADATA_ROOT_FOLDER, PUBLIC_FOLDER, FRAMEKM_VERSION } from 'config';
import fs from 'fs';
import path from 'path';
import fetch, { FetchError } from 'node-fetch';
import { promisify } from 'util';

const DEFAULT_PART_SIZE = 8 * 1000 * 1000; // 8MB
const BASE_URL = 'https://hivemapper.com/api';
const COOKIE_KEY = 'connect.sid';

interface Part {
    ETag: string;
    PartNumber: number;
}

enum LteFkmStatus {
    INIT = 'INIT',
    REQUEST_SUCCESS = 'REQUEST_SUCCESS',
    UPLOAD_SUCCESS = 'UPLOAD_SUCCESS',
    COMMIT_SUCCESS = 'COMMIT_SUCCESS',
    ERROR = 'ERROR',
}

export async function getLTEUploadStatus() {
    if (!(await getConfig('isLTEUploadEnabled'))) {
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
    console.log('commit response', responseJson);
    if (responseJson.err) {
        throw new Error(`postFrameKmRequest error: ${responseJson.error}`);
    }

    return responseJson;
}

let fetchErrorCount = 0;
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
        } catch (e) {
            console.log('Frame ', framekm, ' failed with error ', e);
            if (e instanceof FetchError) {
                fetchErrorCount++;
                if (fetchErrorCount >= 10) {
                    console.log('Too many fetch errors, restarting lte');
                    await promiseExec('systemctl restart lte');
                    fetchErrorCount = 0;
                }
            }
            // try again next time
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
    // console.log('commit response', commitResponse);
}

let fkmStorage: storage.LocalStorage;
let cookieStorage: storage.LocalStorage;

let init = false;
let busy = false;
let lastFrameKmsCheck = 0;
export const GetFrameKmsService: IService = {
  execute: async () => {
    if (busy) {
        return;
    }
      
    lastFrameKmsCheck++;
    try {
        busy = true;
        if (!init) {
            const ltePersistPath = path.join(PUBLIC_FOLDER, 'lte-persist')
            fs.mkdirSync(ltePersistPath, {recursive: true});
            fkmStorage = storage.create({logging: true, dir: ltePersistPath});
            await fkmStorage.init();
            
            const cookiePersistPath = path.join(PUBLIC_FOLDER, 'lte-cookie-persist')
            fs.mkdirSync(cookiePersistPath, {recursive: true});
            cookieStorage = storage.create({logging: true, dir: cookiePersistPath});
            await cookieStorage.init();

            init = true;
        }

        if (await cookieStorage.getItem(COOKIE_KEY) === undefined) {
            console.log('LTE - Cookie not set');
            return;
        }

        if (!(await getConfig('isLTEUploadEnabled'))) {
            console.log('LTE - Upload disabled');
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
