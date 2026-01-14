import { IService } from '../types';
import { isInternetHealthy } from 'util/lte';
import { getAnonymousID } from 'sqlite/deviceInfo';
import { getAuthCookie } from './getFrameKmsService';
import { callHmApi } from 'util/api';
import { fetchGNSSLatestSample, isGpsLock } from './heartBeat';
import {
  addPluginStat,
  PluginStats,
  purgeApiUsageStatsOlderThanNDays,
  getApiUsageForLastNDays,
  StatName,
  updateApiCount,
} from 'sqlite/pluginStats';
import { isUserPluginEnabled } from './pluginService';
import { getUserPluginName } from 'services/pluginService';

const INITIAL_TIME_MS = 0;
const ONE_WEEK_IN_DAYS = 7;
const USER_PLUGIN_NAME = getUserPluginName();
const ADD_TO_DB_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const UPLOAD_TO_BACKEND_INTERVAL_MS = 1 * 60 * 60 * 1000; // 1 hour
const currentPluginStats: PluginStats = {
  pluginName: USER_PLUGIN_NAME,
  statName: StatName.API_USAGE,
  startTs: INITIAL_TIME_MS,
  endTs: INITIAL_TIME_MS,
  message: {},
};

let busy = false;
let timeSinceLastStatAddedToDb = INITIAL_TIME_MS;
let timeSinceLastStatUploadedToBackend = INITIAL_TIME_MS;

export const updateCurrentApiCount = (
  apiName: string,
  status: number,
  count: number,
) => updateApiCount(currentPluginStats, apiName, status, count);

// This uploads api usage state for user plugins
export const PluginStatsUploadService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }
    try {
      busy = true;

      if (!(await isInternetHealthy())) {
        console.log('Plugin stats - LTE is not up, skipping');
        return;
      }

      const cookie = await getAuthCookie();
      if (!cookie) {
        console.log('Plugin stats - No cookie found, skipping');
        return;
      }

      if (!(await isUserPluginEnabled())) {
        // prevent non-here users from spamming, since they are not using
        // these apis anyway
        console.log('Plugin stats - User plugin is not enabled, skipping');
        return;
      }

      const gnssSample = await fetchGNSSLatestSample();
      if (!isGpsLock(gnssSample)) {
        console.log('Plugin stats - GPS is not locked, skipping cleanup');
        return;
      }

      if (gnssSample.time_resolved !== 1) {
        console.log(
          'Plugin stats - GPS time is not resolved, skipping cleanup',
        );
        return;
      }
      const currentTimeMs = new Date(gnssSample.utc_time).getTime();
      // const currentTimeMs = Date.now(); // for dev

      if (timeSinceLastStatAddedToDb === INITIAL_TIME_MS) {
        // time just synced, so we can set the initial values
        timeSinceLastStatAddedToDb = currentTimeMs;
        timeSinceLastStatUploadedToBackend =
          currentTimeMs - UPLOAD_TO_BACKEND_INTERVAL_MS - 1;
        currentPluginStats.startTs = currentTimeMs;
        currentPluginStats.endTs = currentTimeMs;
      }

      const today = new Date(currentTimeMs);
      today.setUTCHours(0, 0, 0, 0);

      if (currentTimeMs - timeSinceLastStatAddedToDb >= ADD_TO_DB_INTERVAL_MS) {
        // Delete old plugin stats
        await purgeApiUsageStatsOlderThanNDays(today, ONE_WEEK_IN_DAYS);

        // Add new stats record
        currentPluginStats.endTs = currentTimeMs;
        await addPluginStat(currentPluginStats);
        timeSinceLastStatAddedToDb = currentTimeMs;
        currentPluginStats.startTs = currentTimeMs;
        currentPluginStats.endTs = currentTimeMs;
        currentPluginStats.message = {};
      }

      if (
        currentTimeMs - timeSinceLastStatUploadedToBackend <
        UPLOAD_TO_BACKEND_INTERVAL_MS
      ) {
        console.log(
          `Plugin stats - Not enough time has passed since last update, skipping upload`,
        );
        return;
      }

      const apiUsageForWeek = await getApiUsageForLastNDays(
        currentPluginStats.pluginName,
        today,
        ONE_WEEK_IN_DAYS,
      );

      console.log(
        `Plugin stats for the last ${ONE_WEEK_IN_DAYS} days:`,
        JSON.stringify(apiUsageForWeek, null, 2),
      );

      const deviceId = await getAnonymousID();
      const result = await callHmApi(
        '/plugins/telemetry',
        {
          method: 'POST',
          body: JSON.stringify({
            deviceId,
            pluginStats: apiUsageForWeek,
          }),
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookie,
          },
        },
        true,
      );

      if (result.status !== 200) {
        console.error(
          `Plugin stats upload failed with status ${result.status}: ${result.statusText}`,
        );
        return;
      }

      timeSinceLastStatUploadedToBackend = currentTimeMs;
    } catch (e: unknown) {
      console.log('Error with plugin stats upload', e);
    } finally {
      busy = false;
      console.log('Done with plugin stats upload');
    }
  },
  interval: 1 * 60 * 1000,
};
