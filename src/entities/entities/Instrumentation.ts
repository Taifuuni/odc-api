import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('instrumentation')
export class Instrumentation {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number;

  @Column('integer', { name: 'timestamp' })
  timestamp: number;

  @Column('text', { name: 'firmware_version' })
  firmwareVersion: string;

  @Column('text', { name: 'session' })
  session: string;

  @Column('text', { name: 'event' })
  event: string;

  @Column('integer', { name: 'time_from_boot' })
  timeFromBoot: number;

  @Column('integer', { name: 'size', nullable: true, default: () => '0' })
  size: number | null;

  @Column('real', { name: 'cpu_load', nullable: true, default: () => '0' })
  cpuLoad: number | null;

  @Column('text', { name: 'message', nullable: true, default: () => "''" })
  message: string | null;

  @Column('integer', { name: 'sent', nullable: true, default: () => '0' })
  sent: number | null;
}
