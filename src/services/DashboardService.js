import { Op } from 'sequelize';
import { Client, Declaration, TaxType, sequelize } from '../database/index.js';
import { DECLARATION_STATUS } from '../domain/declarations.js';
import { addDays, todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';
import settingService from './SettingService.js';

class DashboardService {
  async getOverview() {
    const today = todayInTimeZone();
    const monitoringStart = await settingService.getMonitoringStart();
    const in7 = addDays(today, 7);
    const in30 = addDays(today, 30);

    const activeClientInclude = {
      model: Client,
      as: 'client',
      attributes: [],
      where: { status: 'active' },
      required: true
    };

    // Chaque obligation est bornée par la date de suivi de SON client. La date
    // globale n'est qu'un repère de reporting et ne filtre jamais à sa place.
    const monitored = {
      [Op.and]: [
        sequelize.where(
          sequelize.fn(
            'COALESCE',
            sequelize.col('client.monitoring_started_at'),
            sequelize.col('client.registered_at')
          ),
          { [Op.lte]: sequelize.col('Declaration.due_date') }
        )
      ]
    };
    const open = { status: { [Op.ne]: DECLARATION_STATUS.DECLARE_PAYE } };

    const [
      totalClients,
      activeClients,
      overdue,
      due7,
      due30,
      paid,
      totalDeclarations,
      statusRows,
      upcoming,
      recentActivity
    ] = await Promise.all([
      Client.count(),
      Client.count({ where: { status: 'active' } }),
      Declaration.count({
        where: { ...monitored, ...open, dueDate: { [Op.lt]: today } },
        include: [activeClientInclude]
      }),
      Declaration.count({
        where: {
          ...monitored,
          ...open,
          dueDate: { [Op.gte]: today, [Op.lte]: in7 }
        },
        include: [activeClientInclude]
      }),
      Declaration.count({
        where: {
          ...monitored,
          ...open,
          dueDate: { [Op.gte]: today, [Op.lte]: in30 }
        },
        include: [activeClientInclude]
      }),
      Declaration.count({
        where: { ...monitored, status: DECLARATION_STATUS.DECLARE_PAYE },
        include: [activeClientInclude]
      }),
      Declaration.count({
        where: monitored,
        include: [activeClientInclude]
      }),
      Declaration.findAll({
        attributes: ['status', [Declaration.sequelize.fn('COUNT', Declaration.sequelize.col('Declaration.id')), 'count']],
        where: monitored,
        include: [activeClientInclude],
        group: ['status'],
        raw: true
      }),
      Declaration.findAll({
        where: {
          ...monitored,
          status: { [Op.ne]: DECLARATION_STATUS.DECLARE_PAYE }
        },
        include: [
          {
            model: Client,
            as: 'client',
            attributes: ['id', 'name', 'registrationNumber', 'status', 'monitoringStartedAt'],
            where: { status: 'active' },
            required: true
          },
          { model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label'] }
        ],
        order: [
          ['dueDate', 'ASC'],
          ['id', 'ASC']
        ],
        limit: 10
      }),
      activityService.recent(8)
    ]);

    const counts = { a_faire: 0, declare: 0, declare_paye: 0 };
    for (const row of statusRows) counts[row.status] = Number(row.count);

    return {
      asOf: today,
      monitoringStart,
      counts: {
        totalClients,
        activeClients,
        suspendedClients: totalClients - activeClients,
        overdue,
        dueWithin7Days: due7,
        dueWithin30Days: due30,
        paid,
        totalDeclarations,
        ...counts
      },
      upcoming,
      recentActivity
    };
  }
}

export default new DashboardService();
