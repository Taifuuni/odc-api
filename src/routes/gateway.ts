import { assert } from 'console';
import { Router, Request, Response } from 'express';
import fetch, { Response as FetchResponse } from 'node-fetch';
import { isInternetHealthy } from 'util/lte';
import {
  gatewayFetch,
  getUptime,
  MAX_PENDING_REQUESTS,
  REQUEST_QUEUE_MAX_AGE_SECONDS,
  RESPONSE_QUEUE_MAX_AGE_SECONDS,
} from 'util/gateway';
import {
  addBandwidthUsed,
  clearBandwidth,
  bandwidthLimitExceeded,
  clearBandwidthIfEnoughTimePassed,
} from 'util/forward';
import {
  addResponse,
  deleteRequest,
  GatewayHttpResponseRow,
  listPendingRequests,
} from 'sqlite/gateway';
import { PROXY_URL } from 'util/api';

const router = Router();

// proxy will poll this to get jobs to do
router.get('/pending', async (req: Request, res: Response) => {
  try {
    const requestQueue = await listPendingRequests(
      REQUEST_QUEUE_MAX_AGE_SECONDS,
      getUptime(),
    );
    const queueLength = requestQueue.length;
    res.json({
      requestQueueLength: queueLength,
      requestQueue: requestQueue.map(req => ({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: req.body, // body is base64 encoded
        jobId: req.jobId,
      })),
    });
  } catch (error) {
    console.error('Error in /status:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// proxy will send its response here
router.post('/proxyResponse', async (req: Request, res: Response) => {
  try {
    const { status, statusText, headers, body, url, jobId } = req.body;
    if (!status || !statusText || !url || !jobId) {
      return res.status(400).json({ error: 'Invalid response format' });
    }

    const gatewayResponse: GatewayHttpResponseRow = {
      status,
      statusText,
      headers,
      body, // assumed to already be base64
      url,
      timestamp: getUptime(),
      jobId,
    };

    await addResponse(gatewayResponse);
    await deleteRequest(jobId);
    res.status(200).json({ message: 'Response added to queue' });
  } catch (error) {
    console.error('Error in /proxyResponse:', error);
    res.status(400).json({ error: 'Invalid response format' });
  }
});

interface ProxyPayload {
  url: string;
  method: string;
  headers: string;
  body?: string;
}

// forward request on behalf of another service e.g. mitmproxy
router.post('/forward', async (req: Request, res: Response) => {
  const { url, body, method, headers } = req.body;
  const skipCloudflare =
    headers?.['Bee-Proxy-Skip-Cloudflare'] === 'true' ||
    headers?.['Bee-Proxy-Skip-Cloudflare'] === true ||
    false;

  clearBandwidthIfEnoughTimePassed();

  if (!url || !method) {
    return res.status(400).json({
      status: 400,
      body: Buffer.from('url or method missing').toString('base64'),
    });
  }

  if (bandwidthLimitExceeded() && !skipCloudflare) {
    return res.status(429).json({
      status: 429,
      body: Buffer.from('bandwidth limit exceeded').toString('base64'),
    });
  }

  try {
    const proxyPayload: ProxyPayload = {
      url,
      method,
      headers,
    };

    if (body) {
      proxyPayload.body = body; // body is already base64 encoded

      if (!skipCloudflare) {
        addBandwidthUsed(body.length);
      }
    }

    let resp: FetchResponse;

    if (skipCloudflare) {
      resp = await fetch(url, {
        method: method,
        headers: headers,
        body: body ? Buffer.from(body, 'base64') : undefined,
      });
    } else {
      resp = await gatewayFetch(PROXY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proxyPayload),
      });
    }

    let responseBody = undefined;
    try {
      responseBody = (await resp.buffer()).toString('base64');
    } catch (e) {
      // pass
    }

    return res.json({
      status: resp.status,
      body: responseBody,
      headers: resp.headers,
    });
  } catch (e) {
    console.log('failed with', e);
    res.status(500).json({
      status: 500,
      body: Buffer.from('forward failed').toString('base64'),
    });
  }
});

export default router;
