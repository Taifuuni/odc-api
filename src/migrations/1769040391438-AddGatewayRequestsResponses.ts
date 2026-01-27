import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGatewayRequestsResponses1769040391438
  implements MigrationInterface
{
  name = 'AddGatewayRequestsResponses1769040391438';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "gateway_requests"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gateway_responses"`);
    await queryRunner.query(
      `CREATE TABLE "gateway_requests" ("jobId" integer PRIMARY KEY NOT NULL, "method" text NOT NULL, "url" text NOT NULL, "headers" text NOT NULL, "options" text NOT NULL, "body" text, "timestamp" real NOT NULL)`,
    );
    await queryRunner.query(
      `CREATE TABLE "gateway_responses" ("jobId" integer PRIMARY KEY NOT NULL, "status" integer NOT NULL, "statusText" text NOT NULL, "headers" text NOT NULL, "body" TEXT NOT NULL, "url" text NOT NULL, "timestamp" real NOT NULL)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "gateway_responses"`);
    await queryRunner.query(`DROP TABLE "gateway_requests"`);
  }
}
