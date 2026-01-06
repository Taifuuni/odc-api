import { Column, Entity } from 'typeorm';

@Entity('deviceInfo')
export class DeviceInfo {
  @Column('text', { primary: true, name: 'key' })
  key: string;

  @Column('text', { name: 'value' })
  value: string;
}
