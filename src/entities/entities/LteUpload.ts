import { Column, Entity } from 'typeorm';

@Entity('lte_upload')
export class LteUpload {
  @Column('text', { primary: true, name: 'key' })
  key: string;

  @Column('text', { name: 'value' })
  value: string;
}
