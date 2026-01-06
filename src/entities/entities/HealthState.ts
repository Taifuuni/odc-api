import { Column, Entity } from 'typeorm';

@Entity('health_state')
export class HealthState {
  @Column('text', { primary: true, name: 'service_name' })
  serviceName: string;

  @Column('text', { name: 'status' })
  status: string;
}
