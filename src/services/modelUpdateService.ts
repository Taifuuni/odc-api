import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import { IService } from '../types';
import { isLTEHealthy, getAgent, isInternetHealthy } from 'util/lte';
import { updatablePlugins } from './pluginService';
import {
  isUpdatablePluginEnabled,
  PLUGIN_CHECK_URL,
} from './pluginUpdateService';
import { upsertModel } from 'sqlite/externalModels';
import { RedisExternalModelKeys, setValueOnRedis } from 'util/redis';
import { exec } from 'child_process';
import { getHash } from 'util/index';

const EXTERNAL_MODELS_DIR = '/data/external_models';
const TEMP_DIR = '/tmp/models';
let restartedThisSession = false;

type ModelEntry = {
  model_name: string;
  image_size: number;
  classes: string[];
  url: string;
  hash: string;
};

export const deployModels = async (entries: ModelEntry[]) => {
  if (!Array.isArray(entries) || entries.length === 0) {
    return;
  }

  try {
    for (const { model_name, image_size, classes } of entries) {
      await upsertModel(model_name, image_size, classes, 'deploying', '');
    }
    if (!restartedThisSession) {
      await setValueOnRedis(RedisExternalModelKeys.REDIS_KEY_READY, 'False');
      exec('systemctl restart map-ai');
      restartedThisSession = true;
    }
  } catch (err: any) {
    console.log('Error during models deployment:', err);
  }
};

export const ModelUpdateService: IService = {
  interval: 120000,
  execute: async () => {
    if (!(await isInternetHealthy())) {
      console.log('LTE unhealthy, skipping model updates');
      return;
    }
    if (updatablePlugins.length === 0) {
      console.log(
        'No updatable plugins found, skipping external update service',
      );
      return;
    }

    const plugin = updatablePlugins[0];
    if (!(await isUpdatablePluginEnabled(plugin.name))) {
      console.log(
        `Plugin '${plugin.name}' not enabled, skipping model updates`,
      );
      return;
    }

    try {
      fs.mkdirSync(EXTERNAL_MODELS_DIR, { recursive: true });
      fs.mkdirSync(TEMP_DIR, { recursive: true });
    } catch (err) {
      console.error('Directory creation failed:', err);
      return;
    }

    let remoteModels: ModelEntry[] = [];
    try {
      const resp = await fetch(`${PLUGIN_CHECK_URL}/${plugin.name}/models`, {
        agent: getAgent(),
      });
      if (!resp.ok) throw new Error(resp.statusText);
      remoteModels = (await resp.json()) as any;
    } catch (err) {
      console.error('Failed fetching models list:', err);
      return;
    }

    const toUpdate: ModelEntry[] = [];
    for (const remoteModel of remoteModels) {
      const remoteHash = remoteModel.hash;
      const modelName = remoteModel.model_name;
      const localPath = path.join(EXTERNAL_MODELS_DIR, modelName);
      const tempPath = path.join(TEMP_DIR, modelName);
      const currentHash = await getHash(localPath);
      if (currentHash !== remoteHash) {
        try {
          const downloadUrl = remoteModel.url;
          const res = await fetch(downloadUrl, { agent: getAgent() });
          if (!res.ok || !res.body) throw new Error(res.statusText);
          const out = fs.createWriteStream(tempPath);
          res.body.pipe(out);
          await new Promise((r, e) => out.on('finish', r).on('error', e));
          const newHash = await getHash(tempPath);
          if (newHash !== remoteHash) {
            console.log(`Hash mismatch: ${newHash} vs ${remoteHash}`);
            continue;
          }
          fs.copyFileSync(tempPath, localPath);
          fs.unlinkSync(tempPath);
          console.log(
            `Model '${modelName}' updated (${currentHash} → ${remoteHash})`,
          );
          toUpdate.push(remoteModel);
        } catch (err) {
          console.error(`Failed updating '${modelName}':`, err);
        }
      }
    }

    if (toUpdate.length > 0) {
      try {
        await deployModels(toUpdate);
        console.log(`Triggered multi-deploy for: ${toUpdate.join(', ')}`);
      } catch (err) {
        console.error('deployMultiple failed:', err);
      }
    } else {
      console.log('No models to update; skipping deploy');
    }
  },
};
