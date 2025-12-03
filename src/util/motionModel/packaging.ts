import {
  API_VERSION,
  CAMERA_TYPE,
  FRAMEKM_CUSTOM_ROOT_FOLDER,
  FRAMEKM_ROOT_FOLDER,
  FRAMEKM_SHORT_ROOT_FOLDER,
  FRAMEKM_VERSION,
  LANDMARKS_METADATA_ROOT_FOLDER,
  METADATA_ROOT_FOLDER,
  UNPROCESSED_FRAMEKM_ROOT_FOLDER,
} from 'config';
import {
  existsSync,
  mkdirSync,
  renameSync,
  readFileSync,
  writeFileSync,
  stat,
  rmSync,
} from 'fs';
import { promisify } from 'util';
import { join } from 'path';
import {
  clearAll,
  deleteFrameKm,
  deleteFrameKmByName,
  getFrameKmByName,
  getFrameKmName,
  getFrameKmsCount,
  getFramesCount,
  markAsPacked,
  postponeFrameKm,
} from 'sqlite/framekm';
import {
  DetectionsByFrame,
  FrameKMTelemetry,
  FramesMetadata,
  ILandmarkDetectionTrimmed,
  LandmarkAttributesByFrame,
  LandmarksByFrame,
  MergedLandmark,
  UPLOAD_MODE_KEY,
  FrameKmUploadMode,
} from 'types/motionModel';
import { FrameKM, FrameKmRecord, GnssAuthRecord } from 'types/sqlite';
import {
  promiseWithTimeout,
  getQuality,
  getCpuUsage,
  getSystemTemp,
  getCmaUsed,
} from 'util/index';
import {
  MAX_PER_FRAME_BYTES,
  MIN_PER_FRAME_BYTES,
  concatFrames,
  getFrameKmTelemetry,
  prepareExifPerFrame,
  normalizeError,
} from 'util/framekm';
import { Instrumentation } from 'util/instrumentation';
import { getDeviceInfo } from 'services/deviceInfo';
import { getConfig, getDX } from 'sqlite/config';
import { freemem } from 'os';
import { getUsbState } from 'services/usbStateCheck';
import { getAnonymousID } from 'sqlite/deviceInfo';
import { getPluginState, PluginState } from 'sqlite/plugins';
import { getUserPluginName } from 'services/pluginService';
import { exec, execSync, ExecException } from 'child_process';

import { fetchGnssAuthLogsByTime } from 'sqlite/gnss_auth';
import { getPublicKeyFromEeprom } from 'services/getPublicKeyFromEeprom';
import { getLatestGnssTime } from 'util/lock';
import { repairCameraBridge } from 'util/index';
import { CameraType, PackagingError } from 'types';
import {
  fetchLandmarksWithMapFeatureData,
  fetchMapFeaturesByFrameKmId,
} from 'sqlite/landmarks';
import { countUniqueMapFeatures } from 'util/landmarks';
import { getLastYaw } from 'sqlite/yaw';

const asyncStat = promisify(stat);

const AVG_MIN_FRAME_SIZE = 45 * 1024;

let prevPackedFrameKm: FrameKmRecord | null = null;
let prevDistanceTraveledM: number | undefined = undefined;

let prevCustomPackedFrameKm: FrameKmRecord | null = null;
let prevCustomDistanceTraveledM: number | undefined = undefined;

const INTEGRITY_CHECK_RESULT = {
  DOES_NOT_EXIST: '[Integrity check] Metadata file does not exist',
  EMPTY: '[Integrity check] Metadata file is empty',
  ERROR_PARSING: '[Integrity check] Error parsing metadata',
  FAULTY_CONTENT: '[Integrity check] Faulty metadata content',
  FAILED_RUNNING: '[Integrity check] Error running integrity check',
  OK: '',
};

const frameKmPackingErrorCounts = new Map<string, number>();

const isExecException = (error: unknown): error is ExecException => {
  return typeof error === 'object' && error !== null && 'code' in error;
};

const isServiceActive = (serviceName: string): boolean => {
  try {
    execSync(`systemctl is-active --quiet ${serviceName}`);

    // Service is active
    return true;
  } catch (error) {
    // Check the exit code to distinguish

    if (isExecException(error)) {
      if (error.code === 3) {
        // Service is inactive
        // Nothing console logs needed
      } else if (error.code === 4) {
        console.error(
          `Service ${serviceName} not found, but was configured to be enabled.`,
        );
      }
    } else {
      console.error(`Service ${serviceName} unexpected error:`, error);
    }

    return false;
  }
};

const checkIsUserPluginEnabled = async (): Promise<boolean> => {
  const userPluginName = getUserPluginName();
  const state = await getPluginState(userPluginName);
  const mode = await getConfig(UPLOAD_MODE_KEY, true);
  const isModeWifiOrLte =
    mode === FrameKmUploadMode.LTE || mode === FrameKmUploadMode.WIFI;

  if (isModeWifiOrLte && state === PluginState.ENABLED) {
    // Check if the service is active since the state is enabled.
    // NOTE: Conincidentally, the service name is the same as the plugin name.
    return isServiceActive(userPluginName);
  }

  return false;
};

export const packCustomFrameKm = async (
  frameKmName: string,
  frameIndexes: number[],
  id: number,
): Promise<boolean> => {
  const frameKm = await getFrameKmByName(frameKmName);
  if (!frameKm || !frameKm.length) {
    console.log('FrameKM not found');
    return false;
  }
  const deviceId = await getAnonymousID();
  const frameKmId = frameKm[0].fkm_id;
  try {
    const framesFolder = join(
      UNPROCESSED_FRAMEKM_ROOT_FOLDER,
      String(frameKmId),
    );
    if (frameKm.length < 3) {
      console.log('SHORT FRAMEKM THROWN AWAY', frameKm.length);
      if (frameKm.length) {
        await deleteFrameKmByName(frameKmName);
      }
      return false;
    }
    // unduplicating
    const frameIndexesSet: Set<number> = new Set(frameIndexes);

    const start = frameKm[0].time || getLatestGnssTime();

    const framesOfInterest: { [key: string]: boolean } = {};
    frameKm.forEach((frame, i) => {
      if (frameIndexesSet.has(i)) {
        framesOfInterest[frame.image_name] = true;
        frame.hasImage = true;
      }
    });
    const bytesMap = await promiseWithTimeout(
      concatFrames(
        frameKm.map((item: FrameKmRecord) => item.image_name || ''),
        frameKmName,
        frameKm,
        0,
        framesFolder,
        {},
        framesOfInterest,
        FRAMEKM_CUSTOM_ROOT_FOLDER,
        true,
      ),
      30000,
    );
    if (Object.keys(bytesMap).length === frameIndexesSet.size) {
      // Calculate total bytes and average frame size
      const totalBytes = (Object.values(bytesMap) as number[]).reduce(
        (acc: number, curr: number) => acc + curr,
        0,
      );
      const numFrames = frameIndexesSet.size;

      // Get telemetry data
      let framekmTelemetry: FrameKMTelemetry = {
        systemtime: getLatestGnssTime(),
      };
      try {
        framekmTelemetry = await promiseWithTimeout(
          getFrameKmTelemetry(framesFolder, frameKm),
          5000,
        );
      } catch (error: unknown) {
        console.log('Error getting telemetry', error);
      }

      // Get system metrics
      const temperature = await getSystemTemp();

      // Calculate distance tracking (matching packFrameKm logic)
      const curDistanceTraveledM = frameKm[0].distance_traveled_m || 0;
      const endDistanceTraveledM =
        frameKm[frameKm.length - 1].distance_traveled_m || 0;

      let distanceTraveledMGap: number | undefined = undefined;

      const curSessionId = frameKm[0].metrics
        ? JSON.parse(frameKm[0].metrics).redis_session_id
        : null;

      const prevSessionId = prevPackedFrameKm?.metrics
        ? JSON.parse(prevPackedFrameKm.metrics).redis_session_id
        : null;

      if (
        curDistanceTraveledM !== 0 &&
        prevCustomDistanceTraveledM != null &&
        curSessionId &&
        prevSessionId &&
        curSessionId === prevSessionId
      ) {
        distanceTraveledMGap =
          curDistanceTraveledM - prevCustomDistanceTraveledM;
      }

      Instrumentation.add({
        event: 'DashcamCustomPackagingSuccess',
        size: totalBytes,
        message: JSON.stringify({
          name: frameKmName,
          frameKmId: id,
          length: frameKm.length,
          numFrames,
          dx: frameKm[0].dx,
          deviceId,
          temperature,
          avgFrameSize: totalBytes / numFrames,
          duration: getLatestGnssTime() - start,
          usbInserted: getUsbState(),
          metrics: getAverageMetrics(frameKm),
          ...framekmTelemetry,
          prevPackedFrameKmLat: prevCustomPackedFrameKm?.latitude ?? null,
          prevPackedFrameKmLon: prevCustomPackedFrameKm?.longitude ?? null,
          distanceTraveledM: endDistanceTraveledM - curDistanceTraveledM,
          distanceTraveledMGap: distanceTraveledMGap ?? null,
          version: frameKm[0].version,
        }),
      });

      // Update the previous packed frame for next iteration
      prevCustomPackedFrameKm = frameKm[frameKm.length - 1];
      prevCustomDistanceTraveledM = endDistanceTraveledM;
      return true;
    } else {
      Instrumentation.add({
        event: 'DashcamCustomPackagingMismatch',
        message: JSON.stringify({
          name: frameKmName,
          frameKmId: id,
          frameIndexes: frameIndexes,
          frameCount: frameIndexes.length,
          length: frameKm.length,
          packed: Object.keys(bytesMap).length,
          deviceId,
        }),
      });
      return false;
    }
  } catch (error: unknown) {
    console.log('Error packing custom framekm', error);
    Instrumentation.add({
      event: 'DashcamCustomPackagingError',
      message: JSON.stringify({
        name: frameKmName,
        reason: normalizeError(error) || PackagingError.Unknown,
        failCount: frameKmPackingErrorCounts.get(String(frameKmId)),
        frameIndexes: frameIndexes,
        frameCount: frameIndexes.length,
        deviceId,
      }),
    });
    return false;
  }
};

export const packFrameKm = async (frameKm: FrameKM) => {
  console.log('Ready to pack ' + frameKm.length + ' frames');
  if (!frameKm.length) {
    return;
  }

  let finalBundleName: string | undefined;
  let frameKmName: string | undefined;
  const deviceId = await getAnonymousID();
  const frameKmId = frameKm[0].fkm_id;

  try {
    frameKmName = await getFrameKmName(frameKmId);
    finalBundleName = frameKmName + '_' + frameKm.length + '_0';
    const framesFolder = join(
      UNPROCESSED_FRAMEKM_ROOT_FOLDER,
      String(frameKmId),
    );

    // We don't pack such short framekms
    if (frameKm.length < 3) {
      console.log('SHORT FRAMEKM THROWN AWAY', frameKm.length);
      if (frameKm.length) {
        await deleteFrameKm(frameKm[0].fkm_id);
      }
      return;
    }

    const { isBrokenImageFixForHdcsEnabled, isDebugLogEnabled } =
      await getConfig(['isBrokenImageFixForHdcsEnabled', 'isDebugLogEnabled']);
    const frameWithError = frameKm.find(f => f.error);
    const framesWithMissedML = frameKm.find(f => !f.ml_model_hash);
    const errorFrame = frameWithError || framesWithMissedML;
    if (errorFrame?.fkm_id) {
      console.log(
        'Error found, postponing Framekm: ',
        frameKmName,
        errorFrame.error,
      );
      // await postponeFrameKm(errorFrame.fkm_id);
      Instrumentation.add({
        event: 'DashcamMLPostponed',
        size: frameKm.length,
        message: JSON.stringify({
          error: errorFrame.error,
          name: frameKmName,
        }),
      });
      // return;
    }
    const frameNameSet: Set<string> = new Set();
    for (const frame of frameKm) {
      frameNameSet.add(frame.image_name);
    }
    const privacyDetectionsByFrame = await getDetectionsByFrame(
      finalBundleName,
      frameKm,
    );
    const landmarks: MergedLandmark[] = await fetchLandmarksWithMapFeatureData(
      frameKm[0].fkm_id || 0,
    );
    console.log('Related landmarks:', landmarks?.length);

    const { landmarksByFrame, landmarkAttributesByFrame } =
      await getLandmarksMetadataByFrame(landmarks, frameNameSet);
    const exifByFrame = prepareExifPerFrame(
      privacyDetectionsByFrame,
      landmarksByFrame,
      landmarkAttributesByFrame,
    );

    const framesOfInterest: { [key: string]: boolean } = {};
    for (let i = 0; i < frameKm.length; i++) {
      const frame = frameKm[i];
      const exif = exifByFrame[frame.image_name];
      if (exif?.['landmarkDetections']) {
        // mark previous and next frames to be frames of interest too
        if (i > 0) {
          framesOfInterest[frameKm[i - 1].image_name] = true;
          frameKm[i - 1].hasImage = true;
        }
        framesOfInterest[frame.image_name] = true;
        frame.hasImage = true;
        if (i < frameKm.length - 1) {
          framesOfInterest[frameKm[i + 1].image_name] = true;
          frameKm[i + 1].hasImage = true;
        }
      }
    }
    if (!Object.keys(framesOfInterest).length && frameKm.length) {
      framesOfInterest[frameKm[0].image_name] = true;
      frameKm[0].hasImage = true;
    }

    const start = getLatestGnssTime();
    const bytesMap = await promiseWithTimeout(
      concatFrames(
        frameKm.map((item: FrameKmRecord) => item.image_name || ''),
        finalBundleName,
        frameKm,
        0,
        framesFolder,
        exifByFrame,
        framesOfInterest,
      ),
      60000 * 2,
      PackagingError.ConcatFramesTimeout,
    );
    let lastPackedClock = 0;
    if (bytesMap?.lastPackedClock) {
      lastPackedClock = bytesMap.lastPackedClock;
      delete bytesMap.lastPackedClock;
      Instrumentation.add({
        event: 'DashcamSplitFrameKm',
        message: JSON.stringify({
          name: finalBundleName || frameKmName,
          numFrames: frameKm.length,
          numPacked: Object.keys(bytesMap).length,
          deviceId,
        }),
      });
    }

    let totalBytes = 0;
    if (bytesMap && Object.keys(bytesMap).length) {
      const numFrames = Object.keys(bytesMap).length;
      console.log('Packed', numFrames, 'frames');
      if (numFrames < frameKm.length) {
        const prevFrameKmName = finalBundleName;
        finalBundleName = frameKmName + '_' + numFrames + '_0';
        renameSync(
          FRAMEKM_ROOT_FOLDER + '/' + prevFrameKmName,
          FRAMEKM_ROOT_FOLDER + '/' + finalBundleName,
        );
        if (existsSync(FRAMEKM_SHORT_ROOT_FOLDER + '/' + prevFrameKmName)) {
          renameSync(
            FRAMEKM_SHORT_ROOT_FOLDER + '/' + prevFrameKmName,
            FRAMEKM_SHORT_ROOT_FOLDER + '/' + finalBundleName,
          );
        }
      }
      totalBytes = (Object.values(bytesMap) as number[]).reduce(
        (acc: number, curr: number | undefined) => acc + (Number(curr) || 0),
        0,
      );
      if (
        totalBytes < AVG_MIN_FRAME_SIZE * numFrames &&
        isBrokenImageFixForHdcsEnabled
      ) {
        Instrumentation.add({
          event: 'DashcamFailedPackingFrameKm',
          message: JSON.stringify({
            name: finalBundleName || frameKmName,
            reason: PackagingError.FramesTooSmall,
            numFrames,
            totalBytes,
            deviceId,
            cmaUsed: await getCmaUsed(),
          }),
        });
        if (numFrames > 10 && CAMERA_TYPE === CameraType.HdcS) {
          const frameKmCount = await getFrameKmsCount();
          await clearAll();
          exec('systemctl stop camera-bridge');
          repairCameraBridge({
            reason: 'broken images',
            numFrames,
            totalBytes,
            frameKmCount,
          });
        }
      } else {
        await promiseWithTimeout(
          packMetadata(finalBundleName, frameKm, bytesMap, landmarks),
          10000,
          PackagingError.PackMetadataTimeout,
        );
        let result = await runIntegrityCheck(finalBundleName);
        if (result !== INTEGRITY_CHECK_RESULT.OK) {
          console.log(
            `Integrity check failed for ${finalBundleName}: ${result}. Retrying...`,
          );
          Instrumentation.add({
            event: 'DashcamMetadataFailed',
            message: JSON.stringify({
              name: finalBundleName,
              reason: result,
              deviceId,
            }),
          });
          result = await promiseWithTimeout(
            packMetadata(finalBundleName, frameKm, bytesMap, landmarks),
            15000,
          );
          if (result !== INTEGRITY_CHECK_RESULT.OK) {
            throw new Error(PackagingError.MetadataIntegrityFailed);
          }
        }
        try {
          const featureMap: Record<string, ILandmarkDetectionTrimmed> = {};

          // making sure we don't mess up the ordering
          const imageNames = frameKm
            .map(f => f.image_name)
            .filter(name => bytesMap[name] !== undefined);

          imageNames.forEach((imageName, frameIndex) => {
            const features = landmarksByFrame[imageName] || [];
            const attrsForFrame = landmarkAttributesByFrame[imageName] || {};

            for (const feat of features) {
              // prettier-ignore
              const [
                mapFeatureId,
                mf_lat,
                mf_lon,
                /* mf_alt */,
                mf_azimuth,
                /* mf_width */,
                /* mf_height */,
                classId,
                /* x1 */, /* y1 */, /* x2 */, /* y2 */,
                confidence,
                model_hash,
              ] = feat as any[];

              const id = mapFeatureId.toString();
              if (!featureMap[id]) {
                featureMap[id] = {
                  _id: id,
                  observedFrameIndexes: [],
                  lon: mf_lon,
                  lat: mf_lat,
                  azimuth: mf_azimuth,
                  classId,
                  modelHash: model_hash || undefined,
                  labelConfidence: confidence,
                  attributes: [],
                };
              }
              if (!featureMap[id].observedFrameIndexes.includes(frameIndex)) {
                featureMap[id].observedFrameIndexes.push(frameIndex);
                featureMap[id].attributes.push(
                  attrsForFrame?.[mapFeatureId] || {},
                );
              }
            }
          });

          const landmarksWithAttributes = Object.values(featureMap);

          if (!existsSync(LANDMARKS_METADATA_ROOT_FOLDER)) {
            mkdirSync(LANDMARKS_METADATA_ROOT_FOLDER);
          }
          writeFileSync(
            LANDMARKS_METADATA_ROOT_FOLDER + '/' + finalBundleName + '.json',
            JSON.stringify(landmarksWithAttributes),
            { encoding: 'utf-8' },
          );
          console.log('Landmarks JSON successfully written');
        } catch (error: unknown) {
          console.log('Error writing landmarks json', error);
        }
        let framekmTelemetry: FrameKMTelemetry = {
          systemtime: getLatestGnssTime(),
        };
        try {
          framekmTelemetry = await promiseWithTimeout(
            getFrameKmTelemetry(framesFolder, frameKm),
            5000,
          );
        } catch (error: unknown) {
          console.log('Error getting telemetry', error);
        }
        const temperature = await getSystemTemp();
        const curDistanceTraveledM = frameKm[0].distance_traveled_m || 0;
        const endDistanceTraveledM =
          frameKm[frameKm.length - 1].distance_traveled_m || 0;

        let distanceTraveledMGap: number | undefined = undefined;

        const curSessionId = frameKm[0].metrics
          ? JSON.parse(frameKm[0].metrics).redis_session_id
          : null;

        const prevSessionId = prevPackedFrameKm?.metrics
          ? JSON.parse(prevPackedFrameKm.metrics).redis_session_id
          : null;

        if (
          curDistanceTraveledM !== 0 &&
          prevDistanceTraveledM != null &&
          curSessionId &&
          prevSessionId &&
          curSessionId === prevSessionId
        ) {
          distanceTraveledMGap = curDistanceTraveledM - prevDistanceTraveledM;
        }

        const cmaUsed = await getCmaUsed();

        Instrumentation.add({
          event: 'DashcamPackedFrameKm',
          size: totalBytes,
          message: JSON.stringify({
            name: finalBundleName,
            numFrames,
            dx: frameKm[0].dx,
            deviceId,
            temperature,
            avgFrameSize: totalBytes / numFrames,
            duration: getLatestGnssTime() - start,
            usbInserted: getUsbState(),
            cmaUsed,
            metrics: getAverageMetrics(frameKm),
            ...framekmTelemetry,
            prevPackedFrameKmLat: prevPackedFrameKm?.latitude ?? null,
            prevPackedFrameKmLon: prevPackedFrameKm?.longitude ?? null,
            distanceTraveledM: endDistanceTraveledM - curDistanceTraveledM,
            distanceTraveledMGap: distanceTraveledMGap ?? null,
            version: frameKm[0].version,
          }),
        });
        prevPackedFrameKm = frameKm[frameKm.length - 1];
        prevDistanceTraveledM = endDistanceTraveledM;
      }
    }
    await markAsPacked(frameKm[0].fkm_id, lastPackedClock, finalBundleName);
    // On successful pack, reset error count
    frameKmPackingErrorCounts.delete(String(frameKm[0].fkm_id));
  } catch (error: unknown) {
    // In the catch block, record the failure for this FrameKM.
    const currentCount = frameKmPackingErrorCounts.get(String(frameKmId)) || 0;
    frameKmPackingErrorCounts.set(String(frameKmId), currentCount + 1);

    Instrumentation.add({
      event: 'DashcamFailedPackingFrameKm',
      message: JSON.stringify({
        name: finalBundleName || frameKmName,
        reason: normalizeError(error) || PackagingError.Unknown,
        deviceId,
        failCount: frameKmPackingErrorCounts.get(String(frameKmId)),
        cmaUsed: await getCmaUsed(),
      }),
    });

    // If failed 3 times, delete the FrameKM.
    if (frameKmPackingErrorCounts.get(String(frameKmId))! >= 3) {
      console.log(
        `FrameKM ${frameKmId} failed packing ${frameKmPackingErrorCounts.get(String(frameKmId))} times. Deleting framekm.`,
      );
      await deleteFrameKm(frameKmId);
    }

    try {
      // Clean up any partially created files
      if (
        finalBundleName &&
        existsSync(METADATA_ROOT_FOLDER + '/' + finalBundleName + '.json')
      ) {
        rmSync(METADATA_ROOT_FOLDER + '/' + finalBundleName + '.json');
      }
      if (
        finalBundleName &&
        existsSync(FRAMEKM_ROOT_FOLDER + '/' + finalBundleName)
      ) {
        rmSync(FRAMEKM_ROOT_FOLDER + '/' + finalBundleName);
      }
      if (
        finalBundleName &&
        existsSync(FRAMEKM_SHORT_ROOT_FOLDER + '/' + finalBundleName)
      ) {
        rmSync(FRAMEKM_SHORT_ROOT_FOLDER + '/' + finalBundleName);
      }
    } catch (e: unknown) {
      // ignore any errors during cleanup
    }
    console.log(error);
  }
};

export const runIntegrityCheck = async (
  frameKmName: string,
): Promise<string> => {
  try {
    // check that metadata file exists
    const metadataPath = METADATA_ROOT_FOLDER + '/' + frameKmName + '.json';
    if (!existsSync(metadataPath)) {
      return INTEGRITY_CHECK_RESULT.DOES_NOT_EXIST;
    }
    // check that it's not empty
    const { size } = await asyncStat(metadataPath);
    if (!size) {
      return INTEGRITY_CHECK_RESULT.EMPTY;
    }
    // check that it's a valid JSON
    let metadata: any = {};
    try {
      metadata = JSON.parse(readFileSync(metadataPath, { encoding: 'utf-8' }));
      const isValidMetadata =
        metadata && metadata.bundle && metadata.bundle.name === frameKmName;
      if (!isValidMetadata) {
        return INTEGRITY_CHECK_RESULT.FAULTY_CONTENT;
      }
      // No problems found
      return INTEGRITY_CHECK_RESULT.OK;
    } catch (e: unknown) {
      return INTEGRITY_CHECK_RESULT.ERROR_PARSING;
    }
  } catch (e: unknown) {
    console.log(e);
    return INTEGRITY_CHECK_RESULT.FAILED_RUNNING;
  }
};

export const getLandmarksMetadataByFrame = async (
  landmarks: MergedLandmark[],
  frameNameSet: Set<string>,
): Promise<{
  landmarksByFrame: LandmarksByFrame;
  landmarkAttributesByFrame: LandmarkAttributesByFrame;
}> => {
  const landmarksByFrame: LandmarksByFrame = {};
  const landmarkAttributesByFrame: LandmarkAttributesByFrame = {};

  for (const landmark of landmarks) {
    if (landmark.map_feature_id && frameNameSet.has(landmark.image_name)) {
      if (!landmarksByFrame[landmark.image_name]) {
        landmarksByFrame[landmark.image_name] = [];
      }
      landmarksByFrame[landmark.image_name].push([
        landmark.map_feature_id,
        landmark.mf_lat,
        landmark.mf_lon,
        landmark.mf_alt,
        +landmark.mf_azimuth.toFixed(4),
        +landmark.mf_width.toFixed(4),
        +landmark.mf_height.toFixed(4),
        landmark.class_id,
        landmark.x1,
        landmark.y1,
        landmark.x2,
        landmark.y2,
        +landmark.confidence.toFixed(4),
        landmark.model_hash || '',
      ]);
      if (!landmarkAttributesByFrame[landmark.image_name]) {
        landmarkAttributesByFrame[landmark.image_name] = {};
      }
      if (
        !landmarkAttributesByFrame[landmark.image_name][landmark.map_feature_id]
      ) {
        landmarkAttributesByFrame[landmark.image_name][
          landmark.map_feature_id
        ] = landmark.attributes || {};
      }
      landmarkAttributesByFrame[landmark.image_name][
        landmark.map_feature_id
      ].pos_confidence = landmark.pos_confidence
        ? +landmark.pos_confidence.toFixed(4)
        : 0;
      landmarkAttributesByFrame[landmark.image_name][
        landmark.map_feature_id
      ].depth_confidence = landmark.depth_confidence
        ? +landmark.depth_confidence.toFixed(4)
        : 0;
      landmarkAttributesByFrame[landmark.image_name][
        landmark.map_feature_id
      ].depth_azimuth = landmark.depth_azimuth
        ? +landmark.depth_azimuth.toFixed(4)
        : +landmark.mf_azimuth.toFixed(4);

      // TODO: For legacy stack support, remove once fully migrated to 5.5.15+
      if (landmark.speed_label !== -1 && !landmark.attributes) {
        if (
          !landmarkAttributesByFrame[landmark.image_name][
            landmark.map_feature_id
          ]
        ) {
          landmarkAttributesByFrame[landmark.image_name][
            landmark.map_feature_id
          ] = {};
        }
        landmarkAttributesByFrame[landmark.image_name][
          landmark.map_feature_id
        ].speed_label = Number(landmark.speed_label);
        landmarkAttributesByFrame[landmark.image_name][
          landmark.map_feature_id
        ].speed_label_conf = landmark.speed_label_conf
          ? +landmark.speed_label_conf.toFixed(4)
          : 0;
      }

      // add confidence values
      const mf_attributes_to_add = [
        'position_merge_mode',
        'yaw_confidence',
        'depth_std_m',
        'ray_method_std_m',
        'tracking_confidence',
        'track_merging_error_m',
      ];
      const mf_attributes_to_override = ['depth_azimuth'];

      if (landmark.mf_attributes) {
        for (const attr of mf_attributes_to_add) {
          if (
            landmark.mf_attributes[attr] !== undefined &&
            landmarkAttributesByFrame[landmark.image_name][
              landmark.map_feature_id
            ][attr] === undefined
          ) {
            landmarkAttributesByFrame[landmark.image_name][
              landmark.map_feature_id
            ][attr] = Number(landmark.mf_attributes[attr]);
          }
        }
        for (const attr of mf_attributes_to_override) {
          if (landmark.mf_attributes[attr] !== undefined) {
            landmarkAttributesByFrame[landmark.image_name][
              landmark.map_feature_id
            ][attr] = Number(landmark.mf_attributes[attr]);
          }
        }
      }
    }
  }
  return { landmarksByFrame, landmarkAttributesByFrame };
};

export const getDetectionsByFrame = async (
  name: string,
  framesMetadata: FrameKM,
): Promise<DetectionsByFrame> => {
  const privacyDetections: DetectionsByFrame = {};
  let privacyModelHash = undefined;
  const metrics = {
    write_time: 0,
    inference_time: 0,
    blur_time: 0,
    num_detections: 0,
    load_time: 0,
  };
  const grid: any = {};

  for (let i = 0; i < framesMetadata.length; i++) {
    const m: FrameKmRecord = framesMetadata[i];
    if (m.ml_model_hash) {
      metrics.inference_time += m.ml_inference_time || 0;
      metrics.write_time += m.ml_write_time || 0;
      metrics.blur_time += m.ml_blur_time || 0;
      metrics.load_time += m.ml_load_time || 0;

      if (m.ml_grid) {
        grid[m.ml_grid] = (grid[m.ml_grid] || 0) + 1;
      }
      if (m.ml_model_hash) {
        privacyModelHash = m.ml_model_hash;
      }

      let detections = [];
      try {
        detections = sanitizeDetections(m.ml_detections);
      } catch (e: unknown) {
        console.log('Error parsing detections');
      }

      if (detections?.length) {
        metrics.num_detections += detections.length;
        privacyDetections[m.image_name] = detections;
      }
    }
  }
  const framesLength = Object.keys(privacyDetections).length;
  if (framesLength) {
    const firstFrame = framesMetadata[0];
    const lastFrame = framesMetadata[framesMetadata.length - 1];
    const { load_time, inference_time, write_time, blur_time } = metrics;
    const total_time =
      (load_time + inference_time + write_time + blur_time) / 6; // 6 threads

    const { PrivacyConfThreshold, PrivacyNmsThreshold } = await getConfig([
      'PrivacyConfThreshold',
      'PrivacyNmsThreshold',
    ]);
    const deviceId = await getAnonymousID();
    const queue_size = await getFramesCount();

    Instrumentation.add({
      event: 'DashcamML',
      size: framesLength,
      message: JSON.stringify({
        hash: privacyModelHash,
        inference_time: Math.round(metrics.inference_time / framesLength),
        write_time: Math.round(metrics.write_time / framesLength),
        blur_time: Math.round(metrics.blur_time / framesLength),
        load_time: Math.round(metrics.load_time / framesLength),
        per_frame_ml: Math.round(total_time / framesLength),
        grid: JSON.stringify(grid),
        num_detections: metrics.num_detections,
        per_frame_col: Math.round(
          (lastFrame.time - firstFrame.time) / framesLength,
        ),
        processing_delay: Math.round(
          (lastFrame.ml_processed_at || 0) - (lastFrame.created_at || 0),
        ),
        free_ram: Math.round(freemem() / 1024 / 1024),
        cpu_usage: getCpuUsage(),
        conf_threshold: PrivacyConfThreshold || 0.3,
        nms_threshold: PrivacyNmsThreshold || 0.9,
        queue_size,
        deviceId,
        name,
      }),
    });
  }

  return privacyDetections;
};

export const sanitizeDetections = (ml_detections: any) => {
  let detections = [];
  try {
    detections = JSON.parse(ml_detections || '[]');
  } catch (e: unknown) {
    console.log('Error parsing detections');
  }

  if (detections?.length) {
    const sanitizedDetections = detections
      .filter((d: any) => d && d.length === 3 && d[0].length === 4)
      .map((d: any) => {
        let class_name = 'unknown';
        try {
          class_name = CLASS_NAMES[d[2]];
        } catch {
          //
        }
        return [
          class_name,
          Math.max(0, Math.floor(d[0][0])),
          Math.max(0, Math.floor(d[0][1])),
          Math.ceil(d[0][2]),
          Math.ceil(d[0][3]),
          d[1],
        ];
      });
    if (sanitizedDetections.length) {
      return sanitizedDetections;
    }
  }
  return [];
};

export const getAverageMetrics = (framesMetadata: FrameKM) => {
  const metrics = {
    pdop: 0,
    hdop: 0,
    vdop: 0,
    tdop: 0,
    gdop: 0,
    eph: 0,
    cno: 0,
    speed: 0,
  };

  const customMetricsSum: Record<string, number> = {};
  const customMetricsCount: Record<string, number> = {};

  for (let i = 0; i < framesMetadata.length; i++) {
    const m: FrameKmRecord = framesMetadata[i];

    metrics.pdop += m.pdop;
    metrics.hdop += m.hdop;
    metrics.vdop += m.vdop;
    metrics.tdop += m.tdop;
    metrics.gdop += m.gdop;
    metrics.eph += m.eph;
    metrics.cno += m.cno || 0;
    metrics.speed += m.speed;

    if (m.metrics) {
      try {
        const parsed = JSON.parse(m.metrics);
        for (const [key, value] of Object.entries(parsed)) {
          if (typeof value === 'number') {
            customMetricsSum[key] = (customMetricsSum[key] || 0) + value;
            customMetricsCount[key] = (customMetricsCount[key] || 0) + 1;
          }
        }
      } catch (e) {
        // ignore invalid JSON
        console.log('Error parsing custom metrics:', e);
      }
    }
  }

  const numFrames = framesMetadata.length || 1;

  const baseAverages: Record<string, number> = {
    pdop: metrics.pdop / numFrames,
    hdop: metrics.hdop / numFrames,
    vdop: metrics.vdop / numFrames,
    tdop: metrics.tdop / numFrames,
    gdop: metrics.gdop / numFrames,
    eph: metrics.eph / numFrames,
    cno: metrics.cno / numFrames,
    speed: metrics.speed / numFrames,
  };

  // compute averages for dynamic metrics and add to return
  for (const [key, sum] of Object.entries(customMetricsSum)) {
    const count = customMetricsCount[key] || 1;
    baseAverages[key] = sum / count;
  }

  return baseAverages;
};

const CLASS_NAMES = [
  'face',
  'person',
  'license-plate',
  'car',
  'bus',
  'truck',
  'motorcycle',
  'bicycle',
];

export const packMetadata = async (
  name: string,
  framesMetadata: FrameKM,
  bytesMap: { [key: string]: number },
  landmarks: MergedLandmark[],
): Promise<FramesMetadata[]> => {
  let numBytes = 0;
  let numBytesShort = 0;
  const validatedFrames: FramesMetadata[] = [];
  let privacyModelHash = undefined;
  let modelHashes = undefined;
  let modelHashesJson: Record<string, string> = {};
  let calibM2 = undefined;
  let calibD2 = undefined;
  let calibRRgb = undefined;
  let calibFocalLengthPx = undefined;
  let calibFx = undefined;
  let calibFy = undefined;
  let calibCx = undefined;
  let calibCy = undefined;

  for (let i = 0; i < framesMetadata.length; i++) {
    const m: FrameKmRecord = framesMetadata[i];
    const bytes = bytesMap[m.image_name || ''];
    let prevFrame = undefined;
    if (bytes && bytes > MIN_PER_FRAME_BYTES && bytes < MAX_PER_FRAME_BYTES) {
      const frame: FramesMetadata = {
        bytes,
        lat: m.latitude,
        lon: m.longitude,
        alt: m.altitude,
        xdop: m.xdop,
        ydop: m.ydop,
        pdop: m.pdop,
        hdop: m.hdop,
        vdop: m.vdop,
        tdop: m.tdop,
        gdop: m.gdop,
        speed: m.speed * 3.6, // ms to kmh
        t: Math.round(m.time),
        satellites: Math.round(m.satellites_used),
        dilution: Math.round(m.dilution),
        eph: m.eph,
        cno: m.cno || 0,
        acc_x: m.acc_x,
        acc_y: m.acc_y,
        acc_z: m.acc_z,
        gyro_x: m.gyro_x,
        gyro_y: m.gyro_y,
        gyro_z: m.gyro_z,
        hasImage: m.hasImage,
      };
      validatedFrames.push(frame);
      prevFrame = { ...m };

      if (m.ml_model_hash) {
        privacyModelHash = m.ml_model_hash;
      }
      if (m.model_hashes) {
        modelHashes = m.model_hashes;
      }
      if (m.calib_M2) {
        calibM2 = m.calib_M2;
      }
      if (m.calib_D2) {
        calibD2 = m.calib_D2;
      }
      if (m.calib_R_rgb) {
        calibRRgb = m.calib_R_rgb;
      }
      if (m.calib_focal_length_px) {
        calibFocalLengthPx = m.calib_focal_length_px;
      }
      if (m.calib_fx) {
        calibFx = m.calib_fx;
      }
      if (m.calib_fy) {
        calibFy = m.calib_fy;
      }
      if (m.calib_cx) {
        calibCx = m.calib_cx;
      }
      if (m.calib_cy) {
        calibCy = m.calib_cy;
      }
      numBytes += bytes;
      if (m.hasImage) {
        numBytesShort += bytes;
      }
    }
  }
  if (numBytes && validatedFrames.length > 2) {
    const deviceInfo = getDeviceInfo();
    const DX = getDX();
    const deviceId = await getAnonymousID();
    const startTime = validatedFrames[0]?.t || getLatestGnssTime();
    const endTime =
      validatedFrames[validatedFrames.length - 1]?.t || getLatestGnssTime();

    let gnssAuth: GnssAuthRecord | undefined;
    let publicKey = undefined;
    if (Math.random() < (await getConfig('ChanceOfGnssAuthCheck'))) {
      gnssAuth = (await fetchGnssAuthLogsByTime(startTime, endTime, 1))[0];
      publicKey = await getPublicKeyFromEeprom();
    }
    let yaw = 0;
    try {
      yaw = await getLastYaw();
    } catch (e: unknown) {
      console.log(e);
    }
    if (modelHashes) {
      try {
        modelHashesJson = JSON.parse(modelHashes || '{}');
      } catch (e: unknown) {
        console.log('Error parsing model hashes', e);
        modelHashesJson = {};
      }
    }

    const isUserPluginEnabled = await checkIsUserPluginEnabled();

    const metadataJSON = {
      bundle: {
        name,
        numFrames: validatedFrames.length,
        size: numBytes,
        numBytesShort,
        deviceType: CAMERA_TYPE,
        quality: getQuality(),
        firmwareVersion: API_VERSION,
        ssid: deviceInfo?.ssid,
        loraDeviceId: undefined,
        keyframeDistance: framesMetadata[0].dx || DX,
        resolution: '2k',
        version: FRAMEKM_VERSION,
        privacyModelHash,
        deviceId: deviceId,
        pitch: 0,
        roll: 0,
        yaw,
        landmarks: countUniqueMapFeatures(landmarks),
        modelHashes: Object.keys(modelHashesJson).length
          ? modelHashesJson
          : undefined,
        gnssAuthBuffer: gnssAuth?.buffer,
        gnssAuthBufferMessageNum: gnssAuth?.buffer_message_num,
        gnssAuthBufferHash: gnssAuth?.buffer_hash,
        gnssAuthSessionId: gnssAuth?.session_id,
        gnssAuthSignature: gnssAuth?.signature,
        gnssAuthPublicKey: publicKey,
        calibM2,
        calibD2,
        calibRRgb,
        calibFocalLengthPx,
        calibFx,
        calibFy,
        calibCx,
        calibCy,
        isUserPluginEnabled,
      },
      frames: validatedFrames,
    };
    try {
      if (!existsSync(METADATA_ROOT_FOLDER)) {
        mkdirSync(METADATA_ROOT_FOLDER);
      }

      writeFileSync(
        METADATA_ROOT_FOLDER + '/' + name + '.json',
        JSON.stringify(metadataJSON),
        { encoding: 'utf-8' },
      );
      console.log('Metadata written for ' + name);
      return metadataJSON.frames;
    } catch (e: unknown) {
      console.log('Error writing Metadata file');
      return [];
    }
  } else {
    console.log('No bytes for: ' + name);
    return [];
  }
};

function getMetric<T = any>(frame: FrameKmRecord, key: string): T | undefined {
  if (!frame.metrics) return undefined;
  try {
    const obj = JSON.parse(frame.metrics);
    return obj[key];
  } catch {
    return undefined;
  }
}
