import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Client, Declaration, TaxType } from '../database/index.js';
import {
  DECLARATION_STATUS,
  DECLARATION_STATUS_LABELS,
  DECLARATION_STATUS_VALUES
} from '../domain/declarations.js';
import declarationService from '../services/DeclarationService.js';
import settingService from '../services/SettingService.js';
import { ApiError } from '../utils/ApiError.js';
import { sendCsv } from '../utils/csv.js';
import { addDays, isValidIsoDate, todayInTimeZone } from '../utils/dates.js';
import { paginationMeta, parsePagination, toPositiveInt } from '../utils/pagination.js';
import { sendSuccess } from '../utils/responses.js';

const relationIncludes = [
  {
    model: Client,
    as: 'client',
    attributes: ['id', 'name', 'registrationNumber', 'status']
  },
  {
    model: TaxType,
    as: 'taxType',
    attributes: ['id', 'code', 'label', 'paymentRequired']
  }
];

function monitoredScopeWhere() {
  return sequelize.where(
    sequelize.fn(
      'COALESCE',
      sequelize.col('client.monitoring_started_at'),
      sequelize.col('client.registered_at')
    ),
    { [Op.lte]: sequelize.col('Declaration.due_date') }
  );
}

class DeclarationController {
  async buildWhere(req) {
    const where = {};
    const monitoringStart = await settingService.getMonitoringStart();
    const scope = req.query.scope === 'all' ? 'all' : 'monitored';

    let dueFrom = null;
    let dueTo = null;

    if (req.query.clientId) {
      const clientId = toPositiveInt(req.query.clientId);
      if (!clientId) throw ApiError.badRequest('Client invalide.');
      where.clientId = clientId;
    }
    if (req.query.taxTypeId) {
      const taxTypeId = toPositiveInt(req.query.taxTypeId);
      if (!taxTypeId) throw ApiError.badRequest('Taxe invalide.');
      where.taxTypeId = taxTypeId;
    }
    if (req.query.status) {
      if (!DECLARATION_STATUS_VALUES.includes(req.query.status)) {
        throw ApiError.badRequest('Statut de déclaration invalide.');
      }
      where.status = req.query.status;
    }
    if (req.query.periodYear) {
      if (!/^\d{4}$/.test(req.query.periodYear)) {
        throw ApiError.badRequest('Période invalide.');
      }
      where.periodKey = { [Op.like]: `${req.query.periodYear}%` };
    }
    if (req.query.dueFrom) {
      if (!isValidIsoDate(req.query.dueFrom)) throw ApiError.badRequest('Date de début invalide.');
      if (!dueFrom || req.query.dueFrom > dueFrom) dueFrom = req.query.dueFrom;
    }
    if (req.query.dueTo) {
      if (!isValidIsoDate(req.query.dueTo)) throw ApiError.badRequest('Date de fin invalide.');
      dueTo = req.query.dueTo;
    }
    if (dueFrom || dueTo) {
      where.dueDate = {};
      if (dueFrom) where.dueDate[Op.gte] = dueFrom;
      if (dueTo) where.dueDate[Op.lte] = dueTo;
    }

    const q = String(req.query.q || '').trim();
    if (q) {
      const [clients, taxes] = await Promise.all([
        Client.findAll({
          attributes: ['id'],
          where: {
            [Op.or]: [
              { name: { [Op.like]: `%${q}%` } },
              { registrationNumber: { [Op.like]: `%${q}%` } }
            ]
          }
        }),
        TaxType.findAll({
          attributes: ['id'],
          where: {
            [Op.or]: [
              { label: { [Op.like]: `%${q}%` } },
              { code: { [Op.like]: `%${q}%` } }
            ]
          }
        })
      ]);
      const or = [{ periodLabel: { [Op.like]: `%${q}%` } }];
      if (clients.length) or.push({ clientId: { [Op.in]: clients.map((c) => c.id) } });
      if (taxes.length) or.push({ taxTypeId: { [Op.in]: taxes.map((t) => t.id) } });
      where[Op.or] = or;
    }

    return { where, scope, monitoringStart, q };
  }

  async index(req, res) {
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25 });
    const { where, scope, monitoringStart } = await this.buildWhere(req);
    const today = todayInTimeZone();

    // Enforce per-client monitoring start when viewing monitored scope.
    if (scope === 'monitored') {
      where[Op.and] = [...(where[Op.and] || []), monitoredScopeWhere()];
    }

    const sort = req.query.sort || 'due_asc';
    const orderMap = {
      due_asc: [
        ['dueDate', 'ASC'],
        ['clientId', 'ASC']
      ],
      due_desc: [
        ['dueDate', 'DESC'],
        ['clientId', 'ASC']
      ],
      updated: [['updatedAt', 'DESC']],
      client: [
        [{ model: Client, as: 'client' }, 'name', 'ASC'],
        ['dueDate', 'ASC']
      ]
    };

    const [rows, count, countRows] = await Promise.all([
      Declaration.findAll({
        where,
        include: relationIncludes,
        order: orderMap[sort] ?? orderMap.due_asc,
        limit,
        offset
      }),
      Declaration.count({ where, include: [{ model: Client, as: 'client', attributes: [], required: true }] }),
      Declaration.findAll({
        where,
        include: [{ model: Client, as: 'client', attributes: [], required: true }],
        attributes: ['status', 'dueDate'],
        raw: true
      })
    ]);

    const counts = {
      total: countRows.length,
      overdue: 0,
      todo: 0,
      declared: 0,
      paid: 0,
      dueWithin7Days: 0
    };
    const in7 = addDays(today, 7);
    for (const row of countRows) {
      if (row.status === DECLARATION_STATUS.A_FAIRE) counts.todo += 1;
      if (row.status === DECLARATION_STATUS.DECLARE) counts.declared += 1;
      if (row.status === DECLARATION_STATUS.DECLARE_PAYE) counts.paid += 1;
      if (row.status !== DECLARATION_STATUS.DECLARE_PAYE) {
        if (row.dueDate < today) counts.overdue += 1;
        else if (row.dueDate <= in7) counts.dueWithin7Days += 1;
      }
    }

    return sendSuccess(res, rows, {
      ...paginationMeta({ page, limit, count }),
      counts,
      monitoringStart,
      scope,
      today,
      sort
    });
  }

  async show(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Déclaration introuvable.');
    const declaration = await declarationService.findById(id);
    if (!declaration) throw ApiError.notFound('Déclaration introuvable.');
    return sendSuccess(res, declaration);
  }

  async status(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Déclaration introuvable.');
    const declaration = await declarationService.updateStatus(id, req.body, {
      userId: req.user.id
    });
    return sendSuccess(res, declaration);
  }

  async update(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Déclaration introuvable.');
    const declaration = await declarationService.updateDetails(id, req.body, {
      userId: req.user.id
    });
    return sendSuccess(res, declaration);
  }

  async store(req, res) {
    const declaration = await declarationService.createManual(req.body, {
      userId: req.user.id
    });
    return sendSuccess(res, declaration, undefined, 201);
  }

  async availablePeriods(req, res) {
    const periods = await declarationService.availablePeriods({
      clientId: Number(req.query.clientId),
      taxTypeId: Number(req.query.taxTypeId)
    });
    return sendSuccess(res, periods);
  }

  async export(req, res) {
    const { where, scope } = await this.buildWhere(req);
    if (scope === 'monitored') {
      where[Op.and] = [...(where[Op.and] || []), monitoredScopeWhere()];
    }
    const rows = await Declaration.findAll({
      where,
      include: relationIncludes,
      order: [
        ['dueDate', 'ASC'],
        ['clientId', 'ASC']
      ],
      limit: 5000
    });

    const today = todayInTimeZone();
    return sendCsv(
      res,
      `declarations-${today}.csv`,
      [
        'Client',
        'N° OBR/extranet',
        'Taxe',
        'Période',
        'Échéance',
        'Statut',
        'Déclarée le',
        'Payée le',
        'Jours de retard',
        'Notes'
      ],
      rows.map((row) => {
        const isPaid = row.status === DECLARATION_STATUS.DECLARE_PAYE;
        const daysLate =
          !isPaid && row.dueDate < today
            ? Math.round(
                (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${row.dueDate}T00:00:00Z`)) /
                  86400000
              )
            : 0;
        return [
          row.client?.name ?? '',
          row.client?.registrationNumber ?? '',
          row.taxType?.label ?? '',
          row.periodLabel,
          row.dueDate,
          DECLARATION_STATUS_LABELS[row.status],
          row.declaredAt ?? '',
          row.paidAt ?? '',
          daysLate || '',
          row.notes ?? ''
        ];
      })
    );
  }
}

export default new DeclarationController();
