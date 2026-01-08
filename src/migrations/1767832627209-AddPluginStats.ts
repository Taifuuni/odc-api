import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPluginStats1767832627209 implements MigrationInterface {
  name = 'AddPluginStats1767832627209';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "plugin_stats" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "plugin" text NOT NULL, "stat_name" text NOT NULL, "start_ts" integer NOT NULL, "end_ts" integer NOT NULL, "message" text NOT NULL)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_62bd2d6a483cdd79862cb3b345" ON "plugin_stats" ("start_ts") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_62bd2d6a483cdd79862cb3b345"`);
    await queryRunner.query(`DROP TABLE "plugin_stats"`);
  }
}
