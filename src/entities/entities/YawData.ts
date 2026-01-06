import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('yaw_data')
export class YawData {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number | null;

  @Column('integer', { name: 'systemtime' })
  systemtime: number;

  @Column('real', { name: 'yaw' })
  yaw: number;
}
