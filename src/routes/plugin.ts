import { Request, Response, Router } from "express";
import { PluginState, setPluginState,  } from "sqlite/plugins";

const router = Router();

router.post('/enablePlugin', async (req: Request, res: Response) => {
  const plugin  =  req.body.plugin;
  const result = await setPluginState(plugin, PluginState.ENABLED);
  res.json({
    status: result ? 'success' : 'error',
  });

});

router.post('/disablePlugin', async (req: Request, res: Response) => {
  const plugin  =  req.body.plugin;
  const result = await setPluginState(plugin, PluginState.DISABLED);
  res.json({
    status: result ? 'success' : 'error',
  });

});

export default router;
