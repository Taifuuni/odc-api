import { Column, Entity } from 'typeorm';

@Entity('gateway_requests')
export class GatewayRequests {
  @Column('integer', { primary: true, name: 'jobId' })
  jobId: number;

  @Column('text', { name: 'method' })
  method: string;

  @Column('text', { name: 'url' })
  url: string;

  @Column('text', { name: 'headers' })
  headers: string;

  @Column('text', { name: 'options' })
  options: string;

  @Column('text', { name: 'body', nullable: true })
  body: string | null;

  @Column('real', { name: 'timestamp' })
  timestamp: number;
}
