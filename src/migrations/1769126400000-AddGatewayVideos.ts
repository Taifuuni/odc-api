import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGatewayVideos1769126400000 implements MigrationInterface {
  name = 'AddGatewayVideos1769126400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "gateway_videos" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" text NOT NULL, "upload_url" text NOT NULL, "file_path" text NOT NULL, "file_hash" text NOT NULL, "status" text NOT NULL DEFAULT 'pending', "created_at" real NOT NULL, "updated_at" real NOT NULL)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "gateway_videos"`);
  }
}
