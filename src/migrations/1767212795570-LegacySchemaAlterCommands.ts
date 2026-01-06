import { MigrationInterface, QueryRunner } from 'typeorm';

export class LegacySchemaAlterCommands1767212795570
  implements MigrationInterface
{
  private async addColumnIfMissing(
    queryRunner: QueryRunner,
    tableName: string,
    columnName: string,
    sql: string,
  ) {
    const table = await queryRunner.getTable(tableName);
    if (!table) return;

    if (!table.findColumnByName(columnName)) {
      await queryRunner.query(sql);
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const ops: Array<[string, string, string]> = [
      // orientation
      [
        'framekms',
        'orientation',
        `ALTER TABLE framekms ADD COLUMN orientation INTEGER DEFAULT 1`,
      ],
      [
        'packed_framekms',
        'orientation',
        `ALTER TABLE packed_framekms ADD COLUMN orientation INTEGER DEFAULT 1`,
      ],

      // dx
      [
        'framekms',
        'dx',
        `ALTER TABLE framekms ADD COLUMN dx INTEGER DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'dx',
        `ALTER TABLE packed_framekms ADD COLUMN dx INTEGER DEFAULT 0`,
      ],

      // cno
      ['framekms', 'cno', `ALTER TABLE framekms ADD COLUMN cno REAL DEFAULT 0`],
      [
        'packed_framekms',
        'cno',
        `ALTER TABLE packed_framekms ADD COLUMN cno REAL DEFAULT 0`,
      ],

      // clock
      [
        'framekms',
        'clock',
        `ALTER TABLE framekms ADD COLUMN clock INTEGER DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'clock',
        `ALTER TABLE packed_framekms ADD COLUMN clock INTEGER DEFAULT 0`,
      ],

      // heading
      [
        'framekms',
        'heading',
        `ALTER TABLE framekms ADD COLUMN heading REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'heading',
        `ALTER TABLE packed_framekms ADD COLUMN heading REAL DEFAULT 0`,
      ],

      // pos_confidence
      [
        'framekms',
        'pos_confidence',
        `ALTER TABLE framekms ADD COLUMN pos_confidence REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'pos_confidence',
        `ALTER TABLE packed_framekms ADD COLUMN pos_confidence REAL DEFAULT 0`,
      ],

      // calib_M2
      ['framekms', 'calib_M2', `ALTER TABLE framekms ADD COLUMN calib_M2 TEXT`],
      [
        'packed_framekms',
        'calib_M2',
        `ALTER TABLE packed_framekms ADD COLUMN calib_M2 TEXT`,
      ],

      // calib_D2
      ['framekms', 'calib_D2', `ALTER TABLE framekms ADD COLUMN calib_D2 TEXT`],
      [
        'packed_framekms',
        'calib_D2',
        `ALTER TABLE packed_framekms ADD COLUMN calib_D2 TEXT`,
      ],

      // calib_fx
      [
        'framekms',
        'calib_fx',
        `ALTER TABLE framekms ADD COLUMN calib_fx REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'calib_fx',
        `ALTER TABLE packed_framekms ADD COLUMN calib_fx REAL DEFAULT 0`,
      ],

      // calib_fy
      [
        'framekms',
        'calib_fy',
        `ALTER TABLE framekms ADD COLUMN calib_fy REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'calib_fy',
        `ALTER TABLE packed_framekms ADD COLUMN calib_fy REAL DEFAULT 0`,
      ],

      // calib_cx
      [
        'framekms',
        'calib_cx',
        `ALTER TABLE framekms ADD COLUMN calib_cx REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'calib_cx',
        `ALTER TABLE packed_framekms ADD COLUMN calib_cx REAL DEFAULT 0`,
      ],

      // calib_cy
      [
        'framekms',
        'calib_cy',
        `ALTER TABLE framekms ADD COLUMN calib_cy REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'calib_cy',
        `ALTER TABLE packed_framekms ADD COLUMN calib_cy REAL DEFAULT 0`,
      ],

      // calib_R_rgb
      [
        'framekms',
        'calib_R_rgb',
        `ALTER TABLE framekms ADD COLUMN calib_R_rgb TEXT`,
      ],
      [
        'packed_framekms',
        'calib_R_rgb',
        `ALTER TABLE packed_framekms ADD COLUMN calib_R_rgb TEXT`,
      ],

      // calib_focal_length_px
      [
        'framekms',
        'calib_focal_length_px',
        `ALTER TABLE framekms ADD COLUMN calib_focal_length_px REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'calib_focal_length_px',
        `ALTER TABLE packed_framekms ADD COLUMN calib_focal_length_px REAL DEFAULT 0`,
      ],

      // packed
      [
        'framekms',
        'packed',
        `ALTER TABLE framekms ADD COLUMN packed INTEGER DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'packed',
        `ALTER TABLE packed_framekms ADD COLUMN packed INTEGER DEFAULT 0`,
      ],

      // name
      ['framekms', 'name', `ALTER TABLE framekms ADD COLUMN name TEXT`],
      [
        'packed_framekms',
        'name',
        `ALTER TABLE packed_framekms ADD COLUMN name TEXT`,
      ],

      // distance_traveled_m
      [
        'framekms',
        'distance_traveled_m',
        `ALTER TABLE framekms ADD COLUMN distance_traveled_m REAL DEFAULT 0`,
      ],
      [
        'packed_framekms',
        'distance_traveled_m',
        `ALTER TABLE packed_framekms ADD COLUMN distance_traveled_m REAL DEFAULT 0`,
      ],

      // metrics
      ['framekms', 'metrics', `ALTER TABLE framekms ADD COLUMN metrics TEXT`],
      [
        'packed_framekms',
        'metrics',
        `ALTER TABLE packed_framekms ADD COLUMN metrics TEXT`,
      ],

      // model_hashes
      [
        'framekms',
        'model_hashes',
        `ALTER TABLE framekms ADD COLUMN model_hashes TEXT`,
      ],
      [
        'packed_framekms',
        'model_hashes',
        `ALTER TABLE packed_framekms ADD COLUMN model_hashes TEXT`,
      ],

      // version
      ['framekms', 'version', `ALTER TABLE framekms ADD COLUMN version TEXT`],
      [
        'packed_framekms',
        'version',
        `ALTER TABLE packed_framekms ADD COLUMN version TEXT`,
      ],
    ];

    for (const [table, column, sql] of ops) {
      await this.addColumnIfMissing(queryRunner, table, column, sql);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {}
}
