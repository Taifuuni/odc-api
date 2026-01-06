import { MigrationInterface, QueryRunner } from 'typeorm';

const CREATE_INSTRUMENTATION_TABLE = `CREATE TABLE IF NOT EXISTS instrumentation (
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

const CREATE_FRAMEKM_TABLE = `CREATE TABLE IF NOT EXISTS framekms (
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

const CREATE_PACKED_FRAMEKM_TABLE = `CREATE TABLE IF NOT EXISTS packed_framekms (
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

const CREATE_HEALTH_STATE_TABLE = `CREATE TABLE IF NOT EXISTS health_state (
    service_name TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL
    );`;

const CREATE_FRAME_TABLE = `
    CREATE TABLE IF NOT EXISTS frames (
    system_time INTEGER PRIMARY KEY NOT NULL,
    image_name TEXT NOT NULL
    );`;

const CREATE_LTE_UPLOAD_TABLE = `CREATE TABLE IF NOT EXISTS lte_upload (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
    );`;

const CREATE_CONFIGURATION_TABLE = `CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );`;

const CREATE_PRIVATE_CONFIGURATION_TABLE = `CREATE TABLE IF NOT EXISTS privateConfig (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );`;

const CREATE_DEVICE_INFO_TABLE = `
    CREATE TABLE IF NOT EXISTS deviceInfo (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
    );`;

const CREATE_STATS_TABLE = `CREATE TABLE IF NOT EXISTS stats (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );`;

const CREATE_PLUGINS_TABLE = `CREATE TABLE IF NOT EXISTS plugins (
      plugin TEXT PRIMARY KEY NOT NULL,
      state TEXT
    );`;

const CREATE_MODEL_ZOO_TABLE = `
    CREATE TABLE IF NOT EXISTS model_zoo (
      model_id TEXT PRIMARY KEY NOT NULL,
      current_hash TEXT,
      current_version INTEGER,
      uploaded_hash TEXT,
      uploaded_version INTEGER
    );
  `;

const CREATE_VISION_AI_EVENTS_TABLE = `
    CREATE TABLE IF NOT EXISTS ai_events_vision (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    lat REAL,
    lon REAL,
    event_type TEXT NOT NULL,
    event_data_json TEXT
    );`;

export class LegacySchema1767211576658 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(CREATE_INSTRUMENTATION_TABLE);
    await queryRunner.query(CREATE_FRAMEKM_TABLE);
    await queryRunner.query(CREATE_PACKED_FRAMEKM_TABLE);
    await queryRunner.query(CREATE_HEALTH_STATE_TABLE);
    await queryRunner.query(CREATE_FRAME_TABLE);
    await queryRunner.query(CREATE_LTE_UPLOAD_TABLE);
    await queryRunner.query(CREATE_CONFIGURATION_TABLE);
    await queryRunner.query(CREATE_PRIVATE_CONFIGURATION_TABLE);
    await queryRunner.query(CREATE_DEVICE_INFO_TABLE);
    await queryRunner.query(CREATE_STATS_TABLE);
    await queryRunner.query(CREATE_PLUGINS_TABLE);
    await queryRunner.query(CREATE_MODEL_ZOO_TABLE);
    await queryRunner.query(CREATE_VISION_AI_EVENTS_TABLE);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {}
}
