import { Column, Entity } from 'typeorm';

@Entity('landmark_proxy_state')
export class LandmarkProxyState {
  @Column('integer', { primary: true, name: 'id' })
  id: number;

  @Column('integer', { name: 'last_scanned_id', default: 0 })
  last_scanned_id: number;
}
