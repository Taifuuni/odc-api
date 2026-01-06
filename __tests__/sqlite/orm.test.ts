import { Config } from '../../src/entities/entities/Config';
import { getAppDataSource, initializeDataSource } from 'sqlite';

import { readFileSync } from 'fs';
import { DataSource } from 'typeorm';
import { LegacySchemaAlterCommands1767212795570 } from 'migrations/1767212795570-LegacySchemaAlterCommands';
import { Framekms } from '../../src/entities/entities/Framekms';

const runSqlFile = async (dataSource: DataSource, filePath: string) => {
  const sql = readFileSync(filePath, 'utf-8');

  // Optionally split by semicolon if your file has multiple commands
  const commands = sql
    .split(';')
    .map(cmd => cmd.trim())
    .filter(cmd => cmd.length > 0);

  for (const cmd of commands) {
    await dataSource.query(cmd);
  }
};

const setupDb = async () => {
  await initializeDataSource(':memory:', true, false);

  // Run the sql file /Users/mazar/stuff/odc-api-orm/__tests__/sqlite/landmarks-test-db.sql to create the config table
  // const sqlFilePath = '/Users/mazar/stuff/odc-api-orm/__tests__/sqlite/landmarks-test-db.sql';
  // await runSqlFile(getAppDataSource(), sqlFilePath);

  // await getAppDataSource().synchronize();
  // await getAppDataSource().runMigrations();
  const doc = getAppDataSource()
    .getRepository(Config)
    .create({ key: 'testKey', value: 'testValue' });
  await getAppDataSource().getRepository(Config).save(doc);
};

describe('test', () => {
  beforeEach(setupDb);

  it('test a basic query using typeorm', async () => {
    // fetch all entries in config table
    const configRepository = getAppDataSource().getRepository(Config);
    const configs = await configRepository.find();
    console.log(JSON.stringify(configs, null, 2));
    expect(configs.length).toBeGreaterThan(0);
  });

  // it('does a soft migration correctly', async () => {
  //   const dataSource = getAppDataSource();

  //   // Undo the alter command LegacySchemaAlterCommands1767212795570
  //   const alterMigration = new LegacySchemaAlterCommands1767212795570();
  //   const queryRunner = dataSource.createQueryRunner();
  //   await alterMigration.down(queryRunner);

  //   // Check the column no longer exists
  //   const table = await queryRunner.getTable('framekms');
  //   const columnNames = table!.columns.map(col => col.name);
  //   expect(columnNames).not.toContain('orientation');
  //   expect(columnNames).not.toContain('dx');

  //   // Now run the migration up
  //   await alterMigration.up(queryRunner);

  //   // Check the column exists
  //   const updatedTable = await queryRunner.getTable('framekms');
  //   const updatedColumnNames = updatedTable!.columns.map(col => col.name);
  //   expect(updatedColumnNames).toContain('orientation');
  //   expect(updatedColumnNames).toContain('dx');
  // });
});
