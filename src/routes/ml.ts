import express, { Request, Response } from 'express';
import { getUserPluginName } from 'services/pluginService';
import { getCurrentModels } from 'sqlite/modelZoo';
import {
  getValueFromRedis,
  RedisExternalModelKeys,
  lpushToQueue,
  brpopFromQueue,
} from 'util/redis';

const router = express.Router();
const MODEL_NAME = `${getUserPluginName().split('-')[0]}Classifier`;

router.get(`/${MODEL_NAME}`, async (req: Request, res: Response) => {
  try {
    const models = await getCurrentModels();
    if (!models || Object.keys(models).length === 0 || !models[MODEL_NAME]) {
      return res.status(404).json({
        error: `Model '${MODEL_NAME}' is not yet deployed to this device`,
      });
    }

    res.json({
      name: MODEL_NAME,
      version: models[MODEL_NAME].current_version,
      hash: models[MODEL_NAME].current_hash,
    });
  } catch (e: any) {
    console.error(`GET /ml/models/${req.params.model_name} error:`, e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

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

      if (model_name !== MODEL_NAME) {
        classifierBusy = false;
        return res.status(400).json({
          status: 'error',
          error: `Model '${model_name}' isn't deployed to device yet.`,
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
          version: replyObj.version,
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
