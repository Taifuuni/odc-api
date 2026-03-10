// Clean up old gateway requests/responses

import { IService } from 'types';
import {
  REQUEST_QUEUE_MAX_AGE_SECONDS,
  RESPONSE_QUEUE_MAX_AGE_SECONDS,
  getUptime,
} from 'util/gateway';
import { cleanupOldResponses, cleanupOldRequests } from 'sqlite/gateway';

export const CleanupGatewayService: IService = {
  execute: async () => {
    try {
      const now = await getUptime();
      await cleanupOldRequests(REQUEST_QUEUE_MAX_AGE_SECONDS, now);
      await cleanupOldResponses(RESPONSE_QUEUE_MAX_AGE_SECONDS, now);
    } catch (e: unknown) {
      console.log(e);
    }
  },
  interval: 60000,
};
