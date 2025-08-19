import { getAsync, runAsync } from 'sqlite';
import { PrivateSystemConfig } from 'types/motionModel';

// Config that is not exposed in the /getConfig endpoint
// No caching or default values for simplicity
export const getPrivateConfig = async (keys: string | string[]) => {
  const selectSQL = Array.isArray(keys)
    ? `SELECT key, value FROM privateConfig WHERE key IN (${keys
        .map(() => '?')
        .join(', ')})`
    : `SELECT value FROM privateConfig WHERE key = ?`;

  try {
    const rows = (
      Array.isArray(keys)
        ? await getAsync(selectSQL, keys)
        : await getAsync(selectSQL, [keys])
    ) as { key: string; value: any }[];

    // Transform the result based on the input type
    if (Array.isArray(keys)) {
      // Return an object with key-value pairs
      return rows.reduce((acc: any, row: any) => {
        const value = row?.value ? JSON.parse(row.value) : undefined;
        acc[row.key] = value;
        return acc;
      }, {});
    } else {
      // Return the value for the single key
      const value = rows[0]?.value ? JSON.parse(rows[0].value) : undefined;
      return value;
    }
  } catch (error) {
    console.error('Error during retrieving from private config table:', error);
    return undefined;
  }
};

export const updatePrivateConfig = async (configItems: PrivateSystemConfig) => {
  let insertSQL = `INSERT OR REPLACE INTO privateConfig (key, value) VALUES `;

  const valueTuples = [];
  const queryParams = [];

  for (const key of Object.keys(configItems)) {
    valueTuples.push(`(?, ?)`);
    queryParams.push(
      key,
      JSON.stringify(configItems[key as keyof PrivateSystemConfig]),
    );
  }
  insertSQL += valueTuples.join(', ');

  try {
    await runAsync(insertSQL, queryParams);
  } catch (error) {
    console.error(
      'Error during bulk inserting/updating private config table:',
      error,
    );
  }
};
