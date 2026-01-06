import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('ai_events_vision')
export class AiEventsVision {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' }) id: number;

  @Column('integer', { name: 'ts' })
  ts: number;

  @Column('real', { name: 'lat', nullable: true })
  lat: number | null;

  @Column('real', { name: 'lon', nullable: true })
  lon: number | null;

  @Column('text', { name: 'event_type' })
  eventType: string;

  @Column('text', { name: 'event_data_json', nullable: true })
  eventDataJson: string | null;
}
