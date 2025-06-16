import { getAsync, runAsync } from './index';

export interface ExternalModelRow {
  name: string;
  size: number;
  classes: string;
  status: string;
  error: string | null;
}

export async function getAllModels(): Promise<ExternalModelRow[]> {
  try {
    const rows: any = await getAsync(
      `SELECT name, size, classes, status, error FROM external_models;`,
    );
    return rows as ExternalModelRow[];
  } catch (err) {
    console.error('getAllModels error:', err);
    return [];
  }
}

export async function getModelByName(
  modelName: string,
): Promise<ExternalModelRow | null> {
  try {
    const rows: any = await getAsync(
      `SELECT name, size, classes, status, error FROM external_models WHERE name = ?;`,
      [modelName],
    );
    if (!rows || rows.length === 0) return null;
    return rows[0] as ExternalModelRow;
  } catch (err) {
    console.error(`getModelByName("${modelName}") error:`, err);
    return null;
  }
}

export async function insertModel(
  modelName: string,
  size: number,
  classes: string[],
  status: string,
  error: string | null = '',
): Promise<void> {
  const classesJson = JSON.stringify(classes);
  try {
    await runAsync(
      `INSERT INTO external_models (name, size, classes, status, error)
         VALUES (?, ?, ?, ?, ?);`,
      [modelName, size, classesJson, status, error],
    );
  } catch (err) {
    console.error(`insertModel("${modelName}") error:`, err);
    throw err;
  }
}

export async function upsertModel(
  modelName: string,
  size: number,
  classes: string[],
  status: string,
  error: string | null = '',
): Promise<void> {
  const classesJson = JSON.stringify(classes);
  await runAsync(
    `INSERT INTO external_models(name, size, classes, status, error)
       VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE
       SET size   = excluded.size,
           classes= excluded.classes,
           status = excluded.status,
           error  = excluded.error;`,
    [modelName, size, classesJson, status, error],
  );
}

export async function updateModelStatus(
  modelName: string,
  status: string,
  error: string | null = '',
): Promise<void> {
  try {
    await runAsync(
      `UPDATE external_models
         SET status = ?, error = ?
       WHERE name = ?;`,
      [status, error, modelName],
    );
  } catch (err) {
    console.error(`updateModelStatus("${modelName}") error:`, err);
    throw err;
  }
}

export async function deleteModel(modelName: string): Promise<void> {
  try {
    await runAsync(`DELETE FROM external_models WHERE name = ?;`, [modelName]);
  } catch (err) {
    console.error(`deleteModel("${modelName}") error:`, err);
    throw err;
  }
}
