import { Column, Entity } from 'typeorm';

@Entity('model_zoo')
export class ModelZoo {
  @Column('text', { primary: true, name: 'model_id' })
  modelId: string;

  @Column('text', { name: 'current_hash', nullable: true })
  currentHash: string | null;

  @Column('text', { name: 'uploaded_hash', nullable: true })
  uploadedHash: string | null;

  @Column('integer', {
    name: 'current_version',
    nullable: true,
    default: () => '0',
  })
  currentVersion: number | null;

  @Column('integer', {
    name: 'uploaded_version',
    nullable: true,
    default: () => '0',
  })
  uploadedVersion: number | null;

  @Column('integer', { name: 'in_use', nullable: true, default: () => '0' })
  inUse: number | null;
}
