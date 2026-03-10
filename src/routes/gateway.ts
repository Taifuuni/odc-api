import { assert } from 'console';
import { Router, Request, Response, response } from 'express';
import fetch from 'node-fetch';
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
  addRequest,
  addResponse,
  cleanupOldResponses,
  deleteRequest,
  deleteResponse,
  GatewayHttpRequestRow,
  GatewayHttpResponseRow,
  getPendingRequestCount,
  getResponse,
  listPendingRequests,
  requestExists,
} from 'sqlite/gateway';
import { PROXY_URL } from 'util/api';

const router = Router();

let randomIdCounter = Math.floor(Math.random() * 1000000);
const getNextRandomId = () => {
  return randomIdCounter++;
};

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

// This will be called by mitmproxy and callHmApi. It will add the request to the queue
// The caller must then call /status to get the result of the queued request

// body should already be base64 encoded
// headers should be a JSON string
router.post('/submit', async (req: Request, res: Response) => {
  const jobId = getNextRandomId();

  try {
    const { method, url, headers, body, options } = req.body;
    if (!method || !url) {
      return res.status(400).json({ error: 'Invalid request format' });
    }

    const pendingCount = await getPendingRequestCount();
    if (pendingCount > MAX_PENDING_REQUESTS) {
      console.warn(
        `[Gateway] Rejecting /submit due to backpressure: ${pendingCount} pending requests`,
      );
      return res
        .status(429)
        .json({ error: 'Too many pending requests. Please try again later.' });
    }

    console.log('Received request to submit:');
    console.log(`Method: ${method}`);
    console.log(`URL: ${url}`);
    console.log(`Headers: ${headers}`);
    console.log(`Options: ${options}`);
    console.log(`Job ID: ${jobId}`);

    const gatewayRequest: GatewayHttpRequestRow = {
      method,
      url,
      headers: JSON.stringify(headers),
      options: JSON.stringify(options || {}),
      jobId,
      body: null,

      // use uptime as a timestamp
      timestamp: getUptime(),
    };

    if (body) {
      gatewayRequest.body = body;
    }

    console.log('Adding request to queue with jobId:', jobId);
    await addRequest(gatewayRequest);
  } catch (error) {
    console.error('Error in /submit:', error);
    return res.status(500).json({ error: 'Unknown error' });
  }

  res.status(200).json({ message: 'Request added to queue', jobId });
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

// callhmapi will poll this after submitting a request to get the status of the job
router.get('/status/:jobId', async (req: Request, res: Response) => {
  const jobId = parseInt(req.params.jobId, 10);
  if (isNaN(jobId)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }

  const jobIdExists = await requestExists(jobId);
  const response = await getResponse(jobId);
  if (!jobIdExists && !response) {
    return res.status(404).json({ error: 'Job not found' });
  }
  if (jobIdExists && !response) {
    return res.status(202).json({ message: 'Job is still processing' });
  }

  // Typescript weirdness, should never happen
  if (!response) {
    return res.status(500).json({ error: 'expected response' });
  }

  return res.status(200).json({
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    body: response.body, // body is base64 encoded
    url: response.url,
  });
});

// callhmapi will delete the job from the response map after reading it
router.delete('/status/:jobId', async (req: Request, res: Response) => {
  const jobId = parseInt(req.params.jobId, 10);
  if (isNaN(jobId)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }

  if (!(await getResponse(jobId))) {
    return res.status(404).json({ error: 'Job not found' });
  }

  await deleteResponse(jobId);
  res.status(200).json({ message: 'Job deleted successfully' });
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

  if (!url || !method) {
    return res.status(400).json({
      status: 400,
      body: Buffer.from('url or method missing').toString('base64'),
    });
  }

  clearBandwidthIfEnoughTimePassed();

  if (bandwidthLimitExceeded()) {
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
      addBandwidthUsed(body.length);
    }

    const resp = await gatewayFetch(PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proxyPayload),
    });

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
