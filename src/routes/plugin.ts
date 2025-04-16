import { BEEKEEPER_PLUGIN } from 'config/bee';
import { Request, Response, Router } from 'express';
import { clearGnssAuth } from 'services/gnssAuth';
import { getPluginState, PluginState, setPluginState } from 'sqlite/plugins';
import { Instrumentation } from 'util/instrumentation';

const router = Router();

router.post('/enablePlugin', async (req: Request, res: Response) => {
  const plugin = req.body.plugin;
  const result = await setPluginState(plugin, PluginState.ENABLED);
  if (plugin === BEEKEEPER_PLUGIN) {
    Instrumentation.add({
      event: 'DashcamBKPluginStatus',
      message: JSON.stringify({
        state: PluginState.ENABLED,
      }),
    });
  }
  res.json({
    status: result ? 'success' : 'error',
  });
});

router.post('/disablePlugin', async (req: Request, res: Response) => {
  const plugin = req.body.plugin;
  const result = await setPluginState(plugin, PluginState.DISABLED);
  if (plugin === BEEKEEPER_PLUGIN) {
    await clearGnssAuth();
    Instrumentation.add({
      event: 'DashcamBKPluginStatus',
      message: JSON.stringify({
        state: PluginState.DISABLED,
      }),
    });
  }
  res.json({
    status: result ? 'success' : 'error',
  });
});

router.get('/getPluginState/:plugin', async (req: Request, res: Response) => {
  const plugin = req.params.plugin;
  const state = await getPluginState(plugin);

  if (!state) {
    res.status(400).json({
      status: 'error',
      message: 'Plugin not found',
    });
    return;
  }

  res.json({
    name: plugin,
    state: state,
  });
});

export default router;
