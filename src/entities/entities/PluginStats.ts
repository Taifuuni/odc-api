import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('plugin_stats')
export class PluginStats {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number | null;

  @Column('text', { name: 'plugin' })
  plugin: string;

  @Column('text', { name: 'stat_name' })
  statName: string;

  @Index()
  @Column('integer', { name: 'start_ts' })
  startTs: number;

  @Column('integer', { name: 'end_ts' })
  endTs: number;

  @Column('text', { name: 'message' })
  message: string;
}
