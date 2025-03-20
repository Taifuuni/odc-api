import os from 'os';
import https from 'https';
import fetch, { RequestInit, Response, HeadersInit } from 'node-fetch';
import { getAuthCookie } from 'services/getFrameKmsService';
import { BASE_URL, getAgent, getIPAddressForLTE } from './lte';

const MAX_RETRIES = 3;
const RETRY_DELAY = 300;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * A wrapper around fetch that:
 * - Binds the request to the current wwan0 IP (via a custom HTTPS agent)
 * - Retrieves the session cookie and adds it to the headers
 * - Accepts all the regular Fetch API options
 * - Implements retry logic with delays on failure
 *
 * @param url The URL to fetch (relative to the HM base URL)
 * @param options Optional fetch RequestInit options
 * @param maxRetries Maximum number of retries (default: 3)
 * @param retryDelay Delay between retries in milliseconds (default: 300)
 * @returns A promise that resolves with the fetch Response.
 */
export async function callHmApi(
  url: string,
  options?: RequestInit,
  maxRetries: number = MAX_RETRIES,
  retryDelay: number = RETRY_DELAY,
): Promise<Response> {
  let lastError: any;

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

      const newOptions: RequestInit = {
        ...options,
        agent: getAgent(),
        headers,
      };

      const response = await fetch(`${BASE_URL}/api${url}`, newOptions);

      if (!response.ok) {
        const error = new Error(`HTTP error! status: ${response.status}`);
        (error as any).status = response.status;
        throw error;
      }
      return response;
    } catch (error: any) {
      console.error(`fetch attempt ${attempt + 1} failed for ${BASE_URL}/api${url}:`, error);
      lastError = error;
      if (attempt < MAX_RETRIES) {
        const delay = RETRY_DELAY * Math.pow(2, attempt);
        console.log(`Retrying fetch in ${delay} ms...`);
        await sleep(delay);
      }
    }
  }

  throw lastError;
}
