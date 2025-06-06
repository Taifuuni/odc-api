import express, { Request, Response } from 'express';
import fs, {
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
} from 'fs';
import path from 'path';
import { exec } from 'child_process';

import {
  getAllModels,
  getModelByName,
  insertModel,
  deleteModel,
} from 'sqlite/externalModels';
import {
  getValueFromRedis,
  setValueOnRedis,
  RedisExternalModelKeys,
  lpushToQueue,
  brpopFromQueue,
} from 'util/redis';

const router = express.Router();
const EXTERNAL_MODELS_DIR = '/data/external_models';

router.get('/models', async (_req: Request, res: Response) => {
  try {
    const rows = await getAllModels();
    res.json(rows);
  } catch (e: any) {
    console.error('GET /ml/models error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/models/:model_name', async (req: Request, res: Response) => {
  try {
    const modelName = req.params.model_name;
    const row = await getModelByName(modelName);
    if (!row) {
      return res.status(404).json({ error: `Model '${modelName}' not found` });
    }
    res.json({ status: row.status, error: row.error });
  } catch (e: any) {
    console.error(`GET /ml/models/${req.params.model_name} error:`, e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/** ────────────────────────────────────────────────────────────
 * POST /ml/models/deploy
 *
 *    Uses Busboy for multipart/form-data.
 *    Expects fields:
 *      - model_name (string)
 *      - image_size (integer)
 *      - classes (JSON-encoded array of strings)
 *      - weights (file)  → (binary blob)
 *
 *    Steps:
 *      ☑ If an existing record is in 'deployed' or 'deploying', return 409.
 *      ☑ Save the uploaded blob as /data/external_models/{model_name}.blob
 *      ☑ Insert into SQLite with status='deploying'
 *      ☑ Set REDIS_KEY_READY = 'False'
 *      ☑ Restart map-ai (once Map AI properly booted, it will set status='deployed' + REDIS_KEY_READY = 'True')
 *      ☑ Respond { status: 'deploying', error: '' }
 * ────────────────────────────────────────────────────────────
 */
router.post('/models/deploy', (req: Request, res: Response) => {
  let modelName: string | null = null;
  let imageSize: number | null = null;
  let classesArr: string[] | null = null;
  let blobBufferPath: string | null = null;
  let blobWriteStream: ReturnType<typeof createWriteStream> | null = null;
  let fileSaved = false;
  let fieldsReceived = false;
  let finalized = false;
  let errorSent = false;

  try {
    if (!existsSync(EXTERNAL_MODELS_DIR)) {
      mkdirSync(EXTERNAL_MODELS_DIR, { recursive: true });
    }
  } catch (mkdirErr) {
    console.error('Could not create models directory:', mkdirErr);
    return res
      .status(500)
      .json({ error: 'Server cannot create model directory' });
  }

  req.pipe((req as any).busboy);

  (req as any).busboy.on('field', (fieldname: string, val: string) => {
    if (errorSent) {
      return;
    }

    if (fieldname === 'model_name') {
      modelName = val.trim();
      if (!modelName) {
        errorSent = true;
        return res.status(400).json({ error: 'model_name cannot be empty' });
      }
    } else if (fieldname === 'image_size') {
      const parsed = parseInt(val, 10);
      if (isNaN(parsed) || parsed <= 0) {
        errorSent = true;
        return res
          .status(400)
          .json({ error: 'image_size must be a positive integer' });
      }
      imageSize = parsed;
    } else if (fieldname === 'classes') {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(val);
      } catch {
        errorSent = true;
        return res.status(400).json({ error: 'classes must be valid JSON' });
      }

      if (!Array.isArray(parsedJson) || parsedJson.length === 0) {
        errorSent = true;
        return res
          .status(400)
          .json({ error: 'classes must be a non-empty array of strings' });
      }

      const allStrings = (parsedJson as any[]).every(
        c => typeof c === 'string',
      );
      if (!allStrings) {
        errorSent = true;
        return res
          .status(400)
          .json({ error: 'classes array must contain only strings' });
      }

      classesArr = parsedJson as string[];
    }

    if (
      !errorSent &&
      modelName !== null &&
      imageSize !== null &&
      classesArr !== null
    ) {
      fieldsReceived = true;
      attemptFinalize();
    }
  });

  (req as any).busboy.on(
    'file',
    (_fieldname: string, fileStream: NodeJS.ReadableStream, _fileInfo: any) => {
      if (errorSent) {
        fileStream.resume();
        return;
      }

      blobBufferPath = path.join(EXTERNAL_MODELS_DIR, `${modelName}_temp.blob`);

      try {
        if (blobBufferPath && existsSync(blobBufferPath)) {
          rmSync(blobBufferPath);
        }
      } catch {
        // ignore
      }

      blobWriteStream = createWriteStream(blobBufferPath!);
      fileStream.pipe(blobWriteStream);

      blobWriteStream.on('close', () => {
        fileSaved = true;
        attemptFinalize();
      });

      blobWriteStream.on('error', err => {
        if (!finalized && !errorSent) {
          errorSent = true;
          finalized = true;
          console.error('Error writing blob file:', err);
          return res
            .status(500)
            .json({ error: 'Failed to save uploaded model blob' });
        }
      });
    },
  );

  (req as any).busboy.on('finish', () => {
    attemptFinalize();
  });

  async function attemptFinalize() {
    if (finalized || errorSent) return;
    if (!fieldsReceived || !fileSaved) return;

    finalized = true;

    if (!modelName || imageSize === null || !classesArr || !blobBufferPath) {
      return res
        .status(400)
        .json({ error: 'Missing required fields or file.' });
    }

    try {
      const existing = await getModelByName(modelName);
      if (
        existing &&
        (existing.status === 'deployed' || existing.status === 'deploying')
      ) {
        try {
          if (existsSync(blobBufferPath)) {
            rmSync(blobBufferPath);
          }
        } catch {
          // ignore
        }
        return res.status(409).json({
          status: 'error',
          error: 'Model already deployed. Undeploy it first.',
        });
      }

      renameSync(
        blobBufferPath,
        path.join(EXTERNAL_MODELS_DIR, `${modelName}.blob`),
      );
      await insertModel(modelName, imageSize, classesArr, 'deploying', '');
      await setValueOnRedis(RedisExternalModelKeys.REDIS_KEY_READY, 'False');
      exec('systemctl restart map-ai');

      return res.json({ status: 'deploying', error: '' });
    } catch (err) {
      console.error('Error in deploy-finalize:', err);

      try {
        if (existsSync(blobBufferPath)) {
          rmSync(blobBufferPath);
        }
      } catch {
        // ignore
      }

      return res
        .status(500)
        .json({ status: 'error', error: 'Internal server error' });
    }
  }
});

router.post(
  '/models/undeploy/:model_name',
  async (req: Request, res: Response) => {
    try {
      const modelName = req.params.model_name;
      const existing = await getModelByName(modelName);
      if (!existing) {
        return res
          .status(404)
          .json({ status: 'error', error: `Model '${modelName}' not found` });
      }

      const blobPath = path.join(EXTERNAL_MODELS_DIR, `${modelName}.blob`);
      try {
        if (fs.existsSync(blobPath)) {
          fs.unlinkSync(blobPath);
        }
      } catch (fsErr) {
        console.warn(`Failed to delete blob for ${modelName}: ${fsErr}`);
      }
      await deleteModel(modelName);

      // Successfully undeployed
      res.json({ status: 'undeployed', error: '' });
    } catch (e: any) {
      console.error(
        `POST /ml/models/${req.params.model_name}/undeploy error:`,
        e,
      );
      res.status(500).json({ status: 'error', error: 'Internal server error' });
    }
  },
);

// ==========================
// POST /ml/classify
//    Body JSON:
//      {
//        model_name: string,
//        inputs: [ array of observation IDs (numbers) ]
//      }
//
//    → Steps:
//      A) If busy flag is set → return 409 { status: 'error', error: 'busy' }
//      B) Set busy flag
//      C) Check model exists & status==='deployed'; else → clear busy + return error
//      D) Check REDIS_KEY_READY === 'true'; else → clear busy + return error
//      E) Push inference request onto EXTERNAL_MODEL_INPUT_QUEUE
//      F) Wait (BRPOP) on EXTERNAL_MODEL_OUTPUT_QUEUE with timeout = inputs.length * 2 seconds
//      G) Once reply arrives or timeout, clear busy, return the results or timeout error
// ==========================
let classifierBusy = false;

router.post(
  '/classify',
  express.json(),
  async (req: Request, res: Response) => {
    if (classifierBusy) {
      return res.status(409).json({ status: 'error', error: 'busy' });
    }
    classifierBusy = true;
    try {
      const model_name = req.body.model_name;
      let inputs = req.body.inputs;
      try {
        inputs = JSON.parse(inputs);
      } catch {
        // ignore
      }
      if (typeof model_name !== 'string' || !Array.isArray(inputs)) {
        return res
          .status(400)
          .json({ status: 'error', error: 'Invalid payload format.' });
      }
      if (!inputs.every((id: any) => typeof id === 'number')) {
        return res
          .status(400)
          .json({ status: 'error', error: 'inputs must be array of numbers.' });
      }

      const row = await getModelByName(model_name);
      if (!row || row.status !== 'deployed') {
        classifierBusy = false;
        return res.status(400).json({
          status: 'error',
          error: `Model '${model_name}' is ${row?.status === 'deploying' ? 'deploying' : 'not deployed yet'}`,
        });
      }

      const readyVal = await getValueFromRedis(
        RedisExternalModelKeys.REDIS_KEY_READY,
      );
      if (readyVal !== 'True') {
        classifierBusy = false;
        return res.status(400).json({
          status: 'error',
          error: 'Inference service has not started yet, please wait',
        });
      }

      const payload = {
        model_name,
        inputs,
      };
      await lpushToQueue(
        RedisExternalModelKeys.REDIS_KEY_INPUT_QUEUE,
        JSON.stringify(payload),
      );

      const timeoutSeconds = inputs.length * 2;
      const result = await brpopFromQueue(
        RedisExternalModelKeys.REDIS_KEY_OUTPUT_QUEUE,
        timeoutSeconds,
      );

      classifierBusy = false;

      if (!result) {
        return res.status(504).json({ status: 'error', error: 'timeout' });
      }

      const raw = result[1] as string;
      let replyObj: any;
      try {
        replyObj = JSON.parse(raw);
      } catch (jsonErr) {
        return res
          .status(500)
          .json({ status: 'error', error: 'invalid JSON in reply' });
      }

      if (replyObj.status === 'success') {
        return res.json({
          status: 'success',
          model_name: replyObj.model_name,
          results: replyObj.results,
        });
      } else {
        return res.status(500).json({
          status: 'error',
          error: replyObj.message || 'inference error',
        });
      }
    } catch (e: any) {
      console.error('POST /ml/classify error:', e);
      classifierBusy = false;
      res.status(500).json({ status: 'error', error: 'Internal server error' });
    }
  },
);

export default router;
