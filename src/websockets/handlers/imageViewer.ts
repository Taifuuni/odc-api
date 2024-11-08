import { getLatestImageMetadata } from 'util/imageViewer';
import { WebSocketHandler, WebSocketMessage } from 'websockets/types';
import WebSocket from 'ws';

export const handleLatestImageMetadata: WebSocketHandler = async (
  ws: WebSocket,
) => {
  try {
    const metadata = await getLatestImageMetadata();

    const message: WebSocketMessage = {
      type: 'latestImageMetadata',
      data: metadata,
    };
    ws.send(JSON.stringify(message));
  } catch (error) {
    console.error('Error retrieving latest image metadata:', error);
    const errorMessage: WebSocketMessage = {
      type: 'error',
      data: 'Failed to retrieve latest image metadata',
    };
    ws.send(JSON.stringify(errorMessage));
  }
};
