import { IService } from '../types';
import fs, { WriteStream } from 'fs';
import { compare } from 'compare-versions';
import crypto from 'crypto';
import fetch from 'node-fetch';
import { getAgent, isLTEHealthy, promiseExec } from 'util/lte';
import FirmwareManager, { InstallProgress, InstallStatus } from 'util/firmware';
import { API_VERSION, LTE_FIRMWARE_ROOT } from 'config';
import { Instrumentation } from 'util/instrumentation';
import { AbortController } from 'abort-controller';
import { callHmApi } from 'util/api';
import { getAnonymousID } from 'sqlite/deviceInfo';

interface LTEFirmwareUpdateStatus {
  currentFirmware: string;
  updateAvailable: boolean;
  updateFirmware: string;
  contentLength: number;
  bytesDownloaded: number;
  chunkBytesDownloaded: number;
  percentageDownloaded: number;
  updateDownloaded: boolean;
  failedDownloadAttempts: number;
  updateInstalled: boolean;
  progress?: InstallProgress;
  downloadError?: string;
  deltaUpdateAttempts: number;
}

const lteFirmwareUpdateStatus: LTEFirmwareUpdateStatus = {
  currentFirmware: 'unknown',
  updateAvailable: false,
  contentLength: 0,
  bytesDownloaded: 0,
  chunkBytesDownloaded: 0,
  percentageDownloaded: 0,
  failedDownloadAttempts: 0,
  updateFirmware: 'unknown',
  updateDownloaded: false,
  updateInstalled: false,
  deltaUpdateAttempts: 0,
};

export const getLTEFirmwareUpdateStatus = () => {
  return lteFirmwareUpdateStatus;
};

const checkForTargetedFirmwareUrl = async (): Promise<string | null> => {
  const result = await callHmApi('/companion/getAppConfig', {
    method: 'GET',
    headers: {
      deviceid: await getAnonymousID(),
    },
  });

  if (!result.ok) {
    console.log(
      'LTE Firmware Update - Failed to get targeted firmware version',
    );
    throw new Error(
      `Failed to get targeted firmware version: ${result.status}`,
    );
  }

  const data: any = await result.json();
  if (!data?.appConfig?.bee) {
    console.log('LTE Firmware Update - No targeted firmware version returned');
    return null;
  }
  console.log('Bee LTE targeted firmware version: ', data.appConfig.bee);
  return data.appConfig.bee;
};

const getMinFirmwareUrl = async () => {
  console.log('LTE Firmware Update -- Checking for min firmware version');

  const result = await callHmApi('/companion/getMinFirmwareBeeV2');
  if (!result.ok) {
    throw new Error('Failed to get min firmware version');
  }

  const data: any = await result.json();
  if (!data.minFirmwareBee) {
    throw new Error('No firmware version returned');
  }

  if (typeof data.minFirmwareBee !== 'string') {
    throw new Error('Firmware version is not a string');
  }

  console.log('Min firmware version: ', data.minFirmwareBee);
  return data.minFirmwareBee as string;
};

const checkForDeltaFirmwareImageUrl = async (fullUrl: string) => {
  const target_version = versionFromUrl(fullUrl).replace(/\./g, '-');
  const current_version = API_VERSION.replace(/\./g, '-');
  console.log(
    `target_version: ${target_version}, current_version: ${current_version}`,
  );
  const delta_url = `https://dashcam-firmware.s3.us-west-2.amazonaws.com/beedelta/${current_version}_to_${target_version}.raucb`;
  console.log(`Checking for delta update at ${delta_url}`);
  const result = await fetch(delta_url, { method: 'HEAD', agent: getAgent() });
  if (result.ok) {
    console.log(
      `Delta update found ${delta_url}, source: ${result.headers.get(
        'hm-delta-update-source-version',
      )}, target: ${result.headers.get('hm-delta-update-target-version')}`,
    );
    return delta_url;
  }

  console.log('No delta update found', result.status, result.statusText);
  return null;
};

const getFullFirmwareImageUrl = async () => {
  const targetedFirmwareUrl = await checkForTargetedFirmwareUrl();
  if (targetedFirmwareUrl !== null) {
    return targetedFirmwareUrl;
  }
  return await getMinFirmwareUrl();
};

// Get the full firmware image URL from either app targeting or the global minimum version
// Check if a delta update is available for that particular firmware version,
// otherwise return the full image URL
const checkForUpdates = async () => {
  const fullImageUrl = await getFullFirmwareImageUrl();
  const deltaImageUrl = await checkForDeltaFirmwareImageUrl(fullImageUrl);

  if (deltaImageUrl && lteFirmwareUpdateStatus.deltaUpdateAttempts < 3) {
    console.log(
      `Delta update available, attempt #${lteFirmwareUpdateStatus.deltaUpdateAttempts}`,
    );
    lteFirmwareUpdateStatus.deltaUpdateAttempts++;
    return deltaImageUrl;
  }
  return fullImageUrl;
};

const versionFromUrl = (url: string) => {
  const versionInUrl = /.*(\d{1,2}-\d{1,2}-\d{1,3}.raucb)/;
  const versionResult = versionInUrl.exec(url);
  if (versionResult == null) {
    throw new Error('Version not found in URL' + url);
  }
  return versionResult[1].replace('.raucb', '').replace(/-/g, '.');
};

const firmwareNameFromUrl = (url: string): string => {
  const urlParts = url.split('/');
  return urlParts[urlParts.length - 1];
};

const updateIsValid = async (url: string): Promise<boolean> => {
  const urlVersion = versionFromUrl(url);
  if (!compare(urlVersion, API_VERSION, '=')) {
    return true;
  }
  return false;
};

const firmwareDownloadedAndValid = async (
  url: string,
  contentLength: number,
  md5sum: string,
): Promise<boolean> => {
  const firmwarePath = `${LTE_FIRMWARE_ROOT}${firmwareNameFromUrl(url)}`;
  if (!fs.existsSync(firmwarePath)) {
    console.log('Firmware does not exist');
    return false;
  }

  if (fs.statSync(firmwarePath).size !== contentLength) {
    console.log('Firmware size does not match');
    return false;
  }

  if (md5sum) {
    const checksum = await calculateFileMD5(firmwarePath);
    if (checksum !== md5sum) {
      console.log(
        `Warning: Firmware MD5 does not match, expected ${md5sum}, got ${checksum}`,
      );
      return false;
    }
  } else {
    console.log('No md5sum found, skipping check');
  }

  return true;
};

const calculateFileMD5 = (filePath: string) => {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath);

    stream.on('data', chunk => {
      hash.update(chunk);
    });

    stream.on('end', () => {
      resolve(hash.digest('hex'));
    });

    stream.on('error', err => {
      reject(err);
    });
  });
};

const createDownloadHandler = async (
  controller: AbortController,
  writer: WriteStream,
  contentLength: number,
) => {
  return new Promise((resolve, reject) => {
    const resetTimeout = (
      timeoutId: NodeJS.Timeout | null,
      controller: AbortController,
    ): NodeJS.Timeout => {
      if (timeoutId !== null) clearTimeout(timeoutId);
      return setTimeout(() => {
        console.error('Idle timeout reached, aborting fetch.');
        controller.abort();
      }, 60 * 1000);
    };
    let timeoutId = resetTimeout(null, controller);
    let lastUpdate = Date.now();

    writer.on('finish', () => {
      writer.close();
      clearTimeout(timeoutId);
      lteFirmwareUpdateStatus.bytesDownloaded +=
        lteFirmwareUpdateStatus.chunkBytesDownloaded;
      resolve('done');
    });
    writer.on('error', err => {
      clearTimeout(timeoutId);
      reject(err);
    });
    writer.on('drain', () => {
      const totalBytesDownloaded =
        lteFirmwareUpdateStatus.bytesDownloaded + writer.bytesWritten;
      const percentage = Math.round(
        (totalBytesDownloaded / contentLength) * 100,
      );
      lteFirmwareUpdateStatus.percentageDownloaded = percentage;
      lteFirmwareUpdateStatus.chunkBytesDownloaded = writer.bytesWritten;
      timeoutId = resetTimeout(timeoutId, controller);

      if (Date.now() - lastUpdate > 500) {
        lastUpdate = Date.now();
        console.log(
          `Downloaded ${totalBytesDownloaded} of ${contentLength} (${percentage}%)`,
        );
      }

      const progress = FirmwareManager.getInstance().getProgress();
      if (progress.status === InstallStatus.Installing) {
        console.log('Firmware update in progress, aborting download');
        clearTimeout(timeoutId);
        controller.abort();
      }
    });
    controller.signal.addEventListener('abort', () => {
      writer.destroy(new Error('Download aborted.'));
      reject(new Error('Download aborted'));
    });
  });
};

const downloadChunk = async (
  url: string,
  chunkPath: string,
  headers: Record<string, string>,
  contentLength: number,
) => {
  const writer = fs.createWriteStream(chunkPath);
  const controller = new AbortController();

  const response = await fetch(url, {
    headers,
    signal: controller.signal,
    agent: getAgent(),
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  if (!response.body) {
    throw new Error('No body in response');
  }

  response.body.pipe(writer);
  await createDownloadHandler(controller, writer, contentLength);
};

const downloadChunks = async (
  url: string,
  firmwarePath: string,
  chunkData: any,
  contentLength: number,
) => {
  lteFirmwareUpdateStatus.bytesDownloaded = 0;

  let i = 0;
  while (i < chunkData.chunks.length) {
    const chunk = chunkData.chunks[i];
    const chunkPath = `${LTE_FIRMWARE_ROOT}chunk-${i}`;

    if (fs.existsSync(chunkPath)) {
      const md5sum = await calculateFileMD5(chunkPath);
      if (md5sum === chunk.md5) {
        console.log(`Chunk ${i} already downloaded and valid, skipping`);
        lteFirmwareUpdateStatus.bytesDownloaded += chunk.end - chunk.start;
        i++;
        continue;
      }
    }

    await downloadChunk(
      url,
      chunkPath,
      {
        Range: `bytes=${chunk.start}-${chunk.end - 1}`,
      },
      contentLength,
    );

    const downloadedChecksum = await calculateFileMD5(chunkPath);
    if (downloadedChecksum !== chunk.md5) {
      throw new Error(
        `Checksum mismatch for chunk ${i}, expected ${chunk.md5}, got ${downloadedChecksum}`,
      );
    }

    i++;
  }

  // If we reached this point, we successfully downloaded all chunks
  // Now we need to consolidate them into a single file

  const chunkPaths = chunkData.chunks.map(
    (_: any, i: number) => `${LTE_FIRMWARE_ROOT}chunk-${i}`,
  );
  await promiseExec(`cat ${chunkPaths.join(' ')} > ${firmwarePath}`);

  // Done, md5sum check will be done before installing
};

const downloadUpdate = async (
  url: string,
  contentLength: number,
  md5sum: string,
) => {
  if (!url.endsWith('.raucb')) {
    throw new Error('Invalid firmware file extension');
  }

  const firmwarePath = `${LTE_FIRMWARE_ROOT}${firmwareNameFromUrl(url)}`;
  const chunkJSONUrl = url.replace('.raucb', '.json');
  const chunkJSON = await fetch(chunkJSONUrl, { agent: getAgent() });

  let chunkData: any = {};
  if (chunkJSON.ok) {
    console.log('Chunk data found, downloading in chunks');
    chunkData = await chunkJSON.json();
  } else {
    console.log('No chunk data found, downloading in one shot');
    chunkData = { chunks: [{ start: 0, end: contentLength, md5: md5sum }] };
  }
  return downloadChunks(url, firmwarePath, chunkData, contentLength);
};

const getContentLengthAndMd5Hash = async (url: string) => {
  // do a head request to get the content length
  const response = await fetch(url, { method: 'HEAD', agent: getAgent() });
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  if (!response.headers.has('content-length')) {
    throw new Error('No content length in response');
  }
  const contentLength = parseInt(
    response.headers.get('content-length') || '0',
    10,
  );

  // Debug info for delta updates
  if (
    response.headers.has('x-amz-source-firmware') ||
    response.headers.has('x-amz-target-firmware')
  ) {
    console.log(
      `Source firmware: ${response.headers.get('x-amz-source-firmware')}, target firmware: ${response.headers.get('x-amz-target-firmware')}`,
    );
  }

  if (!response.headers.has('x-amz-meta-md5-hash')) {
    console.log('warning: no md5 header in response');
  }
  const md5sum = response.headers.get('x-amz-meta-md5-hash') || '';

  return { contentLength, md5sum };
};

let busy = false;
export const LTEFirmwareUpdateService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }
    try {
      busy = true;

      if (lteFirmwareUpdateStatus.failedDownloadAttempts > 4) {
        console.log('Too many failed firmware download attempts, aborting');
        return;
      }

      if (!(await isLTEHealthy())) {
        console.log('LTE is not up, skipping firmware update check');
        return;
      }

      console.log('Checking for LTE firmware updates');
      lteFirmwareUpdateStatus.currentFirmware = API_VERSION;
      if (!fs.existsSync(LTE_FIRMWARE_ROOT)) {
        fs.mkdirSync(LTE_FIRMWARE_ROOT);
      }

      const progress = FirmwareManager.getInstance().getProgress();
      if (progress.status === InstallStatus.Installing) {
        console.log('Firmware update in progress, skipping check');
        return;
      }

      const url = await checkForUpdates();
      lteFirmwareUpdateStatus.updateFirmware = url;
      if (await updateIsValid(url)) {
        lteFirmwareUpdateStatus.updateAvailable = true;
        const { contentLength, md5sum } = await getContentLengthAndMd5Hash(url);
        lteFirmwareUpdateStatus.contentLength = contentLength;
        if (!(await firmwareDownloadedAndValid(url, contentLength, md5sum))) {
          console.log('New firmware available, downloading');
          try {
            await downloadUpdate(url, contentLength, md5sum);
          } catch (e: unknown) {
            console.log('Error downloading firmware', e);
            lteFirmwareUpdateStatus.downloadError = String(e);
          }
          if (!(await firmwareDownloadedAndValid(url, contentLength, md5sum))) {
            console.log('Download failed');
            lteFirmwareUpdateStatus.failedDownloadAttempts++;
            Instrumentation.add({
              event: 'DashcamLTEFirmwareUpdateEvent',
              message: 'Download failed',
            });
            return;
          }
        }

        lteFirmwareUpdateStatus.failedDownloadAttempts = 0;
        lteFirmwareUpdateStatus.updateDownloaded = true;
        console.log('Firmware downloaded and valid, installing');
        FirmwareManager.getInstance().installFirmware(
          firmwareNameFromUrl(url),
          true,
        );

        let progress = FirmwareManager.getInstance().getProgress();
        while (progress.status === InstallStatus.Installing) {
          await new Promise(resolve => setTimeout(resolve, 5000));
          progress = FirmwareManager.getInstance().getProgress();
          lteFirmwareUpdateStatus.progress = progress;
          console.log('Firmware update progress:', progress);
        }

        if (progress.status === InstallStatus.Failed) {
          console.log('Firmware update failed');
          busy = false;
          return;
        }
        console.log('Firmware update complete, rebooting in 5 seconds');
        lteFirmwareUpdateStatus.updateInstalled = true;
        await new Promise(resolve => setTimeout(resolve, 5000));
        await promiseExec('reboot');
      } else {
        console.log(
          `No new firmware available, latest already installed ${API_VERSION}`,
        );
      }
    } catch (e: unknown) {
      console.log('Error with fw update', e);
    } finally {
      busy = false;
      console.log('LTE firmware update check complete');
    }
  },
  interval: 5 * 60 * 1000,
};
