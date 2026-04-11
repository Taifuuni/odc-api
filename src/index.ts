import express, { Application, Request, Response } from 'express';
import router from './routes';
import { Server as HttpServer } from 'http';
import busboy from 'connect-busboy';
import { PUBLIC_FOLDER, PORT, TMP_PUBLIC_FOLDER, API_VERSION } from './config';
import { serviceRunner } from 'services';
import {
  HeartBeatService,
  HeartBeatTelemetryService,
} from 'services/heartBeat';
import { InitIMUCalibrationService } from 'services/initIMUCalibration';
import { InitCronService } from 'services/initCron';
import { InitialiseConfigService } from 'services/initialiseConfig';
import { DeviceInfoService } from 'services/deviceInfo';
import { IntegrityCheckService } from 'services/integrityCheck';
import { SetSwappinessService } from 'services/setSwappiness';
import { LoadPrivacyService } from 'services/loadPrivacy';
import { LogDbFileSize } from 'services/logDbFileSize';
import { CommitFirmwareVersion } from 'services/commitFirmwareVersion';
import { setSessionId, startSystemTimer } from 'util/index';
import { initUbxSessionAndSignatures } from 'ubx/session';
import { TrackDownloadDebtService } from 'services/trackDownloadDebt';
import console_stamp from 'console-stamp';
import { Instrumentation } from 'util/instrumentation';
import { TripTrimmingController } from 'util/motionModel/motionModelController';
import { FrameKmPackagingController } from 'util/motionModel/packFrameKms';
import { UsbStateCheckService } from 'services/usbStateCheck';
import Bonjour from 'bonjour';
import {
  getFrameKmServiceOnUserConfigUpdated,
  GetFrameKmsService,
  initializeLTEStorage,
} from 'services/getFrameKmsService';
import {
  closeDb,
  DB_KEY,
  getDb,
  getDbPath,
  initializeDataSource,
} from 'sqlite';
import {
  initializeUserPlugin,
  pluginOnUserConfigUpdated,
  PluginService,
  updatePluginLists,
} from 'services/pluginService';
import { NetworkLogService } from 'services/networkLogService';
import { GetConfigService } from 'services/getConfigService';
import { LTEFirmwareUpdateService } from 'services/lteFirmwareUpdateService';
import { LTEInstrumentationUploadService } from 'services/lteInstrumentationUploadService';
import { connectToRedisServer } from 'util/redis';
import { LogSystemctlStatus } from 'services/logSystemctlStatus';
import { isWifiDevice } from 'util/wifiModel';
import { CleanupFramekmService } from 'services/cleanupFramekmService';
import {
  PluginUpdateService,
  pluginUpdateServiceOnUserConfigUpdated,
} from 'services/pluginUpdateService';
import { LogLteUsageService } from 'services/logLteUsage';
import { LteGnssAuthService } from 'services/appGnssAuth';
import { initializeUploadMode } from 'sqlite/config';
import { WifiClientService } from 'services/wifiClientService';
import { BkGnssAuthService } from 'services/bkGnssAuth';
import { CheckForLogRequestsService } from 'services/checkForLogRequests';
import { CheckForUnityService } from 'services/checkForUnity';
import { LandmarkProxyService } from 'services/landmarkProxyService';
import {
  bootstrapUserConfigUpdateListeners,
  GetUserConfigService,
  registerUserConfigUpdateListeners,
} from 'services/getUserConfigService';
import morgan from 'morgan';
import path from 'path';
import { createWriteStream } from 'fs';
import { RequestWithTrackForLogging } from 'util/trackForLogging';
import { PluginStatsUploadService } from 'services/pluginStatsUploadService';
import 'reflect-metadata';
import { HeartBeatLocationService } from 'services/heartBeatLocation';
import { CleanupGatewayService } from 'services/cleanupGatewayService';
import {
  AutoEnableBkService,
  autoEnableBkOnUserConfigUpdated,
} from 'services/autoEnableBk';

export async function initAppServer(): Promise<Application> {
  const app: Application = express();
  const server = new HttpServer(app);
  try {
    // Setting up logger
    console_stamp(console);
  } catch (e: unknown) {
    console.log(e);
  }

  app.use((req, res, next) => {
    console.log(`Received request: ${req.method} ${req.url}`);
    next();
  });

  const accessLogStream = createWriteStream(
    path.join(PUBLIC_FOLDER, 'plugin-api-access.log'),
    { flags: 'a' },
  );
  app.use(
    morgan('combined', {
      skip: (req: RequestWithTrackForLogging) => !req?.trackForLogging,
      stream: accessLogStream,
    }),
  );

  // Making all the files accessible via direct HTTP urls
  app.use('/public', express.static(PUBLIC_FOLDER));

  // for the preview photos to adjust the dashcam
  app.use('/tmp', express.static(TMP_PUBLIC_FOLDER));

  app.use('/api/1/file', express.text({ type: '*/*' }));
  app.use(
    busboy({
      highWaterMark: 2 * 1024 * 1024, // Set 2MiB buffer
    }),
  );
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  app.use(router);

  try {
    await initializeDataSource(getDbPath(DB_KEY.ODC_API), false, true);
    console.log('Database initialized successfully');
  } catch (error) {
    console.error('Error initializing database:', error);
    throw error;
  }

  await new Promise<void>((resolve, reject) => {
    server.listen(PORT, resolve);
  });

  console.log(
    `Dashcam API version ${API_VERSION} (process ${process.pid}) started and listening on ${PORT}`,
  );
  console.log(`Device is ${(await isWifiDevice()) ? 'WiFi' : 'LTE'} dashcam`);

  const bonjour = Bonjour();
  const bonjourService = await bonjour.publish({
    name: 'DashcamService',
    type: 'dashcam',
    port: PORT,
  });

  bonjourService.start();

  console.log('Bonjour service published');

  try {
    setSessionId();
    Instrumentation.add({
      event: 'DashcamLoaded',
    });
    startSystemTimer();
  } catch (e: unknown) {
    console.log('Error initiating system variables');
  }

  try {
    await connectToRedisServer();
  } catch (e: unknown) {
    console.log('Error connecting to Redis:', e);
  }

  try {
    await initializeLTEStorage();
  } catch (e: unknown) {
    console.log('Error initializing storage:', e);
  }

  try {
    await initializeUploadMode();
  } catch (e: unknown) {
    console.log('Error initializing upload mode:', e);
  }

  try {
    await registerUserConfigUpdateListeners([
      pluginOnUserConfigUpdated,
      getFrameKmServiceOnUserConfigUpdated,
      pluginUpdateServiceOnUserConfigUpdated,
      autoEnableBkOnUserConfigUpdated,
    ]);
    await bootstrapUserConfigUpdateListeners();
  } catch (e: unknown) {
    console.log('Error initializing user config listeners:', e);
  }

  try {
    await initializeUserPlugin();
  } catch (e: unknown) {
    console.log('Error initializing user plugin', e);
  }

  try {
    serviceRunner.add(InitialiseConfigService);
    serviceRunner.add(HeartBeatService);
    serviceRunner.add(HeartBeatTelemetryService);
    serviceRunner.add(IntegrityCheckService);
    serviceRunner.add(DeviceInfoService);
    serviceRunner.add(InitIMUCalibrationService);
    serviceRunner.add(InitCronService);
    serviceRunner.add(TrackDownloadDebtService);
    serviceRunner.add(LoadPrivacyService);
    serviceRunner.add(UsbStateCheckService);
    serviceRunner.add(SetSwappinessService);
    serviceRunner.add(LogDbFileSize);
    serviceRunner.add(CommitFirmwareVersion);
    serviceRunner.add(GetFrameKmsService);
    serviceRunner.add(PluginService);
    serviceRunner.add(PluginStatsUploadService);
    serviceRunner.add(NetworkLogService);
    serviceRunner.add(LTEFirmwareUpdateService);
    serviceRunner.add(LTEInstrumentationUploadService);
    serviceRunner.add(LogSystemctlStatus);
    serviceRunner.add(GetConfigService);
    serviceRunner.add(GetUserConfigService);
    serviceRunner.add(CleanupFramekmService);
    serviceRunner.add(PluginUpdateService);
    serviceRunner.add(LogLteUsageService);
    serviceRunner.add(LteGnssAuthService);
    serviceRunner.add(BkGnssAuthService);
    serviceRunner.add(WifiClientService);
    serviceRunner.add(CheckForLogRequestsService);
    serviceRunner.add(CheckForUnityService);
    serviceRunner.add(LandmarkProxyService);
    serviceRunner.add(HeartBeatLocationService);
    serviceRunner.add(CleanupGatewayService);
    serviceRunner.add(AutoEnableBkService);

    // Map AI v2 hosts motion model and frame selection via Sensor Fusion + Map AI redis communication
    // MotionModelController();
    TripTrimmingController();

    // Execute non-blocking framekm packaging
    FrameKmPackagingController();

    serviceRunner.run();
  } catch (e: unknown) {
    console.log('Error running services:', e);
  }

  try {
    initUbxSessionAndSignatures();
  } catch (e: unknown) {
    console.log('Error setting M9N session ID:', e);
  }

  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Promise Rejection:', reason);
  });

  let isShuttingDown = false;

  async function gracefulShutdown(signal: string, err?: Error) {
    if (isShuttingDown) {
      console.log('Shutdown already in progress. Please wait...');
      return;
    }
    isShuttingDown = true;

    if (err) {
      console.error('Uncaught Exception:', err);
    } else {
      console.log(`${signal} signal received. Shutting down gracefully...`);
    }

    try {
      closeDb();
    } catch (error) {
      console.error('Error closing database:', error);
    }

    const timeout = setTimeout(() => {
      console.log('Forcefully shutting down.');
      // restartPrivacyProcess();
      process.exit(1);
    }, 5000);

    try {
      // Close HTTP server
      await new Promise<void>((resolve, reject) => {
        server.close(err => {
          clearTimeout(timeout);
          if (err) {
            console.error('Error closing HTTP server:', err);
            reject(err);
          } else {
            console.log('HTTP server closed successfully');
            resolve();
          }
        });
      });

      // Stop Bonjour service
      await new Promise<void>(resolve => {
        bonjourService.stop(() => {
          console.log('Bonjour service unpublished');
          bonjour.destroy();
          resolve();
        });
      });

      console.log('Graceful shutdown completed');
      process.exit(0);
    } catch (error) {
      console.error('Error during graceful shutdown:', error);
      process.exit(1);
    }
  }

  process.on('uncaughtException', err => {
    gracefulShutdown('UncaughtException', err);
  });

  process.on('SIGTERM', () => {
    gracefulShutdown('SIGTERM');
  });

  process.on('SIGINT', () => {
    gracefulShutdown('SIGINT');
  });

  return app;
}

export const app = initAppServer();
