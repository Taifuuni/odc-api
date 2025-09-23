import { IService } from '../types';
import { isInternetHealthy } from 'util/lte';
import { Instrumentation } from 'util/instrumentation';
import { getAnonymousID } from 'sqlite/deviceInfo';
import { getDeviceInfo } from './deviceInfo';
import {
  getAppBuildNumberBasedOnUploadMode,
  getAuthCookie,
} from './getFrameKmsService';
import { callHmApi } from 'util/api';

const DEFAULT_HIGHWATER = 20;
const MAX_RECORDS_TO_UPLOAD_AT_ONCE = 400;

const INSTRUMENTATION_ENDPOINT = '/stats/records?stream=hdc-telemetry';

interface DashcamInstrumentation {
  id: number;
  event: string;
  timestamp: number;
  firmware_version?: string;
  session?: string;
  size?: number;
  cpu_load?: number;
  time_from_boot?: number;
  message?: string;
}

interface BackendInstrumentation {
  event: string;
  dashcamEventId?: number;
  dashcamId?: string;
  size?: number;
  start?: number;
  end?: number;
  timestamp?: number;
  session?: string;
  batteryLevel?: number;
  charging?: boolean;
  lowPowerMode?: boolean;
  version?: string;
  deviceModel?: string;
  os?: string;
  firmware?: string;
  unit?: string;
  boardConfig?: string;
  serialNumber?: string;
  dashcamType?: string;
  value?: string;
  appState?: number;
  network?: number;
  source?: string;
}

export const isUploadingInstrumentationViaLTEEnabled = async () => {
  return (await isInternetHealthy()) && (await getAuthCookie());
};

let busy = false;
export const LTEInstrumentationUploadService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }
    try {
      busy = true;

      if (!(await isInternetHealthy())) {
        console.log('LTE instrumentation - LTE is not up, skipping');
        return;
      }

      const cookie = await getAuthCookie();
      if (!cookie) {
        console.log('LTE instrumentation - No cookie found, skipping');
        return;
      }

      let events = (await Instrumentation.getEvents(
        MAX_RECORDS_TO_UPLOAD_AT_ONCE,
      )) as DashcamInstrumentation[];
      if (events.length <= DEFAULT_HIGHWATER) {
        console.log('LTE instrumentation - Not enough events to upload');
        return;
      }

      const deviceInfo = await getDeviceInfo();
      const deviceId = await getAnonymousID();
      const appBuildNumber = await getAppBuildNumberBasedOnUploadMode();

      console.log('LTE instrumentation - Uploading events');
      while (events.length > DEFAULT_HIGHWATER) {
        // transform events
        const transformedEvents = events.map(event => {
          let message: any;

          try {
            message = JSON.parse(event.message || '');
          } catch (e) {
            message = event.message;
          }

          const transformedEvent: BackendInstrumentation = {
            event: event.event,
            size: event.size,
            start: event.timestamp,
            end: event.timestamp,
            session: event.session,
            // batterylevel not used
            // charging not used
            // lowPowerMode not used
            version: appBuildNumber,
            deviceModel: 'bee',
            os: 'bee',
            firmware: event.firmware_version,
            unit: deviceId,
            boardConfig: deviceInfo.boardConfig,
            serialNumber: deviceInfo.ssid,
            dashcamType: 'bee',
            value: JSON.stringify({
              cpu_load: event.cpu_load,
              time_from_boot: event.time_from_boot,
              message: message,
            }),
            network: 3, // Uploaded from Bee
            source: 'dashcam',
          };
          return transformedEvent;
        });

        // send events
        try {
          const resp = await callHmApi(INSTRUMENTATION_ENDPOINT, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(transformedEvents),
          });

          if (!resp.ok) {
            console.log(
              'Error uploading lte instrumentation',
              resp.status,
              resp.statusText,
            );
            return;
          }
        } catch (e) {
          console.log('Error uploading lte instrumentation', e);
          return;
        }

        const eventIds = events.map(event => event.id);
        await Instrumentation.markAsSent(eventIds);
        await new Promise(resolve => setTimeout(resolve, 1000));
        events = await Instrumentation.getEvents(MAX_RECORDS_TO_UPLOAD_AT_ONCE);
      }
    } catch (e: unknown) {
      console.log('Error with lte instrumentation upload', e);
    } finally {
      busy = false;
      console.log('Done with lte instrumentation upload');
    }
  },
  interval: 60 * 1000,
};
