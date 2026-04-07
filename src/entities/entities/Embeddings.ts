import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Read-only entity backed by the `embeddings` table in the map-ai SQLite DB.
 * The schema is owned and managed by the map-ai process; odc-api never writes to it.
 *
 * Schema (from map-ai utils/sqlite.py):
 *   id           INTEGER PRIMARY KEY AUTOINCREMENT
 *   model_name   TEXT
 *   model_version TEXT
 *   image_name   TEXT
 *   embeddings   TEXT   (JSON-encoded float array)
 *   classification TEXT
 *   timestamp    INTEGER (Unix ms)
 *   lat          REAL
 *   lon          REAL
 */
@Entity('embeddings')
export class Embeddings {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number;

  @Column('text', { name: 'model_name', nullable: true })
  modelName: string | null;

  @Column('text', { name: 'model_version', nullable: true })
  modelVersion: string | null;

  @Column('text', { name: 'image_name', nullable: true })
  imageName: string | null;

  @Column('text', { name: 'embeddings', nullable: true })
  embeddings: string | null;

  @Column('text', { name: 'classification', nullable: true })
  classification: string | null;

  @Column('integer', { name: 'timestamp', nullable: true })
  timestamp: number | null;

  @Column('real', { name: 'lat', nullable: true })
  lat: number | null;

  @Column('real', { name: 'lon', nullable: true })
  lon: number | null;
}
