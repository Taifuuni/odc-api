import { Column, Entity } from 'typeorm';

@Entity('stats')
export class Stats {
  @Column('text', { primary: true, name: 'key' })
  key: string;

  @Column('text', { name: 'value', nullable: true })
  value: string | null;
}
