import { AppSetting } from '../database/index.js';
import {
  DEFAULT_MONITORING_START,
  MONITORING_START_KEY
} from '../domain/declarations.js';

export default class SeedAppSettings {
  static async up() {
    await AppSetting.findOrCreate({
      where: { settingKey: MONITORING_START_KEY },
      defaults: {
        settingKey: MONITORING_START_KEY,
        value: DEFAULT_MONITORING_START,
        valueType: 'date',
        label: 'Date de début du suivi'
      }
    });
  }

  static async down() {
    await AppSetting.destroy({ where: { settingKey: MONITORING_START_KEY } });
  }
}
