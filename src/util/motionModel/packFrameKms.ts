import { packFrameKm } from './packaging';
import { CameraType } from 'types';
import { Instrumentation } from 'util/instrumentation';
import { MOTION_MODEL_QUERY_WINDOW_SIZE } from 'config';
import { FrameKM } from 'types/sqlite';
import { getConfig } from 'sqlite/config';
import {
  checkMalformedFrameKms,
  getFirstFrameKmId,
  getFirstPostponedFrameKm,
  getFrameKm,
  getFrameKmName,
  getLastFrameKmId,
  isFrameKmComplete,
  moveFrameKmBackToQueue,
  postponeEndTrim,
} from 'sqlite/framekm';
import { CAMERA_TYPE } from 'config';
import { checkIfLandmarksReady } from 'sqlite/landmarks';
import { sleep } from 'util/index';

let sessionTrimmed = false;

async function getNextFrameKMToProcess(
  ignorePostponed = false,
): Promise<FrameKM | null> {
  const isDashcamMLEnabled = await getConfig('isDashcamMLEnabled');
  if (await isFrameKmComplete(isDashcamMLEnabled)) {
    const fkmId = await getFirstFrameKmId(isDashcamMLEnabled);
    if (CAMERA_TYPE === CameraType.Bee && fkmId) {
      if (!(await checkIfLandmarksReady(fkmId))) {
        console.log(
          '================== Landmarks not ready yet ==================',
        );
        return null;
      }
    }
    return await getFrameKm(fkmId);
  } else {
    const isTripTrimmingEnabled = await getConfig('isTripTrimmingEnabled');

    if (!sessionTrimmed && isTripTrimmingEnabled) {
      // END TRIP TRIMMING
      console.log(
        'Postponing last framekm for trip trimming (need to wait for time)',
      );
      sessionTrimmed = true;
      const fkm_id = await getLastFrameKmId();
      console.log('FrameKM to trim', fkm_id);
      if (fkm_id) {
        await postponeEndTrim(fkm_id);
      }
      return null;
    }

    if (isDashcamMLEnabled && !ignorePostponed) {
      const firstPostponed = await getFirstPostponedFrameKm();
      if (firstPostponed) {
        await moveFrameKmBackToQueue(firstPostponed);
        const name = await getFrameKmName(firstPostponed);
        console.log('Moving back to the queue: ', name);
        Instrumentation.add({
          event: 'DashcamScheduledFrameKmToReprocess',
          message: JSON.stringify({
            name,
          }),
        });
      }
    }
    return null;
  }
}

export async function FrameKmPackagingController() {
  try {
    // Pack any FrameKMs if ready
    let frameKMToProcess = await getNextFrameKMToProcess();

    if (!frameKMToProcess?.length) {
      console.log('Nothing to pack, waiting for finished FrameKMs...');
      await checkMalformedFrameKms();
    }
    while (frameKMToProcess?.length) {
      await packFrameKm(frameKMToProcess);
      frameKMToProcess = await getNextFrameKMToProcess(true);
      await sleep(1000);
    }
  } catch (e: unknown) {
    console.log('Critical FrameKM packaging error, investigate: ', e);
    Instrumentation.add({
      event: 'DashcamPackagingError',
      message: (e as Error)?.toString() || 'Unknown error',
    });
  }

  setTimeout(FrameKmPackagingController, MOTION_MODEL_QUERY_WINDOW_SIZE);
}
