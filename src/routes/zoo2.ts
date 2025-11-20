import { Router } from 'express';
import { getUserPluginName } from 'services/pluginService';
import { getCurrentModels } from 'sqlite/modelZoo';

const router = Router();

router.get('/models', async (req, res) => {
  try {
    // Ignore User Plugin Classifier model
    const userPluginClassifierName = `${getUserPluginName().split('-')[0]}Classifier`;
    const models = await getCurrentModels([userPluginClassifierName]);
    res.json(models);
  } catch (error) {
    console.error(error);
    res.status(500).json({});
  }
});

export default router;
