import fetch, { Headers, RequestInit, Response } from 'node-fetch';
import * as os from 'os';
import { sleep } from 'util/api';
import { getUploadMode, isInternetHealthy } from './lte';
import { FrameKmUploadMode } from 'types/motionModel';

export const PROXY_URL_SUBMIT = 'http://127.0.0.1:5000/api/1/gateway/submit';
export const PROXY_URL_STATUS = 'http://127.0.0.1:5000/api/1/gateway/status/';

export const REQUEST_QUEUE_MAX_AGE_SECONDS = 30;
export const RESPONSE_QUEUE_MAX_AGE_SECONDS = 30;

export const MAX_PENDING_REQUESTS = 5;

export const getUptime = () => os.uptime();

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

  const gatewaySubmitOptions = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: options.method || 'GET',
      url: url,
      ...options,
    }),
  };
  console.log(`gatwayFetch: submitting request to ${url} to gateway...`);
  const gatewaySubmitResponse = await fetch(
    PROXY_URL_SUBMIT,
    gatewaySubmitOptions,
  );

  if (!gatewaySubmitResponse.ok) {
    throw new Error(
      `Gateway submit failed with status ${gatewaySubmitResponse.status}`,
    );
  }

  const submitResponseData = (await gatewaySubmitResponse.json()) as {
    jobId: number;
  };

  for (let i = 0; i < numAttempts; i++) {
    // poll the status for this job id
    const statusResponse = await fetch(
      PROXY_URL_STATUS + submitResponseData.jobId,
      {
        method: 'GET',
      },
    );

    if (statusResponse.status === 202) {
      console.log('Job still pending, waiting 5s before retrying...');
      await sleep(waitTimeMs);
      continue;
    }

    if (!statusResponse.ok) {
      throw new Error(
        `Gateway status check failed with status ${statusResponse.status}`,
      );
    }

    const statusResponseData = (await statusResponse.json()) as {
      status: number;
      body?: string;
      headers: string;
    };

    let responseBody = undefined;
    if (statusResponseData.body) {
      responseBody = Buffer.from(statusResponseData.body, 'base64');
    }

    console.log(
      `gatwayFetch: response ${statusResponseData.status} for job id ${submitResponseData.jobId}, url ${url}`,
    );
    return new Response(responseBody, {
      status: statusResponseData.status,
      headers: JSON.parse(statusResponseData.headers),
    });
  }

  throw new Error('No response received after polling for job status');
};
