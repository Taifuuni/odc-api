import { IService } from '../types';
import { callHmApi } from '../util/api';
import { uploadFilesOnDemand, UploadRequest } from '../util/fileUpload';

export enum LogRequestMode {
  NEWEST = 'newest',
  ALL = 'all',
}

export enum LogRequestStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILURE = 'FAILURE',
}

export interface InterfaceLogRequest {
  _id?: string;
  createdAt: Date;
  updatedAt: Date;
  user: string;
  logs: string[];
  databases: string[];
  mode: LogRequestMode;
  status: LogRequestStatus;
  debug?: string;
}

interface PendingLogRequestsResponse {
  message: string;
  logRequests: InterfaceLogRequest[];
  count: number;
}

export const CheckForLogRequestsService: IService = {
  execute: async () => {
    try {
      console.log('Checking for pending log requests from HM API...');

      const response = await callHmApi('/companion/logRequest/pending', {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        console.error(
          `Failed to fetch pending log requests: ${response.status} ${response.statusText}`,
        );
        return;
      }

      const jsonData: any = await response.json();
      const data: PendingLogRequestsResponse =
        jsonData as PendingLogRequestsResponse;
      console.log('Pending log requests:', data);
      console.log(`Found ${data.count} pending log requests`);

      if (data.count === 0) {
        console.log('No pending log requests to process');
        return;
      }

      for (const logRequest of data.logRequests) {
        await processLogRequest(logRequest);
      }
    } catch (error) {
      console.error('Error in CheckForLogRequestsService:', error);
    }
  },
  interval: 5 * 60 * 1000, // 5 minutes in milliseconds
};

async function processLogRequest(
  logRequest: InterfaceLogRequest,
): Promise<void> {
  console.log(`Processing log request ID: ${logRequest._id}`);

  try {
    const uploadRequest: UploadRequest = {
      mode: logRequest.mode === LogRequestMode.NEWEST ? 'newest' : 'all',
    };

    if (logRequest.logs && logRequest.logs.length > 0) {
      uploadRequest.logs = logRequest.logs;
    }

    if (logRequest.databases && logRequest.databases.length > 0) {
      uploadRequest.databases = logRequest.databases;
    }

    if (!uploadRequest.logs && !uploadRequest.databases) {
      await updateLogRequestStatus(
        logRequest._id!,
        LogRequestStatus.FAILURE,
        'No logs or databases specified in request',
      );
      return;
    }

    console.log(`Uploading files for log request:`, {
      logs: uploadRequest.logs,
      databases: uploadRequest.databases,
      mode: uploadRequest.mode,
    });

    const result = await uploadFilesOnDemand(uploadRequest);

    if (result.success) {
      console.log(
        `Successfully uploaded files for log request ${logRequest._id}`,
      );
      console.log(`Uploaded files: ${result.uploaded.join(', ')}`);

      await updateLogRequestStatus(logRequest._id!, LogRequestStatus.SUCCESS);
    } else {
      console.error(
        `Failed to upload some files for log request ${logRequest._id}`,
      );
      console.error(`Failed files: ${result.failed.join(', ')}`);
      console.error(`Errors: ${result.errors.join('; ')}`);

      const debugMessage = `Upload failed. Failed files: ${result.failed.join(', ')}. Errors: ${result.errors.join('; ')}`;
      await updateLogRequestStatus(
        logRequest._id!,
        LogRequestStatus.FAILURE,
        debugMessage,
      );
    }
  } catch (error) {
    console.error(`Error processing log request ${logRequest._id}:`, error);

    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error occurred';
    await updateLogRequestStatus(
      logRequest._id!,
      LogRequestStatus.FAILURE,
      errorMessage,
    );
  }
}

async function updateLogRequestStatus(
  logRequestId: string,
  status: LogRequestStatus,
  debug?: string,
): Promise<void> {
  try {
    const updateData: {
      requestId: string;
      status: LogRequestStatus;
      debug?: string;
    } = { requestId: logRequestId, status };
    if (debug) {
      updateData.debug = debug;
    }

    const response = await callHmApi(`/companion/logRequest/updateStatus`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updateData),
    });

    if (response.ok) {
      console.log(
        `Updated log request ${logRequestId} status to ${status}`,
        response,
      );
    } else {
      console.error(
        `Failed to update log request ${logRequestId} status: ${status}`,
        response,
      );
    }
  } catch (error) {
    console.error(`Error updating log request ${logRequestId} status:`, error);
  }
}
