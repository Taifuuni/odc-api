import { Column, Entity } from 'typeorm';

@Entity('frames')
export class Frames {
  @Column('integer', { primary: true, name: 'system_time' })
  systemTime: number;

  @Column('text', { name: 'image_name' })
  imageName: string;
}
