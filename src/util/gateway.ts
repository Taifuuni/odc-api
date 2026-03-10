import fetch, { Headers, RequestInit, Response } from 'node-fetch';
import * as os from 'os';
import { sleep } from 'util/api';
import { getUploadMode, isInternetHealthy } from './lte';
import { FrameKmUploadMode } from 'types/motionModel';

import {
  addRequest,
  getPendingRequestCount,
  requestExists,
  getResponse,
  deleteResponse,
  GatewayHttpRequestRow,
} from 'sqlite/gateway';

export const REQUEST_QUEUE_MAX_AGE_SECONDS = 30;
export const RESPONSE_QUEUE_MAX_AGE_SECONDS = 30;

export const MAX_PENDING_REQUESTS = 5;

export const getUptime = () => os.uptime();

let randomIdCounter = Math.floor(Math.random() * 1000000);
const getNextRandomId = () => {
  return randomIdCounter++;
};

export async function submitGatewayRequest(
  payload: any,
): Promise<{ jobId: number }> {
  const { method, url, headers, body, options } = payload;
  const jobId = getNextRandomId();

  const pendingCount = await getPendingRequestCount();
  if (pendingCount > MAX_PENDING_REQUESTS) {
    throw new Error('Too many pending requests');
  }

  const gatewayRequest: GatewayHttpRequestRow = {
    method,
    url,
    headers: JSON.stringify(headers),
    options: JSON.stringify(options || {}),
    jobId,
    body: body || null,
    timestamp: getUptime(),
  };

  await addRequest(gatewayRequest);
  return { jobId };
}

export async function deleteGatewayStatus(jobId: number): Promise<boolean> {
  if (!(await getResponse(jobId))) {
    return false;
  }
  await deleteResponse(jobId);
  return true;
}

export const gatewayFetch = async (
  url: string,
  options: RequestInit,
  waitTimeMs = 5000,
  numAttempts = 6,
): Promise<Response> => {
  // To test locally with wifi you will need to uncomment this
  if ((await getUploadMode()) !== FrameKmUploadMode.APP) {
    const headers = new Headers(options.headers || {});
    headers.set('Bee-Gateway-Sender', 'bee');
    options.headers = headers;
    return fetch(url, options);
  }

  // Fall back to proxy when in app mode

  console.log(`gatewayFetch: submitting request to ${url} to gateway...`);
  const { jobId } = await submitGatewayRequest({
    method: options.method || 'GET',
    url: url,
    ...options,
  });

  for (let i = 0; i < numAttempts; i++) {
    // poll the status for this job id
    const statusResponseData = await getResponse(jobId);

    if (!statusResponseData) {
      console.log('Job still pending, waiting 5s before retrying...');
      await sleep(waitTimeMs);
      continue;
    }

    let responseBody = undefined;
    if (statusResponseData.body) {
      responseBody = Buffer.from(statusResponseData.body, 'base64');
    }

    console.log(
      `gatewayFetch: response ${statusResponseData.status} for job id ${jobId}, url ${url}`,
    );

    // Clean up response after reading
    await deleteGatewayStatus(jobId);

    return new Response(responseBody, {
      status: statusResponseData.status,
      headers: JSON.parse(statusResponseData.headers),
    });
  }

  throw new Error('No response received after polling for job status');
};
