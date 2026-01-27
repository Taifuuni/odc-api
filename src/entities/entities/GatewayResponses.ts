import { Column, Entity } from 'typeorm';

@Entity('gateway_responses')
export class GatewayResponses {
  @Column('integer', { primary: true, name: 'jobId' })
  jobId: number;

  @Column('integer', { name: 'status' })
  status: number;

  @Column('text', { name: 'statusText' })
  statusText: string;

  @Column('text', { name: 'headers' })
  headers: string;

  @Column('text', { name: 'body' })
  body: string;

  @Column('text', { name: 'url' })
  url: string;

  @Column('real', { name: 'timestamp' })
  timestamp: number;
}
