import { Column, Entity } from 'typeorm';

@Entity('plugins')
export class Plugins {
  @Column('text', { primary: true, name: 'plugin' })
  plugin: string;

  @Column('text', { name: 'state', nullable: true })
  state: string | null;
}
