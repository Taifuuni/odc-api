import { Column, Entity } from 'typeorm';

@Entity('privateConfig')
export class PrivateConfig {
  @Column('text', { primary: true, name: 'key' })
  key: string;

  @Column('text', { name: 'value', nullable: true })
  value: string | null;
}
