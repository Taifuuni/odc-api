import { getConfig, setConfig } from 'sqlite/config';
import { IService } from '../types';
import { callHmApi } from '../util/api';
import { UNITY_CONFIG_KEY } from '../routes/config';
import { isInternetHealthy } from 'util/lte';

interface IsUnityResponse {
  isUnity?: boolean;
  error?: string;
}

export const CheckForUnityService: IService = {
  execute: async () => {
    try {
      if (!(await isInternetHealthy())) {
        console.log(
          'CheckForUnityService - internet is not healthy, skipping check',
        );
        return;
      }

      const response = await callHmApi(
        '/companion/isDeviceUnity',
        {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' },
        },
        false,
        3,
      );
      const jsonData: any = await response.json();
      const data: IsUnityResponse = jsonData as IsUnityResponse;
      if (!response.ok) {
        console.error(
          `Failed to fetch isUnity: ${response.status} ${response.statusText}, ${data.error}`,
        );
        return;
      }

      // Persist to DB
      if (
        data.isUnity !== undefined &&
        (data.isUnity === true || data.isUnity === false)
      ) {
        await setConfig(UNITY_CONFIG_KEY, data.isUnity);
      }
      console.log('isUnity from server:', data.isUnity);
    } catch (error) {
      console.error('Error in CheckForUnityService:', error);
    }
  },
  interval: 15 * 60 * 1000, // 15 minutes in milliseconds
};
