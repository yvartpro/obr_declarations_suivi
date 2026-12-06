import { Op } from 'sequelize';
import { Client, Declaration, TaxType, sequelize } from '../database/index.js';
import { DECLARATION_STATUS } from '../domain/declarations.js';
import { addDays, todayInTimeZone } from '../utils/dates.js';
import settingService from './SettingService.js';

class CalendarService {
  async getSummary() {
    const today = todayInTimeZone();
    const monitoringStart = await settingService.getMonitoringStart();
    const weekEnd = addDays(today, 7);
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthEnd = addDays(`${addDays(monthStart, 32).slice(0, 7)}-01`, -1);

    const monitoredWhere = sequelize.where(
      sequelize.fn(
        'COALESCE',
        sequelize.col('client.monitoring_started_at'),
        sequelize.col('client.registered_at')
      ),
      { [Op.lte]: sequelize.col('Declaration.due_date') }
    );

    const base = {
      status: { [Op.ne]: DECLARATION_STATUS.DECLARE_PAYE },
      [Op.and]: [monitoredWhere]
    };
    const include = [
      {
        model: Client,
        as: 'client',
        attributes: [],
        where: { status: 'active' },
        required: true
      }
    ];

    const [overdue, todayCount, week, month] = await Promise.all([
      Declaration.count({
        where: {
          ...base,
          dueDate: { [Op.lt]: today }
        },
        include
      }),
      Declaration.count({ where: { ...base, dueDate: today }, include }),
      Declaration.count({
        where: {
          ...base,
          dueDate: { [Op.gte]: today, [Op.lte]: weekEnd }
        },
        include
      }),
      Declaration.count({
        where: {
          ...base,
          dueDate: { [Op.gte]: monthStart, [Op.lte]: monthEnd }
        },
        include
      })
    ]);

    return {
      asOf: today,
      monitoringStart,
      overdue,
      dueToday: todayCount,
      thisWeek: week,
      thisMonth: month
    };
  }

  async list({ from, to, taxCode = null, clientId = null, includePaid = false, status = null }) {
    const today = todayInTimeZone();
    const monitoringStart = await settingService.getMonitoringStart();

    const where = {
      dueDate: { [Op.gte]: from, [Op.lte]: to },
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
    if (status) where.status = status;
    else if (!includePaid) where.status = { [Op.ne]: DECLARATION_STATUS.DECLARE_PAYE };
    if (clientId) where.clientId = clientId;

    const taxInclude = {
      model: TaxType,
      as: 'taxType',
      attributes: ['id', 'code', 'label'],
      required: Boolean(taxCode)
    };
    if (taxCode) taxInclude.where = { code: taxCode };

    const items = await Declaration.findAll({
      where,
      include: [
        {
          model: Client,
          as: 'client',
          attributes: ['id', 'name', 'registrationNumber', 'status'],
          where: { status: 'active' },
          required: true
        },
        taxInclude
      ],
      order: [
        ['dueDate', 'ASC'],
        ['clientId', 'ASC'],
        ['taxTypeId', 'ASC']
      ]
    });

    return { from, to, today, items };
  }
}

export default new CalendarService();
