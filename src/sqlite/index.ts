import { Database } from 'sqlite3';
import { exec } from 'child_process';
import { promisify } from 'util';
import { unlink } from 'fs/promises';
import { CONFIG_PATH, DB_PATH } from 'config';
import { ANONYMOUS_ID_FIELD, insertIntoDeviceInfo } from './deviceInfo';
import { generate } from 'shortid';
import { readFileSync, existsSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import { CameraType } from 'types';
import { allPlugins } from 'services/pluginService';
import { PluginState } from './plugins';
import { getCameraType } from 'util/sensor';
import { deleteOldVisionAiEvents } from './aiEvents';

export const CLEAN_STATS_TABLE = 'clean_stats_table';

const execAsync = promisify(exec);
const MAX_RETRIES_CONNECT = 5;
const RETRY_INTERVAL_CONNECT = 2000;

const MAX_RETRIES_QUERY = 4;
const RETRY_INTERVAL_QUERY = 500;

let dbInstance: Database | null = null;
let connectionPromise: Promise<Database> | null = null;

export const DB_KEY = {
  ODC_API: 'ODC_API_DB_PATH',
  SENSORS: 'SENSORS_DB_PATH',
  FUSION: 'FUSION_DB_PATH',
};

export const getDb = async (): Promise<Database> => {
  if (!dbInstance) {
    if (!connectionPromise) {
      connectionPromise = connectDB(getDbPath(DB_KEY.ODC_API), initialise);
    }
    try {
      dbInstance = await connectionPromise;
    } finally {
      connectionPromise = null;
    }
  }
  return dbInstance;
};

let sensorDbInstance: Database | null = null;
let sensorDbConnectionPromise: Promise<Database> | null = null;

export const getSensorDb = async (): Promise<Database> => {
  if (!sensorDbInstance) {
    if (!sensorDbConnectionPromise) {
      sensorDbConnectionPromise = connectDB(getDbPath(DB_KEY.SENSORS));
    }
    try {
      sensorDbInstance = await sensorDbConnectionPromise;
    } finally {
      sensorDbConnectionPromise = null;
    }
  }
  return sensorDbInstance;
};

let fusionDbInstance: Database | null = null;
let fusionDbConnectionPromise: Promise<Database> | null = null;

export const getFusionDb = async (): Promise<Database> => {
  if (!fusionDbInstance) {
    if (!fusionDbConnectionPromise) {
      fusionDbConnectionPromise = connectDB(getDbPath(DB_KEY.FUSION));
    }
    try {
      fusionDbInstance = await fusionDbConnectionPromise;
    } finally {
      fusionDbConnectionPromise = null;
    }
  }
  return fusionDbInstance;
};

export const getDbPath = (serviceDbKey: string): string => {
  let dbPath = '';
  if (getCameraType() === CameraType.Bee) {
    const config = JSON.parse(readFileSync(CONFIG_PATH, { encoding: 'utf-8' }));
    dbPath = config[serviceDbKey];
    if (!dbPath) {
      dbPath = DB_PATH;
    }
  } else {
    dbPath = DB_PATH;
  }

  const dbDirectory = dirname(dbPath);
  if (!existsSync(dbDirectory)) {
    mkdirSync(dbDirectory, { recursive: true });
  }
  return dbPath;
};

export const connectDB = async (
  dbPath: string,
  initialiseDB?: (db: Database) => Promise<void>,
): Promise<Database> => {
  let attempts = 0;

  const connect = (): Promise<Database> => {
    return new Promise((resolve, reject) => {
      console.log(`[SQLITE] Connecting to database at ${dbPath}`);
      const db = new Database(dbPath, async err => {
        if (err) {
          console.error(
            '[SQLITE] DB connect error on attempt',
            attempts,
            err.message,
          );
          reject(err);
        } else {
          console.log('[LOG] CONNECT DB');
          resolve(db);
        }
      });
    });
  };

  while (attempts < MAX_RETRIES_CONNECT) {
    try {
      let db = await connect();
      if (initialiseDB) {
        // Check integrity first
        let isValid = await checkIntegrity(db);
        if (!isValid) {
          console.warn('Corrupted. Attempting recovery.');
          await recoverDatabase(dbPath, db);
          db = await connect();
          isValid = await checkIntegrity(db);
          if (isValid) {
            console.log('Recovery successful.');
          } else {
            console.warn('Recovery failed. Resetting database.');
            await resetDatabase(dbPath, db);
            db = await connect();
          }
        }
        await initialiseDB(db);
      }
      return db;
    } catch (err) {
      attempts++;
      if (attempts >= MAX_RETRIES_CONNECT) {
        throw err;
      }
      console.log(
        `[SQLITE] Retrying connection in ${
          RETRY_INTERVAL_CONNECT / 1000
        } seconds...`,
      );
      await new Promise(resolve => setTimeout(resolve, RETRY_INTERVAL_CONNECT));
    }
  }

  throw new Error(
    '[SQLITE] Unable to connect to the database after maximum retries',
  );
};

export const runAsync = async (
  sql: string,
  params: any[] = [],
  initDb?: Database,
) => {
  const db = initDb || (await getDb());

  for (let attempt = 0; attempt < MAX_RETRIES_QUERY; attempt++) {
    try {
      return await new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
          if (err) {
            console.log(err);
            reject(err);
          } else {
            if (attempt > 0) {
              console.log(
                `[SQLITE] Retry ${
                  attempt + 1
                }: Operation successful after ${attempt} retries`,
              );
            }
            resolve(this);
          }
        });
      });
    } catch (err: any) {
      if (err.code === 'SQLITE_BUSY' && attempt < MAX_RETRIES_QUERY - 1) {
        console.log(
          `[SQLITE] Retry ${attempt + 1}: Retrying operation in ${
            RETRY_INTERVAL_QUERY / 1000
          } seconds... Query: ${sql}`,
        );
        await new Promise(resolve => setTimeout(resolve, RETRY_INTERVAL_QUERY));
      } else if (err.code === 'SQLITE_CORRUPT') {
        console.error(
          '[SQLITE] Database is corrupted. Re-opening to repair...',
        );
        await closeDb(db);
        dbInstance = null;
      } else {
        console.log(err);
        throw err;
      }
    }
  }
};

export const getAsync = async (
  sql: string,
  params: any[] = [],
  initDb?: Database,
) => {
  const db = initDb || (await getDb());

  for (let attempt = 0; attempt < MAX_RETRIES_QUERY; attempt++) {
    try {
      return await new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
          if (err) {
            reject(err);
          } else {
            resolve(rows);
          }
        });
      });
    } catch (err: any) {
      if (err.code === 'SQLITE_BUSY' && attempt < MAX_RETRIES_QUERY - 1) {
        console.log(
          `[SQLITE] Retry ${attempt + 1}: Retrying operation in ${
            RETRY_INTERVAL_QUERY / 1000
          } seconds...`,
        );
        await new Promise(resolve => setTimeout(resolve, RETRY_INTERVAL_QUERY));
      } else {
        throw err;
      }
    }
  }
};

export const runSchemaAsync = async (sql: string, initDb?: Database) => {
  const db = initDb || (await getDb());
  return new Promise((resolve, reject) => {
    db.run(sql, function (err) {
      if (err) {
        reject(err);
      } else {
        resolve(this);
      }
    });
  });
};

export const initialise = async (db: Database): Promise<void> => {
  console.log('LOG: Initialising tables');

  try {
    await runAsync('PRAGMA journal_mode = WAL;', [], db);
    console.log('LOG: WAL mode enabled successfully');

    await createInstrumentationTable(db);
    await createFrameKMTable('framekms', db);
    await createFrameKMTable('packed_framekms', db);
    await createHealthStateTable(db);
    await createFrameTable(db);
    await createLTEUploadTable(db);
    await createConfigurationTable(db);
    await createPrivateConfigurationTable(db);
    await createDeviceInfoTable(db);
    await createStatsTable(db);
    await createPluginsTable(db);
    await createModelZooTable(db);
    await createVisionAiEventsTable(db);
    await loadPluginsToDb(db, allPlugins);
    console.log('LOG: Tables created');
    const anonymousId = generate();
    await insertIntoDeviceInfo(ANONYMOUS_ID_FIELD, anonymousId, db);
    await performSoftMigrations(db);
    await initializeStatsTable(db);
    await deleteOldVisionAiEvents(db);
    console.log('LOG: migrated!');
  } catch (error) {
    console.error('Failed initialising DB', error);
  }
};

export const performSoftMigrations = async (db?: Database): Promise<void> => {
  const migrationCommands = [
    `ALTER TABLE framekms ADD COLUMN orientation INTEGER DEFAULT 1;`,
    `ALTER TABLE packed_framekms ADD COLUMN orientation INTEGER DEFAULT 1;`,
    `ALTER TABLE framekms ADD COLUMN dx INTEGER DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN dx INTEGER DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN cno REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN cno REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN clock INTEGER DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN clock INTEGER DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN heading REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN heading REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN pos_confidence REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN pos_confidence REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN calib_M2 TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_M2 TEXT;`,
    `ALTER TABLE framekms ADD COLUMN calib_D2 TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_D2 TEXT;`,
    `ALTER TABLE framekms ADD COLUMN calib_fx REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_fx REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN calib_fy REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_fy REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN calib_cx REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_cx REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN calib_cy REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_cy REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN calib_R_rgb TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_R_rgb TEXT;`,
    `ALTER TABLE framekms ADD COLUMN calib_focal_length_px REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN calib_focal_length_px REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN packed INTEGER DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN packed INTEGER DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN name TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN name TEXT;`,
    `ALTER TABLE framekms ADD COLUMN distance_traveled_m REAL DEFAULT 0;`,
    `ALTER TABLE packed_framekms ADD COLUMN distance_traveled_m REAL DEFAULT 0;`,
    `ALTER TABLE framekms ADD COLUMN metrics TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN metrics TEXT;`,
    `ALTER TABLE framekms ADD COLUMN model_hashes TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN model_hashes TEXT;`,
    `ALTER TABLE framekms ADD COLUMN version TEXT;`,
    `ALTER TABLE packed_framekms ADD COLUMN version TEXT;`,
    // Add more ALTER TABLE commands here as needed
  ];

  for (const command of migrationCommands) {
    try {
      await runSchemaAsync(command, db);
      console.log(`Successfully executed migration command: ${command}`);
    } catch (error: any) {
      if (
        error?.code === 'SQLITE_ERROR' &&
        error?.message?.includes('duplicate column name')
      ) {
        console.log(
          `Migration skipped: Column already exists. Command: ${command}`,
        );
      } else {
        console.error(
          `Error during execution of migration command (${command}):`,
          error,
        );
      }
    }
  }
};

export const createFrameKMTable = async (
  tableName: string,
  db?: Database,
): Promise<void> => {
  const createTableSQL = `
  CREATE TABLE IF NOT EXISTS ${tableName} (
    fkm_id INTEGER,
    image_name TEXT PRIMARY KEY NOT NULL,
    image_path TEXT,
    acc_x REAL,
    acc_y REAL,
    acc_z REAL,
    gyro_x REAL,
    gyro_y REAL,
    gyro_z REAL,
    xdop REAL,
    ydop REAL,
    tdop REAL,
    vdop REAL,
    pdop REAL,
    gdop REAL,
    hdop REAL,
    eph REAL,
    cno REAL,
    heading REAL,
    clock INTEGER,
    latitude REAL,
    longitude REAL,
    altitude REAL,
    speed REAL,
    time INTEGER,
    frame_idx INTEGER,
    system_time INTEGER,
    satellites_used INTEGER,
    dilution REAL,
    created_at INTEGER,
    ml_model_hash TEXT,
    ml_detections TEXT,
    ml_read_time INTEGER,
    ml_write_time INTEGER,
    ml_inference_time INTEGER,
    ml_blur_time INTEGER,
    ml_downscale_time INTEGER,
    ml_upscale_time INTEGER,
    ml_mask_time INTEGER,
    ml_composite_time INTEGER,
    ml_load_time INTEGER,
    ml_transpose_time INTEGER,
    ml_letterbox_time INTEGER,
    ml_processed_at INTEGER,
    ml_grid INTEGER,
    postponed INTEGER DEFAULT 0,
    landmarks_processed INTEGER DEFAULT 1,
    orientation INTEGER DEFAULT 1,
    error TEXT,
    version TEXT
  );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error('Error during initialisation of tables:', error);
    throw error;
  }
};

export const createVisionAiEventsTable = async (
  db?: Database,
): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS ai_events_vision (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    lat REAL,
    lon REAL,
    event_type TEXT NOT NULL,
    event_data_json TEXT
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error(
      'Error during initialization of the ai_events_vision table:',
      error,
    );
    throw error;
  }
};

export const createFrameTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS frames (
    system_time INTEGER PRIMARY KEY NOT NULL,
    image_name TEXT NOT NULL
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error('Error during initialization of the frames table:', error);
    throw error;
  }
};

const createLTEUploadTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS lte_upload (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error(
      'Error during initialization of the lte upload table:',
      error,
    );
    throw error;
  }
};

const createModelZooTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS model_zoo (
      model_id TEXT PRIMARY KEY NOT NULL,
      current_hash TEXT,
      current_version INTEGER,
      uploaded_hash TEXT,
      uploaded_version INTEGER
    );
  `;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error('Error during initialization of the model zoo table:', error);
    throw error;
  }
};

export const createConfigurationTable = async (
  db?: Database,
): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error('Error during initialization of the config table:', error);
    throw error;
  }
};

export const createPrivateConfigurationTable = async (
  db?: Database,
): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS privateConfig (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error(
      'Error during initialization of the private config table:',
      error,
    );
    throw error;
  }
};

export const createDeviceInfoTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS deviceInfo (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error(
      'Error during initialization of the device info table:',
      error,
    );
    throw error;
  }
};

export const createHealthStateTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS health_state (
    service_name TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error(
      'Error during initialization of the health state table:',
      error,
    );
    throw error;
  }
};

export const createInstrumentationTable = async (
  db?: Database,
): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS instrumentation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      firmware_version TEXT NOT NULL,
      session TEXT NOT NULL,
      event TEXT NOT NULL,
      time_from_boot INTEGER NOT NULL,
      size INTEGER DEFAULT 0,
      cpu_load REAL DEFAULT 0,
      message TEXT DEFAULT '',
      sent INTEGER DEFAULT 0
    );`;
  try {
    await runAsync(createTableSQL, [], db);
  } catch (error) {
    console.error(
      'Error during initialization of the instrumentation table:',
      error,
    );
    throw error;
  }
};

export const createPluginsTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS plugins (
      plugin TEXT PRIMARY KEY NOT NULL,
      state TEXT
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error('Error during initialization of the plugins table:', error);
    throw error;
  }
};

export const loadPluginsToDb = async (
  db: Database,
  allplugins: string[],
): Promise<void> => {
  const insertPluginSQL = `
  INSERT OR IGNORE INTO plugins (plugin, state)
  VALUES (?, ?);`;
  try {
    for (const plugin of allplugins) {
      try {
        await runAsync(insertPluginSQL, [plugin, PluginState.DISABLED], db);
      } catch (insertError) {
        console.error(`Error inserting plugin "${plugin}":`, insertError);
        throw insertError;
      }
    }
  } catch (error) {
    console.error('Error during insertion of plugins into the table:', error);
    throw error;
  }
};

export const createStatsTable = async (db?: Database): Promise<void> => {
  const createTableSQL = `
    CREATE TABLE IF NOT EXISTS stats (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );`;
  try {
    await runSchemaAsync(createTableSQL, db);
  } catch (error) {
    console.error('Error during initialization of the stats table:', error);
    throw error;
  }
};

//This flag will later be used to clean older dates upload data for lte once correct datetime is available
const initializeStatsTable = async (db?: Database): Promise<void> => {
  const insertSQL = `INSERT OR REPLACE INTO stats (key, value) VALUES (?, ?)`;
  const valueJSON = JSON.stringify(true);

  try {
    await runAsync(insertSQL, [CLEAN_STATS_TABLE, valueJSON], db);
  } catch (error) {
    console.error('Error during inserting into config table:', error);
  }
};

export const closeDb = (db?: Database): Promise<void> => {
  return new Promise((resolve, reject) => {
    const dbToClose = db || dbInstance;
    if (dbToClose) {
      dbToClose.close(err => {
        if (err) {
          console.error('ERROR: Failed to close the database connection:', err);
          resolve();
        } else {
          console.log('LOG: Database connection closed successfully');
          if (!db) {
            dbInstance = null;
          }
          resolve();
        }
      });
    } else {
      resolve();
    }
  });
};

export const checkIntegrity = async (db: Database) => {
  try {
    const result: any[] = await new Promise((resolve, reject) => {
      db.all('PRAGMA integrity_check;', [], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          const messages = rows.map((row: any) => Object.values(row)[0]);
          resolve(messages);
        }
      });
    });

    if (result.length === 1 && result[0] === 'ok') {
      console.log('Database integrity check passed');
      return true;
    } else {
      console.error('Database integrity check failed:', result);
      return false;
    }
  } catch (error) {
    console.error('Error during integrity check:', error);
    return false;
  }
};

export const recoverDatabase = async (dbPath: string, db: Database) => {
  const dumpPath = `${dbPath}.dump.sql`;
  const recoveredDbPath = `${dbPath}.recovered.db`;

  try {
    console.log(
      `[RECOVERY] Dumping corrupted database (${dbPath}) to ${dumpPath}`,
    );
    await execAsync(`sqlite3 "${dbPath}" ".dump" > "${dumpPath}"`);
    console.log('[RECOVERY] Dump successful.');

    console.log(
      `[RECOVERY] Creating a new database (${recoveredDbPath}) from dump.`,
    );
    await execAsync(`sqlite3 "${recoveredDbPath}" < "${dumpPath}"`);
    console.log('[RECOVERY] Restoration successful.');

    await closeDb(db);
    await unlink(dbPath);
    await execAsync(`mv "${recoveredDbPath}" "${dbPath}"`);
    console.log(
      '[RECOVERY] Replaced corrupted database with recovered database.',
    );

    await unlink(dumpPath);
    console.log('[RECOVERY] Cleaned up dump file.');

    return true;
  } catch (error) {
    console.error('[RECOVERY] Failed to recover the database:', error);
    return false;
  }
};

export const resetDatabase = async (dbPath: string, db: Database) => {
  try {
    console.log(`[RESET] Deleting corrupted database file at ${dbPath}`);
    await closeDb(db);
    await unlink(dbPath);
    console.log('[RESET] Corrupted database deleted.');
  } catch (error) {
    console.error('[RESET] Failed to reset the database:', error);
    throw error;
  }
};
