import { getAsync, runAsync } from './index';

export const updateUploadedModelHash = async (
  model_id: string,
  uploaded_hash: string,
): Promise<void> => {
  const sql = `
      INSERT INTO model_zoo (model_id, current_hash, uploaded_hash)
      VALUES (?, '', ?)
      ON CONFLICT(model_id) DO UPDATE SET uploaded_hash = excluded.uploaded_hash;
    `;
  try {
    await runAsync(sql, [model_id, uploaded_hash]);
    console.log(`Model zoo record updated for model_id: ${model_id}`);
  } catch (error) {
    console.error('Error updating model_zoo table:', error);
    throw error;
  }
};

export const getCurrentModels = async (): Promise<Record<string, string>> => {
  const sql = `SELECT model_id, current_hash, uploaded_hash FROM model_zoo;`;
  const rows = await getAsync(sql, []);
  const models: Record<string, string> = {};

  for (const row of rows as Array<{
    model_id: string;
    current_hash: string;
    uploaded_hash: string;
  }>) {
    const hash =
      row.uploaded_hash && row.uploaded_hash.trim() !== ''
        ? row.uploaded_hash
        : row.current_hash && row.current_hash.trim() !== ''
          ? row.current_hash
          : null;
    if (hash) {
      models[row.model_id] = hash;
    }
  }
  return models;
};
