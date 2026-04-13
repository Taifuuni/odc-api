import { BEEKEEPER_PLUGIN } from 'config/bee';
import { Request, Response, Router } from 'express';
import { clearGnssAuth } from 'util/gnssAuth';
import { getConfig, setConfig } from 'sqlite/config';
import {
  disableAllPlugins,
  getPluginState,
  PluginState,
  setPluginState,
} from 'sqlite/plugins';
import { Instrumentation } from 'util/instrumentation';
import {
  USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY,
  WAS_BK_AUTO_ENABLED_CONFIG_KEY,
} from 'util/bkutils';
import { callHmApiWithGateway } from 'util/api';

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
      const wasBKAutoEnabled =
        (await getConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY)) ?? false;
      if (wasBKAutoEnabled) {
        await setConfig(USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY, true);
        Instrumentation.add({
          event: 'DashcamAutoBkDisabledByUser',
          message: JSON.stringify({
            message: 'Beekeeper plugin disabled by user',
          }),
        });
      }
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
    return;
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
    return;
  }
  await setConfig(PAUSE_PLUGIN_UPDATES_KEY, pausePluginUpdates === 'true');
  res.json({
    status: 'success',
    message: `Plugins are now ${pausePluginUpdates === 'true' ? 'paused' : 'unpaused'}`,
  });
});

const VALID_PLUGIN_NAME = /^[a-zA-Z0-9_-]+$/;
const VALID_KEY_NAME = /^[a-zA-Z0-9_-]+$/;

router.get('/secrets/:pluginName', async (req: Request, res: Response) => {
  const { pluginName } = req.params;

  if (!VALID_PLUGIN_NAME.test(pluginName)) {
    res.status(400).json({ error: 'Invalid pluginName' });
    return;
  }

  try {
    const response = await callHmApiWithGateway(
      `/plugins/${pluginName}/secrets`,
      { method: 'GET' },
      true,
    );

    if (!response.ok) {
      res.status(response.status).json({
        error: `Upstream API error: ${response.status}`,
      });
      return;
    }

    const data: any = await response.json();

    if (!data._id || !data.encrypted_secrets) {
      res.status(404).json({
        error: `Plugin '${pluginName}' has no encrypted secrets`,
      });
      return;
    }

    res.json({
      _id: data._id,
      encrypted_secrets: data.encrypted_secrets,
    });
  } catch (e) {
    console.log(`Error fetching secrets for plugin ${pluginName}:`, e);
    res
      .status(502)
      .json({ error: 'Failed to fetch plugin secrets from upstream' });
  }
});

router.get('/stopPlugins', async (req, res) => {
  try {
    await disableAllPlugins();
    res.send({
      done: true,
    });
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.post(
  '/video-events/:pluginName',
  async (req: Request, res: Response) => {
    const { pluginName } = req.params;

    if (!VALID_PLUGIN_NAME.test(pluginName)) {
      res.status(400).json({ error: 'Invalid pluginName' });
      return;
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object' });
      return;
    }

    try {
      const response = await callHmApiWithGateway(
        `/plugins/${pluginName}/video-events`,
        {
          method: 'POST',
          body: JSON.stringify(req.body),
          headers: { 'Content-Type': 'application/json' },
        },
        true,
      );

      let data: any;
      try {
        data = await response.json();
      } catch {
        data = { status: response.statusText || 'unknown' };
      }
      res.status(response.status).json(data);
    } catch (e) {
      console.log(`Error forwarding video-events for plugin ${pluginName}:`, e);
      res
        .status(502)
        .json({ error: 'Failed to forward video event to upstream' });
    }
  },
);

router.get(
  '/dataStore/:pluginName/:dataKey',
  async (req: Request, res: Response) => {
    const { pluginName, dataKey } = req.params;

    if (!VALID_PLUGIN_NAME.test(pluginName)) {
      res.status(400).json({ error: 'Invalid pluginName' });
      return;
    }

    if (!VALID_KEY_NAME.test(dataKey)) {
      res.status(400).json({ error: 'Invalid dataKey' });
      return;
    }

    try {
      const response = await callHmApiWithGateway(
        `/plugins/${pluginName}/dataStore/${dataKey}`,
        { method: 'GET' },
        true,
      );

      let data: unknown;
      try {
        data = await response.json();
      } catch {
        data = { status: response.statusText || 'unknown' };
      }
      return res.status(response.status).json(data);
    } catch (e) {
      console.log(`Error fetching data for plugin ${pluginName}:`, e);
      return res
        .status(502)
        .json({ error: 'Failed to fetch plugin data from upstream' });
    }
  },
);

export default router;
