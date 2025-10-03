import { getLTEUploadStatus } from 'services/getFrameKmsService';
import {
  getStatsForKeyLike,
  LTE_UPLOADS_BY_WEEK,
  LTE_UPLOADS_LAST_HOUR,
  LTE_UPLOADS_TODAY,
} from 'sqlite/stats';
import { WebSocketHandler, WebSocketMessage } from 'websockets/types';
import WebSocket from 'ws';

export const handleLteUploadStatus: WebSocketHandler = async (
  ws: WebSocket,
) => {
  try {
    const status = await getLTEUploadStatus();
    const uploadsLastHour = await getStatsForKeyLike(
      LTE_UPLOADS_LAST_HOUR + '%',
    );
    const uploadsToday = await getStatsForKeyLike(LTE_UPLOADS_TODAY + '%');
    const uploadsWeekly = await getStatsForKeyLike(LTE_UPLOADS_BY_WEEK + '%');

    const response = {
      status,
      uploadsLastHour,
      uploadsToday,
      uploadsWeekly,
    };
    const message: WebSocketMessage = {
      type: 'lteUploadStatus',
      data: response,
    };
    ws.send(JSON.stringify(message));
  } catch (error) {
    console.error('Error sending LTE Upload Status:', error);
    const errorMessage: WebSocketMessage = {
      type: 'error',
      data: 'Failed to retrieve LTE Upload Status',
    };
    ws.send(JSON.stringify(errorMessage));
  }
};
