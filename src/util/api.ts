import fetch, { Headers, RequestInit, Response } from 'node-fetch';
import FormData from 'form-data';
import { getAuthCookie } from 'services/getFrameKmsService';
import { BASE_URL, getAgent } from './lte';
import { gatewayFetch } from './gateway';

const MAX_RETRIES = 3;
const RETRY_DELAY = 300;

export const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));

/**
 * A wrapper around fetch that:
 * - Binds the request to the current wwan0 IP (via a custom HTTPS agent)
 * - Retrieves the session cookie and adds it to the headers
 * - Accepts all the regular Fetch API options
 * - Implements retry logic with delays on failure
 *
 * @param url The URL to fetch (relative to the HM base URL)
 * @param options Optional fetch RequestInit options
 * @param returnResponseForNon2XX Don't throw an error on failure responses (default: false)
 * @param maxRetries Maximum number of retries (default: 3)
 * @param retryDelay Delay between retries in milliseconds (default: 300)
 * @returns A promise that resolves with the fetch Response.
 */
export async function callHmApi(
  url: string,
  options?: RequestInit,
  returnResponseForNon2XX = false,
  maxRetries: number = MAX_RETRIES,
  retryDelay: number = RETRY_DELAY,
): Promise<Response> {
  let lastError: any;
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const cookie = await getAuthCookie();

      let headers: Record<string, string> = {};
      if (options?.headers) {
        if (
          typeof options.headers === 'object' &&
          !(options.headers instanceof Array)
        ) {
          headers = { ...options.headers };
        }
      }
      if (!headers.Cookie && !headers.cookie) {
        headers.Cookie = cookie;
      }
      console.log(`Headers: `, JSON.stringify(headers));

      const newOptions: RequestInit = {
        ...options,
        agent: getAgent(),
        headers,
      };

      const response = await fetch(`${BASE_URL}/api${url}`, newOptions);
      lastResponse = response;

      if (!response.ok) {
        const error = new Error(`HTTP error! status: ${response.status}`);
        (error as any).status = response.status;
        throw error;
      }
      return response;
    } catch (error: any) {
      console.error(
        `fetch attempt ${attempt + 1} failed for ${BASE_URL}/api${url}:`,
        error,
      );
      lastError = error;
      if (attempt < maxRetries) {
        const delay = retryDelay * Math.pow(2, attempt);
        console.log(`Retrying fetch in ${delay} ms...`);
        await sleep(delay);
      }
    }
  }

  if (returnResponseForNon2XX && lastResponse) {
    console.log(
      `Final response status: ${lastResponse.status}, statusText: ${lastResponse.statusText}`,
    );
    return lastResponse;
  }

  throw lastError;
}

export async function callHmApiWithGateway(
  url: string,
  options?: RequestInit,
  returnResponseForNon2XX = false,
  maxRetries: number = MAX_RETRIES,
  retryDelay: number = RETRY_DELAY,
): Promise<Response> {
  let lastError: any;
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const cookie = await getAuthCookie();

      let headers: Record<string, string> = {};
      if (options?.headers) {
        if (
          typeof options.headers === 'object' &&
          !(options.headers instanceof Array)
        ) {
          headers = { ...options.headers };
        }
      }
      if (!headers.Cookie && !headers.cookie) {
        headers.Cookie = cookie;
      }
      console.log(`Headers: `, JSON.stringify(headers));

      const newOptions: RequestInit = {
        ...options,
        agent: getAgent(),
        headers,
      };

      const response = await gatewayFetch(`${BASE_URL}/api${url}`, newOptions);
      lastResponse = response;

      if (!response.ok) {
        const error = new Error(`HTTP error! status: ${response.status}`);
        (error as any).status = response.status;
        throw error;
      }
      return response;
    } catch (error: any) {
      console.error(
        `fetch attempt ${attempt + 1} failed for ${BASE_URL}/api${url}:`,
        error,
      );
      lastError = error;
      if (attempt < maxRetries) {
        const delay = retryDelay * Math.pow(2, attempt);
        console.log(`Retrying fetch in ${delay} ms...`);
        await sleep(delay);
      }
    }
  }

  if (returnResponseForNon2XX && lastResponse) {
    console.log(
      `Final response status: ${lastResponse.status}, statusText: ${lastResponse.statusText}`,
    );
    return lastResponse;
  }

  throw lastError;
}

export const PROXY_URL = 'https://gateway.beemaps.com/';

export interface ProxyFetchResult {
  status: number;
  body: any;
}

/**
 * Routes any HTTP request through our Workers-based proxy.
 *
 * @param targetUrl       The real URL you want to hit.
 * @param targetMethod    Any valid HTTP method, e.g. "GET", "POST", etc.
 * @param body            A Buffer
 * @param targetHeaders   A plain object of { [headerName]: string }.
 */
export async function proxyFetch(
  targetUrl: string,
  targetMethod: string,
  body: Buffer,
  targetHeaders: Record<string, string> = {},
): Promise<ProxyFetchResult> {
  const proxyPayload = {
    url: targetUrl,
    method: targetMethod,
    body: body.toString('base64'),
    headers: targetHeaders,
  };
  const resp = await fetch(PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(proxyPayload),
  });

  if (!resp.ok) {
    return { status: resp.status, body: resp.statusText };
  }

  const data = await resp.json();
  return { status: resp.status, body: data };
}
