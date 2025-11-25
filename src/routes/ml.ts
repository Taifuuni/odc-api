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
const ERROR_404 = 'is not yet deployed to this device';

/**
 * Get the current model information
 * @returns {Promise<Object>} Model information with name, version, and hash
 * @throws {Error} If model is not deployed or not found
 */
async function getCurrentModel(): Promise<{
  name: string;
  version: number;
  hash: string;
}> {
  const models = await getCurrentModels();
  if (!models || Object.keys(models).length === 0 || !models[MODEL_NAME]) {
    throw new Error(`Model '${MODEL_NAME}' ${ERROR_404}`);
  }

  return {
    name: MODEL_NAME,
    version: models[MODEL_NAME].current_version as number,
    hash: models[MODEL_NAME].current_hash as string,
  };
}

/**
 * GET /ml/{model_name}Classifier
 * @description
 * Retrieves the hash and version for the {model_name}Classifier model.
 *
 * @returns {Object} JSON object containing:
 *  - `name`: Model name (always "{model_name}Classifier")
 *  - `version`: Current version number
 *  - `hash`: MD5 hash of the model
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "name": "{model_name}Classifier",
 *   "version": 1,
 *   "hash": "78095b3e8ea1388adb4e5eba1575f8d6"
 * }
 *
 * @example
 * // Error response (404 Not Found):
 * {
 *   "error": "Model '{model_name}Classifier' is not yet deployed to this device"
 * }
 */
router.get(`/${MODEL_NAME}`, async (req: Request, res: Response) => {
  try {
    const model = await getCurrentModel();
    res.json(model);
  } catch (e: any) {
    if (e.message && e.message.includes(ERROR_404)) {
      return res.status(404).json({ error: e.message });
    }
    console.error(`GET /ml/${MODEL_NAME} error:`, e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /ml/classify
 * @description
 * Submits an inference request using a deployed model. Expects a JSON payload with model name
 * and array of observation IDs to classify.
 *
 * @param {Request} req - The HTTP request object
 * @param {Request.body} req.body - JSON payload
 * @param {string} req.body.model_name - Name of the deployed model (must be "{model_name}Classifier")
 * @param {number[]} req.body.inputs - Array of observation IDs to classify
 * @param {Response} res - The HTTP response object
 *
 * @returns {void} Responds with JSON containing classification results or error
 *
 * @example
 * // Request body:
 * {
 *   "model_name": "{model_name}Classifier",
 *   "inputs": [123, 456, 789]
 * }
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "status": "success",
 *   "model_name": "{model_name}Classifier",
 *   "version": 1,
 *   "results": {
 *     "123": { "class": "labelA", "confidence": 0.98, "output": [...] },
 *     "456": { "class": "labelB", "confidence": 0.87, "output": [...] },
 *     "789": { "class": "labelC", "confidence": 0.92, "output": [...] }
 *   }
 * }
 *
 * @example
 * // Error response (409 Conflict) - Classifier busy:
 * {
 *   "status": "error",
 *   "error": "busy"
 * }
 *
 * @example
 * // Error response (404 Not Found):
 * {
 *   "error": "Model '{model_name}Classifier' is not yet deployed to this device"
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Invalid payload:
 * {
 *   "status": "error",
 *   "error": "Invalid payload format."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Model not deployed:
 * {
 *   "status": "error",
 *   "error": "Model 'exampleModel' isn't deployed to device yet."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Inference service not ready:
 * {
 *   "status": "error",
 *   "error": "Inference service has not started yet, please wait"
 * }
 *
 * @example
 * // Error response (504 Gateway Timeout) - Request timed out:
 * {
 *   "status": "error",
 *   "error": "timeout"
 * }
 *
 * @example
 * // Error response (500 Internal Server Error) - Inference error:
 * {
 *   "status": "error",
 *   "error": "inference error"
 * }
 *
 * @behavior
 * 1. Checks if classifier is busy; returns 409 if true
 * 2. Validates payload format (model_name is string, inputs is array of numbers)
 * 3. Verifies model_name matches deployed model ("{model_name}Classifier")
 * 4. Checks Redis READY flag is 'True'; returns 400 if inference service not ready
 * 5. Pushes inference request to Redis input queue
 * 6. Waits for response on Redis output queue (timeout = inputs.length * 2 seconds)
 * 7. Returns classification results or timeout/error
 */
let classifierBusy = false;

router.post(
  '/classify',
  express.json(),
  async (req: Request, res: Response) => {
    if (classifierBusy) {
      return res.status(409).json({ status: 'error', error: 'busy' });
    }
    try {
      classifierBusy = true;
      const model_name = req.body.model_name;
      const inputs = req.body.inputs;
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

      const curr_model = await getCurrentModel();

      if (replyObj.status === 'success') {
        return res.json({
          status: 'success',
          model_name: replyObj.model_name,
          version: curr_model.version,
          results: replyObj.results,
        });
      } else {
        return res.status(500).json({
          status: 'error',
          error: replyObj.message || 'inference error',
        });
      }
    } catch (e: any) {
      if (e.message && e.message.includes(ERROR_404)) {
        return res.status(404).json({ error: e.message });
      }
      console.error('POST /ml/classify error:', e);
      res.status(500).json({ status: 'error', error: 'Internal server error' });
    } finally {
      classifierBusy = false;
    }
  },
);

export default router;
