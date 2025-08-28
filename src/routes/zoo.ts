import { exec } from 'child_process';
import { ZOO_PATH, ZOO_UPLOADED_PATH } from 'config';
import { Router } from 'express';
import path from 'path';
import { getCurrentModels } from 'sqlite/modelZoo';
import { getVersionFromZooHash } from 'util/zoo';

const router = Router();

router.get('/models', async (req, res) => {
  // TODO: disabled till App Zoo v2 support is in progress
  // We need to revisit the API and how it works with v2
  res.json([]);
  // try {
  //   const models = await getCurrentModels();

  //   for (const modelId in models) {
  //     const model = models[modelId];
  //     if (model.uploaded_hash) {
  //       model['uploaded_hash_version'] = await getVersionFromZooHash(
  //         path.join(
  //           ZOO_UPLOADED_PATH,
  //           modelId,
  //           `${model.uploaded_hash}-metadata.json`,
  //         ),
  //       );
  //     }
  //     if (model.current_hash) {
  //       model['current_hash_version'] = await getVersionFromZooHash(
  //         path.join(ZOO_PATH, modelId, `${model.current_hash}-metadata.json`),
  //       );
  //     }
  //   }
  //   res.json(models);
  // } catch (error) {
  //   console.error(error);
  //   res.status(500).json({});
  // }
});

router.get('/refresh', async (req, res) => {
  try {
    exec('systemctl restart model-zoo');
    res.json({
      output: 'done',
    });
  } catch (error) {
    res.json({
      error,
    });
  }
});

export default router;
