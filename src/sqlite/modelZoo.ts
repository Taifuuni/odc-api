import { getUserPluginName } from 'services/pluginService';
import { getAsync, runAsync } from './index';

export const updateUploadedModelHash = async (
  model_id: string,
  uploaded_hash: string,
  uploaded_version = 0,
): Promise<void> => {
  const sql = `
      INSERT INTO model_zoo (model_id, uploaded_hash, uploaded_version)
      VALUES (?, ?, ?)
      ON CONFLICT(model_id) DO UPDATE SET uploaded_hash = excluded.uploaded_hash, uploaded_version = excluded.uploaded_version;
    `;
  try {
    await runAsync(sql, [model_id, uploaded_hash, uploaded_version]);
    console.log(`Model zoo record updated for model_id: ${model_id}`);
  } catch (error) {
    console.error('Error updating model_zoo table:', error);
    throw error;
  }
};

export const getCurrentModels = async (
  modelsToIgnore?: string[],
): Promise<Record<string, Record<string, string | number>>> => {
  if (!modelsToIgnore) {
    modelsToIgnore = [];
  }

  const sql = `SELECT * FROM model_zoo WHERE model_id NOT IN (${modelsToIgnore
    .map(() => '?')
    .join(', ')})`;
  const rows = await getAsync(sql, modelsToIgnore);

  const models: Record<
    string,
    {
      current_hash: string;
      current_version: number;
      uploaded_hash: string;
      uploaded_version: number;
    }
  > = {};

  for (const row of rows as Array<{
    model_id: string;
    current_hash: string;
    current_version: number;
    uploaded_hash: string;
    uploaded_version: number;
    in_use: number;
  }>) {
    if (row.model_id && row.in_use) {
      models[row.model_id] = {
        current_hash: row.current_hash ?? '',
        current_version: row.current_version ?? -1,
        uploaded_hash: row.uploaded_hash ?? '',
        uploaded_version: row.uploaded_version ?? -1,
      };
    }
  }

  return models;
};
