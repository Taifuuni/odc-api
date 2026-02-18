import { Request, Response, Router } from 'express';
import console from 'console';
import cp from 'child_process';
import fs from 'fs';
import path, { join } from 'path';
import util from 'util';
import { readdirSync, statSync, existsSync, rmSync, writeFileSync } from 'fs';
import { DATA_CACHE_MARKER, DATA_CACHE_PATH } from '../config';
import { execSync } from 'child_process';
import { CacheListItem, parseCacheFilename } from 'util/cache';
import { opendir } from 'fs/promises';
import { setConfig } from 'sqlite/config';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const cpExec = util.promisify(cp.exec);
const SAVE_DEPTH_TO_CACHE_KEY = 'saveDepthToCache';

const router = Router();

router.get('/enable', async (req: Request, res: Response) => {
  try {
    writeFileSync(DATA_CACHE_MARKER, '');
    execSync('systemctl stop map-ai');
    execSync('systemctl stop redis-handler');
    execSync('systemctl stop hivemapper-data-logger');
    execSync('systemctl stop redis');
    execSync('systemctl start redis');
    execSync('systemctl start hivemapper-data-logger');
    execSync('systemctl start redis-handler');
    execSync('systemctl start map-ai');
    res.json({
      cache: true,
    });
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/disable', async (req: Request, res: Response) => {
  try {
    if (existsSync(DATA_CACHE_MARKER)) {
      rmSync(DATA_CACHE_MARKER);
    }
    execSync('systemctl stop map-ai');
    execSync('systemctl stop redis-handler');
    execSync('systemctl stop hivemapper-data-logger');
    execSync('systemctl stop redis');
    execSync('systemctl start redis');
    execSync('systemctl start hivemapper-data-logger');
    execSync('systemctl start redis-handler');
    execSync('systemctl start map-ai');
    res.json({
      cache: false,
    });
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/purge', async (req: Request, res: Response) => {
  try {
    rmSync(DATA_CACHE_PATH, { recursive: true, force: true });
    res.json({
      message: 'Cache purged successfully',
    });
  } catch (error: unknown) {
    console.error('Error purging cache:', error);
    res.status(500).json({ error: 'Failed to purge cache' });
  }
});

router.get('/status', async (req: Request, res: Response) => {
  try {
    const cacheEnabled = existsSync(DATA_CACHE_MARKER);
    // read the size of cache directory
    let cacheSize = 0;
    let samples = 0;
    if (cacheEnabled && existsSync(DATA_CACHE_PATH)) {
      const files = readdirSync(DATA_CACHE_PATH);
      for (const file of files) {
        const filePath = `${DATA_CACHE_PATH}/${file}`;
        cacheSize += statSync(filePath).size;
      }
      samples = files.length;
    }

    res.json({
      cache: cacheEnabled,
      size: `${Number(cacheSize / (1024 * 1024)).toFixed(2)} MB`,
      samples,
    });
  } catch (error: unknown) {
    console.error('Error fetching cache status:', error);
    res.status(500).json({ error: 'Failed to fetch cache status' });
  }
});

router.get('/list', async (req: Request, res: Response) => {
  try {
    const sinceParam = req.query.since as string;
    const untilParam = req.query.until as string;

    const since = sinceParam ? parseInt(sinceParam, 10) : undefined;
    const until = untilParam ? parseInt(untilParam, 10) : undefined;

    const out: string[] = [];

    const dir = await opendir(DATA_CACHE_PATH);
    try {
      for await (const ent of dir) {
        if (!ent.isFile()) continue;
        const name = ent.name;

        const timestamp = Number(name.split('_')[0]);
        if (isNaN(timestamp)) continue;

        if (since !== undefined && timestamp < since) continue;
        if (until !== undefined && timestamp > until) continue;

        out.push(name);
      }
    } finally {
      await dir.close().catch(() => {});
    }

    out.sort();
    return res.json(out);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// TODO move
const VALID_AWS_REGIONS = new Set([
  'us-east-1',
  'us-east-2',
  'us-west-1',
  'us-west-2',
  'af-south-1',
  'ap-east-1',
  'ap-south-2',
  'ap-southeast-3',
  'ap-southeast-5',
  'ap-southeast-4',
  'ap-south-1',
  'ap-southeast-6',
  'ap-northeast-3',
  'ap-northeast-2',
  'ap-southeast-1',
  'ap-southeast-2',
  'ap-east-2',
  'ap-southeast-7',
  'ap-northeast-1',
  'ca-central-1',
  'ca-west-1',
  'eu-central-1',
  'eu-west-1',
  'eu-west-2',
  'eu-south-1',
  'eu-west-3',
  'eu-south-2',
  'eu-north-1',
  'eu-central-2',
  'il-central-1',
  'mx-central-1',
  'me-south-1',
  'me-central-1',
  'sa-east-1',
]);

async function uploadFile(
  client: S3Client,
  filePath: string,
  bucket: string,
  fname: string,
  prefix: string,
  contentType: string,
) {
  const body = fs.createReadStream(filePath);
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: join(prefix, fname),
      Body: body,
      ContentType: contentType,
    }),
  );
  console.log('Uploaded successfully!');
}

router.post('/uploadS3/:handle', async (req: Request, res: Response) => {
  // todo probably use a library instead of curl to avoid user input
  try {
    // quick sanitize, todo make better/use container env-var
    const secret = String(req.headers.authorization).trim().split(' ')[0];
    // quick sanitize, todo make better/use container env-var
    const key = String(req.query.key).trim().split(' ')[0];
    if (!secret || !key) {
      res.status(400).json({ error: 'Missing secret or key' });
      return;
    }

    const prefix = String(req.query.prefix).trim().split(' ')[0];

    // quick sanitize, todo make better/use container env-var
    const region = String(req.query.region).trim().split(' ')[0];
    if (!VALID_AWS_REGIONS.has(region)) {
      res.status(400).json({ error: 'Missing valid AWS Region: ${region}' });
      return;
    }

    // quick sanitize, todo make better/use container env-var
    const bucket = String(req.query.bucket).trim().split(' ')[0];
    if (!bucket) {
      res.status(400).json({ error: 'Missing bucket' });
      return;
    }
    // quick sanitize, todo make better
    const fname = String(req.params.handle).trim().split(' ')[0];
    const filePath = path.join(DATA_CACHE_PATH, fname);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: `Not found: ${fname}` });
      return;
    }

    let contentType = 'binary/octet-stream';
    if (fname.endsWith('.jpg') || fname.endsWith('.jpeg')) {
      contentType = 'image/jpeg';
    } else if (fname.endsWith('.png')) {
      contentType = 'image/png';
    } else if (fname.endsWith('.json')) {
      contentType = 'application/json';
    }

    console.log('region: ', region);
    console.log('key', key);
    // console.log('secret', secret);
    console.log('bucket', bucket);
    console.log('fname', fname);
    const client = new S3Client({
      region: region,
      endpoint: `https://s3.${region}.amazonaws.com`,
      credentials: {
        accessKeyId: key,
        secretAccessKey: secret,
      },
    });
    await uploadFile(client, filePath, bucket, fname, prefix, contentType);
    client.destroy();
    return res.json({ success: true, message: 'File uploaded successfully' });
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

router.post('/enableDepthFlag', async (req, res) => {
  try {
    await setConfig(SAVE_DEPTH_TO_CACHE_KEY, true);
    execSync('systemctl restart map-ai');
    res.status(200).json({
      success: true,
    });
  } catch (error: unknown) {
    res.status(500).json({ error });
  }
});

router.post('/disableDepthFlag', async (req, res) => {
  try {
    await setConfig(SAVE_DEPTH_TO_CACHE_KEY, false);
    execSync('systemctl restart map-ai');
    res.status(200).json({
      success: true,
    });
  } catch (error: unknown) {
    res.status(500).json({ error });
  }
});

export default router;
