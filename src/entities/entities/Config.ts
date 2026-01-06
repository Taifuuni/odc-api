import { Column, Entity } from 'typeorm';

@Entity('config')
export class Config {
  @Column('text', { primary: true, name: 'key' })
  key: string;

  @Column('text', { name: 'value', nullable: true })
  value: string | null;
}
