import { IService } from 'types';
import { getAppDataSource } from 'sqlite';
import { LandmarkProxyState } from 'entities/entities/LandmarkProxyState';
import { fetchLandmarksFromId } from 'sqlite/landmarks';
import { filterLandmarks } from 'routes/landmarks';
import { callHmApiWithGateway } from 'util/api';
import { getDashcamInfo, getSessionId } from 'util/index';
import { getAnonymousID } from 'sqlite/deviceInfo';
import { isUserPluginEnabled } from 'services/pluginService';
import { getUserPluginName } from 'services/pluginService';

// ID is always 1, but .id is meaningingless other than making sure we always grab the same row
const MAP_FEATURE_TABLE_ID = 1;

export const LandmarkProxyService: IService = {
  execute: async () => {
    try {
      if (!(await isUserPluginEnabled())) {
        return;
      }
      const userPluginName = getUserPluginName();
      const appDataSource = getAppDataSource();
      const repo = appDataSource.getRepository(LandmarkProxyState);

      let state = await repo.findOne({ where: { id: MAP_FEATURE_TABLE_ID } });
      if (!state) {
        state = new LandmarkProxyState();
        state.id = MAP_FEATURE_TABLE_ID;
        state.last_scanned_id = 0;
        await repo.save(state);
      }

      // Fetch a batch of landmarks starting from the next ID
      // fetchLandmarksFromId fetches by map_feature.id >= ?
      const BATCH_LIMIT = 1000; // limit based on how many the backend can handle at a time?
      const landmarks = await fetchLandmarksFromId(
        state.last_scanned_id + 1,
        BATCH_LIMIT,
      );

      if (landmarks.length == 0) {
        return;
      }
      const filtered = filterLandmarks(landmarks);

      if (filtered.length == 0) {
        return;
      }
      // Process filtered landmarks (e.g., send to backend)
      try {
        const dashcamInfo = await getDashcamInfo();
        const unitId = await getAnonymousID();
        const payload = {
          unit: unitId,
          firmware: dashcamInfo.api_version || 'unknown',
          session: getSessionId(),
          payloads: filtered,
        };

        const response = await callHmApiWithGateway(
          `/plugins/audit/${userPluginName}/landmark`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
            headers: { 'Content-Type': 'application/json' },
          },
        );

        if (response.status === 200) {
          // Update state to the max ID processed in this batch
          // We update to the max ID of the *fetched* landmarks, so we don't re-process them.
          const maxId = Math.max(...landmarks.map(l => l.id));
          if (maxId > state.last_scanned_id) {
            state.last_scanned_id = maxId;
            await repo.save(state);
          }
        }
      } catch (e) {
        console.log('Failed to send landmark', e);
      }
    } catch (e: unknown) {
      console.log('LandmarkProxyService failed with error', e);
    }
  },
  interval: 5 * 60 * 1000, // 5 minutes
};
