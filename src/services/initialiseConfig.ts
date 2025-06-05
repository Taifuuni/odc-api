import { CAMERA_TYPE } from 'config';
import {
  getConfig,
  getDefaultConfig,
  setConfig,
  updateConfig,
} from 'sqlite/config';
import { CameraType, IService } from 'types';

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
  },
  interval: 60000,
};
