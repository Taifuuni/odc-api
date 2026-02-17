import { DataSource } from 'typeorm';
import { AiEventsVision } from '../../src/entities/entities/AiEventsVision';
import { deleteOldVisionAiEvents } from '../../src/sqlite/aiEvents';
import { initializeDataSource, getAppDataSource } from '../../src/sqlite/index';

describe('aiEvents', () => {
  let dataSource: DataSource;

  beforeEach(async () => {
    await initializeDataSource(':memory:', true, false);
    dataSource = getAppDataSource();
  });

  afterEach(async () => {
    if (dataSource && dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('should delete old vision AI events', async () => {
    const aiEventsRepo = dataSource.getRepository(AiEventsVision);
    const now = Date.now();
    const oldTs = now - 6 * 24 * 60 * 60 * 1000; // 6 days ago
    const newTs = now - 1 * 24 * 60 * 60 * 1000; // 1 day ago

    await aiEventsRepo.save([
      aiEventsRepo.create({ ts: oldTs, eventType: 'old_event' }),
      aiEventsRepo.create({ ts: newTs, eventType: 'new_event' }),
    ]);

    await deleteOldVisionAiEvents(dataSource);

    const remainingEvents = await aiEventsRepo.find();
    expect(remainingEvents.length).toBe(1);
    expect(remainingEvents[0].eventType).toBe('new_event');
  });
});
