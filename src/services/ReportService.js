import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Client, Declaration, TaxType } from '../database/index.js';
import {
  DECLARATION_STATUS,
  DECLARATION_STATUS_LABELS
} from '../domain/declarations.js';
import { FRENCH_MONTHS } from '../domain/taxCatalog.js';
import { todayInTimeZone } from '../utils/dates.js';
import settingService from './SettingService.js';

const CLIENT_STATUS_LABELS = { active: 'Actif', suspended: 'Suspendu' };

function emptyCounts() {
  return { total: 0, paid: 0, declared: 0, todo: 0, overdue: 0 };
}

function percentage(part, total) {
  return total ? Math.round((part * 10000) / total) / 100 : 0;
}

function serializeDeclaration(declaration, today) {
  const dueDate = declaration.dueDate;
  const daysLate =
    declaration.status !== DECLARATION_STATUS.DECLARE_PAYE && dueDate < today
      ? Math.round(
          (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86400000
        )
      : 0;
  return {
    id: declaration.id,
    client: declaration.client,
    taxType: declaration.taxType,
    periodKey: declaration.periodKey,
    periodLabel: declaration.periodLabel,
    dueDate,
    status: declaration.status,
    statusLabel: DECLARATION_STATUS_LABELS[declaration.status],
    declaredAt: declaration.declaredAt,
    paidAt: declaration.paidAt,
    daysLate
  };
}

class ReportService {
  async build({ year, scope = 'monitored' }) {
    const today = todayInTimeZone();
    const monitoringStart = await settingService.getMonitoringStart();
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    // Le rapport couvre l'année civile ; le périmètre « monitored » applique
    // ensuite la date de suivi propre à chaque client.
    const from = yearStart;
    const to = yearEnd;

    const declarations = await Declaration.findAll({
      where: {
        dueDate: { [Op.gte]: from, [Op.lte]: to },
        ...(scope === 'monitored'
          ? {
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
            }
          : {})
      },
      include: [
        {
          model: Client,
          as: 'client',
          attributes: ['id', 'name', 'registrationNumber', 'status', 'monitoringStartedAt'],
          required: true
        },
        {
          model: TaxType,
          as: 'taxType',
          attributes: ['id', 'code', 'label', 'sortOrder'],
          required: true
        }
      ],
      order: [
        ['dueDate', 'ASC'],
        ['id', 'ASC']
      ]
    });

    const clients = await Client.findAll({
      attributes: ['id', 'name', 'registrationNumber', 'status', 'registeredAt'],
      order: [['name', 'ASC']]
    });
    const taxTypes = await TaxType.findAll({ order: [['sortOrder', 'ASC']] });

    const totals = emptyCounts();
    const byTaxMap = new Map(
      taxTypes.map((tax) => [
        tax.code,
        {
          code: tax.code,
          label: tax.label,
          total: 0,
          paid: 0,
          declared: 0,
          todo: 0,
          overdue: 0,
          rate: 0
        }
      ])
    );
    const monthlyMap = new Map(
      FRENCH_MONTHS.map((label, index) => [
        index + 1,
        {
          month: index + 1,
          label: label.charAt(0).toUpperCase() + label.slice(1),
          total: 0,
          paid: 0,
          declared: 0,
          todo: 0,
          overdue: 0
        }
      ])
    );
    const clientMap = new Map(
      clients.map((client) => [
        String(client.id),
        {
          id: client.id,
          name: client.name,
          registrationNumber: client.registrationNumber,
          status: client.status,
          statusLabel: CLIENT_STATUS_LABELS[client.status],
          total: 0,
          paid: 0,
          declared: 0,
          todo: 0,
          overdue: 0,
          rate: 0
        }
      ])
    );

    const outstanding = [];
    const overdue = [];
    const completed = [];

    for (const declaration of declarations) {
      const isPaid = declaration.status === DECLARATION_STATUS.DECLARE_PAYE;
      const isOverdue = !isPaid && declaration.dueDate < today;
      const month = Number(declaration.dueDate.slice(5, 7));

      totals.total += 1;
      if (isPaid) totals.paid += 1;
      else if (declaration.status === DECLARATION_STATUS.DECLARE) totals.declared += 1;
      else totals.todo += 1;
      if (isOverdue) totals.overdue += 1;

      const tax = byTaxMap.get(declaration.taxType.code);
      if (tax) {
        tax.total += 1;
        if (isPaid) tax.paid += 1;
        else if (declaration.status === DECLARATION_STATUS.DECLARE) tax.declared += 1;
        else tax.todo += 1;
        if (isOverdue) tax.overdue += 1;
      }

      const monthEntry = monthlyMap.get(month);
      if (monthEntry) {
        monthEntry.total += 1;
        if (isPaid) monthEntry.paid += 1;
        else if (declaration.status === DECLARATION_STATUS.DECLARE) monthEntry.declared += 1;
        else monthEntry.todo += 1;
        if (isOverdue) monthEntry.overdue += 1;
      }

      const clientEntry = clientMap.get(String(declaration.clientId));
      if (clientEntry) {
        clientEntry.total += 1;
        if (isPaid) clientEntry.paid += 1;
        else if (declaration.status === DECLARATION_STATUS.DECLARE) clientEntry.declared += 1;
        else clientEntry.todo += 1;
        if (isOverdue) clientEntry.overdue += 1;
      }

      const row = serializeDeclaration(declaration, today);
      if (isPaid) completed.push(row);
      else {
        outstanding.push(row);
        if (isOverdue) overdue.push(row);
      }
    }

    for (const entry of byTaxMap.values()) entry.rate = percentage(entry.paid, entry.total);
    for (const entry of clientMap.values()) entry.rate = percentage(entry.paid, entry.total);

    return {
      year,
      scope,
      from,
      to,
      today,
      monitoringStart,
      totals: {
        ...totals,
        completionRate: percentage(totals.paid, totals.total),
        declarations: totals.total,
        clients: clients.length,
        activeClients: clients.filter((client) => client.status === 'active').length
      },
      byTax: [...byTaxMap.values()],
      monthly: [...monthlyMap.values()].map((entry) => ({
        ...entry,
        rate: percentage(entry.paid, entry.total)
      })),
      clients: [...clientMap.values()],
      outstanding: outstanding.slice(0, 500),
      overdue: overdue.slice(0, 500),
      completed: completed.slice(0, 500)
    };
  }

  toCsvRows(report, type) {
    const declarationRows = (rows) =>
      rows.map((row) => [
        row.client?.name ?? '',
        row.client?.registrationNumber ?? '',
        row.taxType?.label ?? '',
        row.periodLabel,
        row.dueDate,
        row.statusLabel,
        row.declaredAt ?? '',
        row.paidAt ?? '',
        row.daysLate || ''
      ]);

    switch (type) {
      case 'clients':
        return {
          headers: [
            'Client',
            'N° OBR/extranet',
            'Statut',
            'Total',
            'À faire',
            'Déclaré',
            'En retard',
            'Payées',
            'Taux de clôture (%)'
          ],
          rows: report.clients.map((row) => [
            row.name,
            row.registrationNumber,
            row.statusLabel,
            row.total,
            row.todo,
            row.declared,
            row.overdue,
            row.paid,
            row.rate
          ])
        };
      case 'by-tax':
        return {
          headers: ['Taxe', 'Total', 'À faire', 'Déclaré', 'En retard', 'Payées', 'Taux (%)'],
          rows: report.byTax.map((row) => [
            row.label,
            row.total,
            row.todo,
            row.declared,
            row.overdue,
            row.paid,
            row.rate
          ])
        };
      case 'overdue':
        return {
          headers: [
            'Client',
            'N° OBR/extranet',
            'Taxe',
            'Période',
            'Échéance',
            'Statut',
            'Déclarée le',
            'Payée le',
            'Jours de retard'
          ],
          rows: declarationRows(report.overdue)
        };
      case 'completed':
        return {
          headers: [
            'Client',
            'N° OBR/extranet',
            'Taxe',
            'Période',
            'Échéance',
            'Statut',
            'Déclarée le',
            'Payée le',
            'Jours de retard'
          ],
          rows: declarationRows(report.completed)
        };
      case 'outstanding':
      default:
        return {
          headers: [
            'Client',
            'N° OBR/extranet',
            'Taxe',
            'Période',
            'Échéance',
            'Statut',
            'Déclarée le',
            'Payée le',
            'Jours de retard'
          ],
          rows: declarationRows(report.outstanding)
        };
    }
  }
}

export default new ReportService();
