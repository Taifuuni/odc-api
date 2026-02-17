import { DataSource } from 'typeorm';
import { Plugins } from '../../src/entities/entities/Plugins';
import { loadPluginsToDb, PluginState } from '../../src/sqlite/plugins';
import { initializeDataSource, getAppDataSource } from '../../src/sqlite/index';

describe('plugins', () => {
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

  it('should load plugins into the database', async () => {
    const pluginRepo = dataSource.getRepository(Plugins);
    await pluginRepo.clear();

    const allplugins = ['plugin1', 'plugin2'];

    await loadPluginsToDb(dataSource, allplugins);
    const plugins = await pluginRepo.find();

    expect(plugins.length).toBe(2);
    expect(plugins.map(p => p.plugin)).toContain('plugin1');
    expect(plugins.map(p => p.plugin)).toContain('plugin2');
    expect(plugins.every(p => p.state === PluginState.DISABLED)).toBe(true);
  });

  it('should not overwrite existing plugins', async () => {
    const pluginRepo = dataSource.getRepository(Plugins);
    await pluginRepo.clear();
    await pluginRepo.save(
      pluginRepo.create({ plugin: 'plugin1', state: PluginState.ENABLED }),
    );

    const allplugins = ['plugin1', 'plugin2'];
    await loadPluginsToDb(dataSource, allplugins);

    const result = await pluginRepo.findOneBy({ plugin: 'plugin1' });
    expect(result?.state).toBe(PluginState.ENABLED);

    const result2 = await pluginRepo.findOneBy({ plugin: 'plugin2' });
    expect(result2?.state).toBe(PluginState.DISABLED);
  });
});
