import { Request, Response, Router } from "express";
import { PluginState, setPlugin } from "sqlite/plugins";

const router = Router();

router.get('/', async (req, res) => {
  res.json({
    status: "success",
  });
});

router.post('/setPlugin', async (req: Request, res: Response) => {
  const plugin  =  req.body.plugin;
  const state = req.body.state ?? PluginState.DISABLED;
  const result = await setPlugin(plugin, state);
  res.json({
    status: result ? 'success' : 'error',
  });

});

export default router;
