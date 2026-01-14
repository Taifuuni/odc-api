import { MigrationInterface, QueryRunner } from 'typeorm';

const CREATE_LANDMARK_PROXY_STATE_TABLE = `
    CREATE TABLE IF NOT EXISTS landmark_proxy_state (
    id INTEGER PRIMARY KEY,
    last_scanned_id INTEGER DEFAULT 0
    );`;

export class CreateLandmarkProxyState1767220000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(CREATE_LANDMARK_PROXY_STATE_TABLE);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS landmark_proxy_state;`);
  }
}
