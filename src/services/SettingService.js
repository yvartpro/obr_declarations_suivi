import { AppSetting } from '../database/index.js';
import {
  DEFAULT_MONITORING_START,
  MONITORING_START_KEY
} from '../domain/declarations.js';
import { ApiError } from '../utils/ApiError.js';
import { isValidIsoDate, todayInTimeZone } from '../utils/dates.js';

class SettingService {
  async getSetting(key) {
    return AppSetting.findOne({ where: { settingKey: key } });
  }

  async getValue(key, fallback = null) {
    const setting = await this.getSetting(key);
    return setting ? setting.parsedValue : fallback;
  }

  async getMonitoringStart() {
    const value = await this.getValue(MONITORING_START_KEY, DEFAULT_MONITORING_START);
    return isValidIsoDate(value) ? value : DEFAULT_MONITORING_START;
  }

  async setValue(key, value, { userId = null, label, valueType = 'string' } = {}) {
    const [setting] = await AppSetting.findOrCreate({
      where: { settingKey: key },
      defaults: {
        settingKey: key,
        value: null,
        valueType,
        label: label || key,
        updatedBy: userId
      }
    });

    setting.setParsedValue(value);
    setting.updatedBy = userId;
    if (label) setting.label = label;
    await setting.save();
    return setting;
  }

  async updateMonitoringStart(value, userId) {
    if (!isValidIsoDate(value)) {
      throw ApiError.unprocessable('La date de début du suivi est invalide.');
    }
    if (value > todayInTimeZone()) {
      throw ApiError.unprocessable(
        'La date de début du suivi ne peut pas être dans le futur.'
      );
    }
    return this.setValue(MONITORING_START_KEY, value, {
      userId,
      label: 'Date de début du suivi',
      valueType: 'date'
    });
  }

  async getAll() {
    const settings = await AppSetting.findAll({
      order: [['settingKey', 'ASC']],
      include: []
    });
    return settings;
  }
}

export default new SettingService();
