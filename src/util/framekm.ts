import { map } from 'async';
import {
  CSV_CACHE_FOLDER,
  FRAMEKM_ROOT_FOLDER,
  FRAMEKM_SHORT_ROOT_FOLDER,
  FRAMES_ROOT_FOLDER,
  METADATA_ROOT_FOLDER,
} from 'config';
import {
  Stats,
  stat,
  createReadStream,
  createWriteStream,
  writeFileSync,
  promises,
  mkdir,
} from 'fs';
import { open } from 'fs/promises';
import { exec } from 'child_process';
import { promisify } from 'util';
import { join } from 'path';
import { parse } from 'json2csv';
import { pipeline } from 'stream';
import sizeOf from 'image-size';

import { getDateFromFramekmName, getStats, sleep } from 'util/index';
import { Instrumentation } from './instrumentation';
import {
  DetectionsByFrame,
  DetectionsData,
  FrameKMTelemetry,
  LandmarkAttributesByFrame,
  LandmarksByFrame,
  LandmarksData,
} from 'types/motionModel';
import { getDiskUsage } from 'services/logDiskUsage';
import { FrameKM } from 'types/sqlite';
import { getLatestGnssTime } from './lock';
import { ICameraFile, PackagingError } from 'types';
import { distance } from 'util/geomath';
import { CookieSource, getCookieSource } from 'util/gnssAuth';
import { anyPrivateZones, isPrivateLocation } from './privacy';

export const MAX_PER_FRAME_BYTES = 2 * 1000 * 1000;
export const MIN_PER_FRAME_BYTES = 25 * 1000;
const MAX_RESPONSE_SIZE = 10000;
const MAX_DISTANCE_BETWEEN_FRAMES = 40;

const asyncPipeline = promisify(pipeline);
const asyncStat = promisify(stat);
const asyncExec = promisify(exec);
const retryLimit = 2;
const retryDelay = 500; // milliseconds

type BytesMap = { [key: string]: number };
type ExifPerFrame = {
  [key: string]: {
    privacyDetections: DetectionsData[];
    landmarkDetections: LandmarksData[];
    landmarkAttributes: LandmarkAttributesByFrame;
  };
};

export const prepareExifPerFrame = (
  privacyDetections: DetectionsByFrame = {},
  landmarks: LandmarksByFrame = {},
  landmarkAttributesByFrame: LandmarkAttributesByFrame = {},
): ExifPerFrame => {
  const exif: ExifPerFrame = {};

  for (const frame in privacyDetections) {
    const frameExif = exif[frame] || {};
    frameExif['privacyDetections'] = privacyDetections[frame];
    exif[frame] = frameExif;
  }
  for (const frame in landmarks) {
    const frameExif = exif[frame] || {};
    frameExif['landmarkDetections'] = landmarks[frame];
    exif[frame] = frameExif;
  }
  for (const frame in landmarkAttributesByFrame) {
    const frameExif = exif[frame] || {};
    frameExif['landmarkAttributes'] = landmarkAttributesByFrame[frame];
    exif[frame] = frameExif;
  }

  return exif;
};

export const concatFrames = async (
  frames: string[],
  framekmName: string,
  frameKm: FrameKM,
  retryCount = 0,
  frameRootFolder = FRAMES_ROOT_FOLDER,
  exifPerFrame: ExifPerFrame = {},
  framesOfInterest: { [key: string]: boolean } = {},
  targetCustomFolder = FRAMEKM_SHORT_ROOT_FOLDER,
  ignoreFull = false,
): Promise<BytesMap> => {
  // 0. MAKE DIR FOR CHUNKS, IF NOT DONE YET
  try {
    await promises.mkdir(FRAMEKM_ROOT_FOLDER, { recursive: true });
    await promises.mkdir(targetCustomFolder, { recursive: true });
  } catch (e: unknown) {
    console.error(e);
  }
  try {
    await promises.mkdir(CSV_CACHE_FOLDER, { recursive: true });
  } catch (e: unknown) {
    console.error(e);
  }

  const framesPath = frames.map(
    (frame: string) => frameRootFolder + '/' + frame,
  );
  const bytesMap: BytesMap = {};
  let totalBytes = 0;

  if (retryCount >= retryLimit) {
    console.log('Giving up concatenation after 3 attempts.');
    throw new Error(PackagingError.MaxConcatenationRetries);
  }

  if (Object.keys(exifPerFrame).length > 0) {
    try {
      // To speed up the exif execution for multiple files at the same time,
      // we write the exif data to a csv file and then run exiftool on the csv file
      const csvPath = `${frameRootFolder}/exif_data.csv`;
      await writeCSV(exifPerFrame, frameRootFolder, framekmName);
      await asyncExec(`exiftool -csv="${csvPath}" ${frameRootFolder}/*.jpg`);
    } catch (e: unknown) {
      console.log('Error writing exif data to csv', e);
    }
  }

  // USING NON-BLOCKING IO,
  // 1. GET SIZE FOR EACH FRAME, AND FILTER OUT ALL INEXISTANT
  let fileStats: any[] = [];
  try {
    fileStats = await map(framesPath, getStats);
  } catch (e: unknown) {
    console.log(e);
    return bytesMap;
  }

  // 2. PACK IT ALTOGETHER INTO A SINGLE CHUNK USING NON-BLOCKING I/O FUNCTION
  try {
    let validFrames = fileStats.filter(
      (file: Stats) =>
        file &&
        file.size > MIN_PER_FRAME_BYTES &&
        file.size < MAX_PER_FRAME_BYTES,
    );
    if (validFrames.length < 2 && !ignoreFull) {
      throw new Error(PackagingError.NotEnoughFrames);
    }

    const outputFilePath = FRAMEKM_ROOT_FOLDER + '/' + framekmName;
    const outputShortFilePath = targetCustomFolder + '/' + framekmName;

    const framesWithValidatedDistance = [];
    let prevFrame = null;
    for (const file of validFrames) {
      const frame = frameKm.find(f => f.image_name === file.name);
      if (frame && prevFrame) {
        const distanceBetweenFrames = distance(prevFrame, frame);
        if (distanceBetweenFrames >= MAX_DISTANCE_BETWEEN_FRAMES) {
          // move the rest of frames to separate framekm
          // re-map relations with landmarks
          bytesMap.lastPackedClock = prevFrame.clock || 0;
          break;
        }
      }
      if (frame && anyPrivateZones()) {
        if (await isPrivateLocation(frame.latitude, frame.longitude)) {
          console.log('PRIVATE ZONE. Ignored');
          continue;
        }
      }
      framesWithValidatedDistance.push(file);
      prevFrame = frame;
    }
    validFrames = framesWithValidatedDistance;

    if (!ignoreFull) {
      writeFileSync(outputFilePath, '');
      const mainWriteStream = createWriteStream(outputFilePath, {
        flags: 'w',
      });

      for (const file of validFrames) {
        const filePath = frameRootFolder + '/' + file.name;
        // Pipe the file into the persistent stream without ending it
        await new Promise((resolve, reject) => {
          const readStream = createReadStream(filePath);
          readStream.pipe(mainWriteStream, { end: false });
          readStream.on('error', reject);
          readStream.on('end', resolve);
        });
        bytesMap[file.name] = file.size;
        totalBytes += file.size;
        await sleep(20); // avoid blocking the event loop
      }

      // Close the main write stream and wait until it finishes flushing
      await new Promise((resolve, reject) => {
        mainWriteStream.end();
        mainWriteStream.on('finish', resolve);
        mainWriteStream.on('error', reject);
      });
    }

    // fsync to flush OS buffers to disk
    const fd = await open(outputFilePath, 'r');
    await fd.sync();
    await fd.close();

    if (Object.keys(framesOfInterest).length > 0) {
      writeFileSync(outputShortFilePath, '');
      const shortWriteStream = createWriteStream(outputShortFilePath, {
        flags: 'w',
      });
      for (const file of validFrames) {
        const filePath = frameRootFolder + '/' + file.name;
        if (framesOfInterest[file.name]) {
          await new Promise((resolve, reject) => {
            const readStream = createReadStream(filePath);
            readStream.pipe(shortWriteStream, { end: false });
            readStream.on('error', reject);
            readStream.on('end', resolve);
          });
          if (ignoreFull) {
            bytesMap[file.name] = file.size;
            totalBytes += file.size;
          }
          await sleep(20);
        }
      }
      await new Promise((resolve, reject) => {
        shortWriteStream.end();
        shortWriteStream.on('finish', resolve);
        shortWriteStream.on('error', reject);
      });
    }

    await sleep(200);

    // VERY IMPORTANT STEP
    // Check file size to validate the full process
    const { size } = await asyncStat(
      ignoreFull ? outputShortFilePath : outputFilePath,
    );
    if (size !== totalBytes) {
      throw new Error(PackagingError.SizeMismatch);
    }

    return bytesMap;
  } catch (error) {
    Instrumentation.add({
      event: 'DashcamFailedPackingFrameKm',
      size: totalBytes,
      message: JSON.stringify({
        name: framekmName,
        reason: normalizeError(error),
      }),
    });
    return concatFrames(
      frames,
      framekmName,
      frameKm,
      retryCount + 1,
      frameRootFolder,
      exifPerFrame,
      framesOfInterest,
      targetCustomFolder,
      ignoreFull,
    );
  }
};

const writeCSV = async (
  exifData: ExifPerFrame,
  frameFolder: string,
  framekmName: string,
) => {
  const fields = ['SourceFile', 'Comment'];
  const data = Object.keys(exifData).map(frame => ({
    SourceFile: `${frameFolder}/${frame}`,
    Comment: JSON.stringify(exifData[frame]),
  }));
  const csv = parse(data, { fields });
  await promises.writeFile(`${frameFolder}/exif_data.csv`, csv);
  // cache for debugging
  await promises.writeFile(
    `${CSV_CACHE_FOLDER}/exif_data_${framekmName}.csv`,
    csv,
  );
};

export const getFrameKmTelemetry = async (
  framesFolder: string,
  meta: FrameKM,
): Promise<FrameKMTelemetry> => {
  const telemetry: FrameKMTelemetry = {
    systemtime: getLatestGnssTime(),
  };
  if (meta.length && meta[0].image_name) {
    try {
      const record = meta[0];
      const fullPath = join(framesFolder, record.image_name || '');
      const dimensions = sizeOf(fullPath);
      if (dimensions) {
        telemetry.width = dimensions.width;
        telemetry.height = dimensions.height;
      }
      if (record && record.latitude) {
        telemetry.lat = record.latitude;
        telemetry.lon = record.longitude;
      }
      if (record && record.acc_x) {
        telemetry.accel_x = record.acc_x;
        telemetry.accel_y = record.acc_y;
        telemetry.accel_z = record.acc_z;
      }
      if (record && record.gyro_x) {
        telemetry.gyro_x = record.gyro_x;
        telemetry.gyro_y = record.gyro_y;
        telemetry.gyro_z = record.gyro_z;
      }
      telemetry.disk_used = getDiskUsage();
    } catch (e: unknown) {
      console.log('Error getting image sizes', e);
    }
  }
  return telemetry;
};

export const getNumFramesFromChunkName = (name: string) => {
  if (name) {
    const parts = name.split('_');
    if (parts.length > 3) {
      return Number(parts[3]);
    } else {
      return 0;
    }
  } else {
    return 0;
  }
};

let infoEndpointWasUsed = false;
export function setInfoEndpointWasUsed(value: boolean) {
  infoEndpointWasUsed = value;
}

export const getMetadataFiles = async (): Promise<ICameraFile[]> => {
  try {
    // New app versions support beekeeper uploads. We will know if it's a new app if
    // the beekeeper/info endpoint was used
    const cookieSource = await getCookieSource();
    if (cookieSource !== CookieSource.APP_USER && !infoEndpointWasUsed) {
      return [];
    }

    const files = await promises.readdir(METADATA_ROOT_FOLDER);

    const metadataFiles: ICameraFile[] = files
      .filter((filename: string) => filename.indexOf('.json') !== -1)
      .sort()
      .slice(0, MAX_RESPONSE_SIZE)
      .map(filename => {
        return {
          path: filename,
          date: getDateFromFramekmName(filename).getTime(),
          size: getNumFramesFromChunkName(filename),
        };
      });
    return metadataFiles;
  } catch (error) {
    console.error('Error retrieving metadata files:', error);
    return [];
  }
};

export const getAllMetadataFiles = async (): Promise<ICameraFile[]> => {
  try {
    const files = await promises.readdir(METADATA_ROOT_FOLDER);

    const metadataFiles: ICameraFile[] = files
      .filter((filename: string) => filename.indexOf('.json') !== -1)
      .sort()
      .slice(0, MAX_RESPONSE_SIZE)
      .map(filename => {
        return {
          path: filename,
          date: getDateFromFramekmName(filename).getTime(),
          size: getNumFramesFromChunkName(filename),
        };
      });
    return metadataFiles;
  } catch (error) {
    console.error('Error retrieving metadata files:', error);
    return [];
  }
};

export async function makeFrameKmFolder() {
  try {
    await new Promise(resolve => {
      mkdir(FRAMEKM_ROOT_FOLDER, resolve);
    });
  } catch (e: unknown) {
    console.log(e);
  }
}

export function normalizeError(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Un-normalizeable error';
  }
}
