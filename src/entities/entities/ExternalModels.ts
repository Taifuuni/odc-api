import { Column, Entity } from 'typeorm';

@Entity('external_models')
export class ExternalModels {
  @Column('text', { primary: true, name: 'name', unique: true })
  name: string;

  @Column('integer', { name: 'size' })
  size: number;

  @Column('text', { name: 'classes' })
  classes: string;

  @Column('text', { name: 'status' })
  status: string;

  @Column('text', { name: 'error', nullable: true })
  error: string | null;
}
