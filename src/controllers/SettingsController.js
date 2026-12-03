import { TaxDeadlineRule, TaxType } from '../database/index.js';
import authService from '../services/AuthService.js';
import activityService from '../services/ActivityService.js';
import declarationService from '../services/DeclarationService.js';
import settingService from '../services/SettingService.js';
import { MONITORING_START_KEY } from '../domain/declarations.js';
import { sendSuccess } from '../utils/responses.js';

class SettingsController {
  async index(req, res) {
    const [monitoringStart, settings, years] = await Promise.all([
      settingService.getMonitoringStart(),
      settingService.getAll(),
      TaxDeadlineRule.findAll({
        attributes: ['scheduleYear'],
        group: ['scheduleYear'],
        order: [['scheduleYear', 'ASC']],
        raw: true
      })
    ]);

    return sendSuccess(res, {
      monitoringStartDate: monitoringStart,
      settings: settings.map((setting) => ({
        key: setting.settingKey,
        value: setting.parsedValue,
        label: setting.label,
        valueType: setting.valueType,
        updatedAt: setting.updatedAt
      })),
      scheduleYears: years.map((row) => Number(row.scheduleYear)),
      profile: req.user.toJSON(),
      session: {
        csrfToken: req.csrfToken,
        expiresAt: req.sessionRecord?.expiresAt
      },
      taxTypesCount: await TaxType.count({ where: { isActive: true } })
    });
  }

  async update(req, res) {
    const { monitoringStartDate, name, email } = req.body;
    let updatedProfile = false;

    if (monitoringStartDate) {
      await settingService.updateMonitoringStart(monitoringStartDate, req.user.id);
      await activityService.log({
        userId: req.user.id,
        action: 'settings.monitoring_start_changed',
        entityType: 'setting',
        entityId: null,
        description: `Date de début du suivi modifiée : ${monitoringStartDate}.`,
        metadata: { key: MONITORING_START_KEY, value: monitoringStartDate }
      });
    }

    if (name || email) {
      await authService.updateProfile(req.user, {
        name: name || req.user.name,
        email: email || req.user.email
      });
      updatedProfile = true;
      await activityService.log({
        userId: req.user.id,
        action: 'settings.profile_updated',
        entityType: 'user',
        entityId: req.user.id,
        description: 'Profil utilisateur mis à jour.'
      });
    }

    return sendSuccess(res, {
      monitoringStartDate: await settingService.getMonitoringStart(),
      profile: req.user.toJSON(),
      updatedProfile
    });
  }

  async generateSchedule(req, res) {
    const year = Number(req.body.year);
    const result = await declarationService.syncYear(year, { userId: req.user.id });
    return sendSuccess(res, result, undefined, 201);
  }

  async activity(req, res) {
    const logs = await activityService.recent(Number(req.query.limit) || 50);
    return sendSuccess(res, logs);
  }
}

export default new SettingsController();
