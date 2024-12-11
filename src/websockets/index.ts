import WebSocket from 'ws';
import { handleDashcamInfo } from './handlers/dashcam';
import { handleMetadataList } from './handlers/metadata';
import { handleLatestImageMetadata } from './handlers/imageViewer';
import { WS_PORT } from './../config';
import { handleLteUploadStatus } from './handlers/lteUploadStatus';
import { getIsLTEUploadEnabled } from 'services/getFrameKmsService';

const handleMessage = (ws: WebSocket, message: WebSocket.Data) => {
  if (Buffer.isBuffer(message)) {
    const messageString = message.toString();

    let parsedMessage;
    try {
      parsedMessage = JSON.parse(messageString);
    } catch (error) {
      console.error('Failed to parse message:', error);
      return;
    }

    const lteEnabled = getIsLTEUploadEnabled();

    switch (parsedMessage.type) {
      case 'getDashcamInfo':
        handleDashcamInfo(ws);
        break;
      case 'getDashcamData':
        if (lteEnabled) {
          handleLteUploadStatus(ws);
        } else {
          handleMetadataList(ws);
        }
        break;
      case 'getLatestImageMetadata':
        handleLatestImageMetadata(ws);
        break;
      case 'getMetadataList':
        handleMetadataList(ws);
        break;
      case 'getLteUploadStatus':
        handleLteUploadStatus(ws);
        break;
      default:
        console.log('Unknown message type:', parsedMessage.type);
    }
  } else {
    console.log('Received non-buffer message type');
  }
};

const handleConnection = (ws: WebSocket) => {
  console.log('Client connected');

  ws.on('message', (message: string) => {
    handleMessage(ws, message);
  });
  ws.on('close', () => console.log('Client disconnected'));
  ws.on('error', error => console.error('WebSocket error:', error));
};

let wss: WebSocket.Server | null = null;

export const createWebSocketServer = async (): Promise<void> => {
  return new Promise((resolve, reject) => {
    try {
      wss = new WebSocket.Server({ port: WS_PORT });
      wss.on('connection', handleConnection);
      console.log(`WebSocket server started on port ${WS_PORT}`);
      resolve();
    } catch (error) {
      console.error('Failed to start WebSocket server:', error);
      reject(error);
    }
  });
};

export const closeWebSocketServer = (): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (!wss) {
      resolve();
      return;
    }

    console.log('Closing WebSocket server...');
    wss.close(err => {
      if (err) {
        console.error('Error closing WebSocket server:', err);
        reject(err);
      } else {
        console.log('WebSocket server closed successfully');
        wss = null;
        resolve();
      }
    });
  });
};
