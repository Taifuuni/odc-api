import { BEEKEEPER_PLUGIN } from 'config/bee';
import { Request, Response, Router } from 'express';
import { clearGnssAuth } from 'util/gnssAuth';
import { getConfig, setConfig } from 'sqlite/config';
import { getPluginState, PluginState, setPluginState } from 'sqlite/plugins';
import { Instrumentation } from 'util/instrumentation';

const router = Router();

export const PLUGINS_LOCKED_KEY = 'pluginsLocked';
export const PLUGIN_DEV_MODE_KEY = 'pluginDevMode';
export const PAUSE_PLUGIN_UPDATES_KEY = 'pausePluginUpdates';

const requirePluginsUnlocked = async (
  req: Request,
  res: Response,
  next: () => void,
) => {
  const pluginsLocked = await getConfig(PLUGINS_LOCKED_KEY);
  console.log(`Plugins locked: ${pluginsLocked}, request path: ${req.path}`);
  if (await getConfig(PLUGINS_LOCKED_KEY)) {
    res.status(403).json({
      status: 'error',
      message: 'Plugins are locked',
    });
    return;
  }
  next();
};

router.post(
  '/enablePlugin',
  requirePluginsUnlocked,
  async (req: Request, res: Response) => {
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
  },
);

router.post(
  '/disablePlugin',
  requirePluginsUnlocked,
  async (req: Request, res: Response) => {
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
  },
);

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

router.post('/setPluginLockState', async (req: Request, res: Response) => {
  const lockState = req.body.lockState;
  if (lockState !== true && lockState !== false) {
    res.status(400).json({
      status: 'error',
      message: 'Invalid lock state',
    });
    return;
  }

  await setConfig(PLUGINS_LOCKED_KEY, lockState);
  res.json({
    status: 'success',
    message: `Plugins are now ${lockState ? 'locked' : 'unlocked'}`,
  });
});

router.post('/setPluginDevMode', async (req: Request, res: Response) => {
  const devMode = req.body.devMode;
  if (devMode !== 'true' && devMode !== 'false') {
    res.status(400).json({
      status: 'error',
      message: 'Invalid dev mode state',
    });
  }
  await setConfig(PLUGIN_DEV_MODE_KEY, devMode === 'true');
  res.json({
    status: 'success',
    message: `Plugin devMode is now ${devMode}`,
  });
});

router.post('/setPausePluginUpdates', async (req: Request, res: Response) => {
  const pausePluginUpdates = req.body.pausePluginUpdates;
  if (pausePluginUpdates !== 'true' && pausePluginUpdates !== 'false') {
    res.status(400).json({
      status: 'error',
      message: 'Invalid pause plugins state',
    });
  }
  await setConfig(PAUSE_PLUGIN_UPDATES_KEY, pausePluginUpdates === 'true');
  res.json({
    status: 'success',
    message: `Plugins are now ${pausePluginUpdates === 'true' ? 'paused' : 'unpaused'}`,
  });
});

export default router;
