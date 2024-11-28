import { getLTEUploadStatus } from 'services/getFrameKmsService';
import { WebSocketHandler, WebSocketMessage } from 'websockets/types';
import WebSocket from 'ws';

export const handleLteUploadStatus: WebSocketHandler = async (
  ws: WebSocket,
) => {
  try {
    const status = await getLTEUploadStatus();
    const message: WebSocketMessage = {
      type: 'lteUploadStatus',
      data: status,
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
