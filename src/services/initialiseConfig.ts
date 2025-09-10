import { CAMERA_TYPE } from 'config';
import {
  DEFAULT_TRIM_DISTANCE_FROM_SERVER_KEY,
  getConfig,
  getDefaultConfig,
  setConfig,
  updateConfig,
  updateTrimDistanceInDefaultConfig,
} from 'sqlite/config';
import { CameraType, IService } from 'types';
import { getTripTrimServerConfig } from 'util/tripTrim';
import { getLTEDebugInfo } from './getFrameKmsService';

let wereServerDefaultsFetchedAtleastOnce = false;
let isDefaultTrimDistanceFromServerUpdated = false;

export const InitialiseConfigService: IService = {
  execute: async () => {
    const { isInitialised, PrivacyModelPath } = await getConfig(
      ['isInitialised', 'PrivacyModelPath'],
      true,
    );

    if (!isInitialised) {
      const defaultConfig = getDefaultConfig();
      defaultConfig.isInitialised = true;
      updateConfig(defaultConfig);
      console.log('System config initialised');
    }

    if (!isDefaultTrimDistanceFromServerUpdated) {
      const defaultTrimDistanceFromServer = await getConfig(
        DEFAULT_TRIM_DISTANCE_FROM_SERVER_KEY,
      );
      if (
        defaultTrimDistanceFromServer &&
        !isNaN(defaultTrimDistanceFromServer)
      ) {
        updateTrimDistanceInDefaultConfig(defaultTrimDistanceFromServer);
        isDefaultTrimDistanceFromServerUpdated = true;
      }
    }

    if (
      CAMERA_TYPE === CameraType.Hdc &&
      PrivacyModelPath !== '/opt/dashcam/bin/n800_1x2_float16.tflite'
    ) {
      // Legacy workaround to rewrite all the defaults once for privacy ML
      const defaultPrivacyValues = {
        PrivacyModelPath: '/opt/dashcam/bin/n800_1x2_float16.tflite',
        PrivacyModelHash:
          'aed96116f29ed50e6844e5a5861c3d2316a6d2fb7a00afc4d248da8702d4e434',
        PrivacyModelGridPath: '/opt/dashcam/bin/n800_2x2_float16.tflite',
        PrivacyModelGridHash:
          'e2f5488db4aa6bb0b1dba82476a238ca899c804cbee580f398051d62b7874702',
        LowSpeedThreshold: 17,
        PrivacyConfThreshold: 0.2,
        PrivacyNmsThreshold: 0.8,
        PrivacyNumThreads: 3,
        ScaleBoundingBox: {},
      };
      for (const key in defaultPrivacyValues) {
        await setConfig(
          key,
          defaultPrivacyValues[key as keyof typeof defaultPrivacyValues],
        );
      }
    }
    if (!wereServerDefaultsFetchedAtleastOnce) {
      try {
        //fetch trip trim distance defaults from server
        const debugInfo = await getLTEDebugInfo();
        if (
          debugInfo.isLTEHealthy ||
          ('isInternetHealthy' in debugInfo && debugInfo.isInternetHealthy)
        ) {
          const tripTrimDistance = await getTripTrimServerConfig();
          //check if the trip trim distance is a valid number
          if (tripTrimDistance && isNaN(tripTrimDistance)) {
            await setConfig(
              DEFAULT_TRIM_DISTANCE_FROM_SERVER_KEY,
              tripTrimDistance,
            );
            wereServerDefaultsFetchedAtleastOnce = true;
          }
        }
      } catch (error) {
        console.error('Failed to set default trip trim distance:', error);
      }
    }
  },
  interval: 60000,
};
