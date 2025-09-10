import { querySensorData } from 'sqlite/common';
import { DriveSession } from './driveSession';
import { Instrumentation } from 'util/instrumentation';
import { MOTION_MODEL_QUERY_WINDOW_SIZE } from 'config';

let session = new DriveSession();

export async function MotionModelController() {
  let queryWindowSize = MOTION_MODEL_QUERY_WINDOW_SIZE;
  try {
    // Do not query sensor data if dashcam session is not ready
    const iterationStarted = Date.now();
    if (!session.ready()) {
      console.log('Waiting for session to be ready');
      setTimeout(MotionModelController, MOTION_MODEL_QUERY_WINDOW_SIZE);
      return;
    }
    if (!session.started) {
      session.start();
    }
    console.log('Iterating...');

    // if (await getConfig('isDashcamMLEnabled')) {
    //   // Repair ML job if needed
    //   await session.checkObjectDetectionService();
    // }

    const { gnss, imu, images } = await querySensorData(
      await session.getLastTime(),
      undefined,
      true,
    );

    await session.ingestData(gnss, imu, images);
    await session.getSamplesAndSyncWithDb();
    await session.doHealthCheck();
    const iterationDuration = Date.now() - iterationStarted;
    if (iterationDuration > MOTION_MODEL_QUERY_WINDOW_SIZE + 1000) {
      // Iteration was long enough by itself, so no need to add delay before running it again
      // Otherwise we can create a delay that is too long and lose an important part of image buffer
      queryWindowSize = 100;
    }
  } catch (e: unknown) {
    console.log('Critical motion model controller error, investigate: ', e);
    Instrumentation.add({
      event: 'DashcamApiError',
      message: 'Motion model error',
    });
    session = new DriveSession();
  }

  setTimeout(MotionModelController, queryWindowSize);
}

export async function TripTrimmingController() {
  const queryWindowSize = MOTION_MODEL_QUERY_WINDOW_SIZE;
  try {
    // Do not query sensor data if dashcam session is not ready
    const iterationStarted = Date.now();
    if (!session.ready()) {
      console.log('Waiting for session to be ready');
      setTimeout(TripTrimmingController, MOTION_MODEL_QUERY_WINDOW_SIZE);
      return;
    }
    if (!session.started) {
      session.start();
    }
  } catch (e: unknown) {
    console.log('Critical trip trimming controller error, investigate: ', e);
    Instrumentation.add({
      event: 'DashcamApiError',
      message: 'Trip trimming controller error',
    });
    session = new DriveSession();
  }

  // Only reschedule if session hasn't started yet
  if (!session.started) {
    setTimeout(TripTrimmingController, queryWindowSize);
  }
}
