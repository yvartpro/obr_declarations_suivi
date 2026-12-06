import { Op } from 'sequelize';
import { Client, Declaration, TaxType } from '../database/index.js';
import { DECLARATION_STATUS, CLIENT_STATUS_VALUES } from '../domain/declarations.js';
import clientService from '../services/ClientService.js';
import settingService from '../services/SettingService.js';
import { ApiError } from '../utils/ApiError.js';
import { todayInTimeZone } from '../utils/dates.js';
import { parsePagination, paginationMeta, toPositiveInt } from '../utils/pagination.js';
import { sendSuccess } from '../utils/responses.js';

function serializeClient(client, { onlyActiveTaxes = false } = {}) {
  const json = client.toJSON();
  json.taxTypes = (json.taxTypes ?? [])
    .filter((tax) => !onlyActiveTaxes || tax.ClientTax?.isActive)
    .map((tax) => ({
      id: tax.id,
      code: tax.code,
      label: tax.label,
      isActive: tax.ClientTax?.isActive ?? true,
      assignedAt: tax.ClientTax?.assignedAt ?? null
    }));
  json.monitoringStartedAt = json.monitoringStartedAt ?? json.registeredAt ?? null;
  // Alias lisibles conservés pour les écrans et formulaires existants.
  json.monitoringStartDate = json.monitoringStartedAt;
  json.monitoringStart = json.monitoringStartedAt;
  json.effectiveMonitoringStart = json.monitoringStartedAt ?? json.registeredAt ?? null;
  return json;
}

class ClientController {
  async index(req, res) {
    const { page, limit, offset } = parsePagination(req.query);
    const where = {};
    const q = String(req.query.q || '').trim();

    if (q) {
      where[Op.or] = [
        { name: { [Op.like]: `%${q}%` } },
        { registrationNumber: { [Op.like]: `%${q}%` } }
      ];
    }

    if (req.query.status && CLIENT_STATUS_VALUES.includes(req.query.status)) {
      where.status = req.query.status;
    }

    const taxInclude = {
      model: TaxType,
      as: 'taxTypes',
      attributes: ['id', 'code', 'label'],
      through: { attributes: ['isActive', 'assignedAt'], where: { isActive: true } },
      required: Boolean(req.query.taxCode)
    };
    if (req.query.taxCode) taxInclude.where = { code: req.query.taxCode };

    const { rows, count } = await Client.findAndCountAll({
      where,
      include: [taxInclude],
      distinct: true,
      order: [['name', 'ASC']],
      limit,
      offset
    });

    const today = todayInTimeZone();
    const counts = await clientService.countsByClientIds(
      rows.map((client) => client.id),
      { today }
    );

    const data = rows.map((client) => ({
      ...serializeClient(client, { onlyActiveTaxes: true }),
      counts: counts.get(String(client.id)) ?? {
        total: 0,
        paid: 0,
        declared: 0,
        todo: 0,
        overdue: 0
      }
    }));

    // Le début de suivi global reste exposé comme repère de reporting ; il ne
    // filtre jamais les obligations propres à chaque client.
    const monitoringStart = await settingService.getMonitoringStart();

    return sendSuccess(res, data, {
      ...paginationMeta({ page, limit, count }),
      monitoringStart,
      filters: {
        q,
        status: req.query.status || null,
        taxCode: req.query.taxCode || null
      }
    });
  }

  async show(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Client introuvable.');

    const client = await clientService.findById(id);
    if (!client) throw ApiError.notFound('Client introuvable.');

    // Le suivi du client est la seule borne qui compte pour ses obligations.
    const monitoringStart = client.monitoringStartedAt ?? client.registeredAt;
    const today = todayInTimeZone();
    const declarations = await Declaration.findAll({
      where: { clientId: id, dueDate: { [Op.gte]: monitoringStart } },
      include: [{ model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label'] }],
      order: [
        ['dueDate', 'DESC'],
        ['id', 'DESC']
      ]
    });

    const open = declarations.filter(
      (declaration) => declaration.status !== DECLARATION_STATUS.DECLARE_PAYE
    );
    const overdue = open.filter((declaration) => declaration.dueDate < today);
    const upcoming = open
      .filter((declaration) => declaration.dueDate >= today)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 10);
    const outstanding = [...open].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const completed = declarations
      .filter((declaration) => declaration.status === DECLARATION_STATUS.DECLARE_PAYE)
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .slice(0, 20);

    const serialized = serializeClient(client);

    return sendSuccess(res, {
      client: serialized,
      monitoringStart,
      monitoringStartedAt: monitoringStart,
      monitoringStartDate: monitoringStart,
      today,
      stats: {
        total: declarations.length,
        open: open.length,
        overdue: overdue.length,
        paid: declarations.length - open.length,
        taxes: serialized.taxTypes.filter((tax) => tax.isActive).length
      },
      upcoming,
      outstanding,
      completed,
      declarations
    });
  }

  async store(req, res) {
    const client = await clientService.create(req.body, { userId: req.user.id });
    return sendSuccess(res, serializeClient(client), undefined, 201);
  }

  async update(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Client introuvable.');
    const client = await clientService.update(id, req.body, { userId: req.user.id });
    return sendSuccess(res, serializeClient(client));
  }

  async status(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Client introuvable.');
    const client = await clientService.setStatus(id, req.body.status, {
      userId: req.user.id,
      reason: req.body.reason
    });
    return sendSuccess(res, serializeClient(client));
  }

  async backfillPreview(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Client introuvable.');
    const preview = await clientService.previewBackfill({
      clientId: id,
      taxTypeId: req.query.taxTypeId ? Number(req.query.taxTypeId) : null,
      from: req.query.from,
      to: req.query.to
    });
    return sendSuccess(res, preview);
  }

  async backfill(req, res) {
    const id = toPositiveInt(req.params.id);
    if (!id) throw ApiError.notFound('Client introuvable.');
    const result = await clientService.backfill(
      {
        clientId: id,
        taxTypeId: req.body.taxTypeId ?? null,
        from: req.body.from,
        to: req.body.to,
        confirm: req.body.confirm,
        reason: req.body.reason
      },
      { userId: req.user.id }
    );
    return sendSuccess(res, result, undefined, 201);
  }
}

export default new ClientController();
