import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGatewayVideoHeaders1769200000000 implements MigrationInterface {
  name = 'AddGatewayVideoHeaders1769200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns: Array<{ name: string }> = await queryRunner.query(
      `PRAGMA table_info("gateway_videos")`,
    );
    const hasHeaders = columns.some(column => column.name === 'headers');

    if (!hasHeaders) {
      await queryRunner.query(
        `ALTER TABLE "gateway_videos" ADD COLUMN "headers" text NOT NULL DEFAULT '{}'`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "gateway_videos_temp" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" text NOT NULL, "upload_url" text NOT NULL, "file_path" text NOT NULL, "file_hash" text NOT NULL, "status" text NOT NULL DEFAULT 'pending', "created_at" real NOT NULL, "updated_at" real NOT NULL)`,
    );
    await queryRunner.query(
      `INSERT INTO "gateway_videos_temp" ("id", "name", "upload_url", "file_path", "file_hash", "status", "created_at", "updated_at") SELECT "id", "name", "upload_url", "file_path", "file_hash", "status", "created_at", "updated_at" FROM "gateway_videos"`,
    );
    await queryRunner.query(`DROP TABLE "gateway_videos"`);
    await queryRunner.query(
      `ALTER TABLE "gateway_videos_temp" RENAME TO "gateway_videos"`,
    );
  }
}
