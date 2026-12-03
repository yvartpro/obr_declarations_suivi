import { Op } from 'sequelize';
import {
  Client,
  ClientTax,
  Declaration,
  TaxType,
  User
} from '../database/index.js';
import { sequelize } from '../config/database.js';
import { ApiError } from '../utils/ApiError.js';
import { todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';
import declarationService from './DeclarationService.js';

class ClientService {
  async findById(id) {
    return Client.findByPk(id, {
      include: [
        {
          model: TaxType,
          as: 'taxTypes',
          through: { attributes: ['isActive', 'assignedAt'] },
          required: false
        },
        { model: User, as: 'creator', attributes: ['id', 'name'] }
      ]
    });
  }

  async assertTaxCodes(taxCodes, { transaction } = {}) {
    const uniqueCodes = [...new Set(taxCodes)];
    const taxTypes = await TaxType.findAll({
      where: { code: { [Op.in]: uniqueCodes } },
      transaction
    });
    if (taxTypes.length !== uniqueCodes.length) {
      const found = new Set(taxTypes.map((tax) => tax.code));
      const unknown = uniqueCodes.filter((code) => !found.has(code));
      throw ApiError.unprocessable('Taxe inconnue.', { taxCodes: unknown });
    }
    return taxTypes;
  }

  async syncTaxAssignments(clientId, taxCodes, { transaction, userId }) {
    const taxTypes = await this.assertTaxCodes(taxCodes, { transaction });
    const desiredIds = new Set(taxTypes.map((tax) => tax.id));
    const existing = await ClientTax.findAll({
      where: { clientId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const existingByTaxId = new Map(existing.map((item) => [item.taxTypeId, item]));
    const today = todayInTimeZone();
    const changes = { added: [], removed: [] };

    for (const tax of taxTypes) {
      const assignment = existingByTaxId.get(tax.id);
      if (!assignment) {
        await ClientTax.create(
          {
            clientId,
            taxTypeId: tax.id,
            isActive: true,
            assignedAt: today
          },
          { transaction }
        );
        changes.added.push(tax.code);
      } else if (!assignment.isActive) {
        await assignment.update({ isActive: true }, { transaction });
        changes.added.push(tax.code);
      }
    }

    for (const assignment of existing) {
      if (!desiredIds.has(assignment.taxTypeId) && assignment.isActive) {
        await assignment.update({ isActive: false }, { transaction });
        changes.removed.push(assignment.taxTypeId);
      }
    }

    return { taxTypes, changes, userId };
  }

  async create(data, { userId }) {
    const today = todayInTimeZone();
    if (data.registeredAt && data.registeredAt > today) {
      throw ApiError.unprocessable("La date d'inscription ne peut pas être dans le futur.");
    }

    let clientId;
    try {
      await sequelize.transaction(async (transaction) => {
        const client = await Client.create(
          {
            name: data.name.trim(),
            registrationNumber: data.registrationNumber.trim(),
            status: data.status ?? 'active',
            registeredAt: data.registeredAt ?? today,
            notes: data.notes?.trim() || null,
            createdBy: userId
          },
          { transaction }
        );
        clientId = client.id;

        const taxCodes = data.taxCodes ?? [];
        if (taxCodes.length) {
          await this.syncTaxAssignments(client.id, taxCodes, { transaction, userId });
        }

        if (client.status === 'active' && taxCodes.length) {
          await declarationService.generateForClient(client.id, {
            userId,
            transaction
          });
        }

        const taxLabels = taxCodes.length ? ` Taxes : ${taxCodes.join(', ')}.` : ' Aucune taxe affectée.';
        await activityService.log(
          {
            userId,
            action: 'client.created',
            entityType: 'client',
            entityId: client.id,
            clientId: client.id,
            description: `Client ajouté : ${client.name} (${client.registrationNumber}).${taxLabels}`,
            metadata: { taxCodes }
          },
          { transaction }
        );
      });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        throw ApiError.conflict('Ce numéro OBR/extranet est déjà enregistré.');
      }
      throw error;
    }

    return this.findById(clientId);
  }

  async update(id, data, { userId }) {
    const client = await Client.findByPk(id);
    if (!client) throw ApiError.notFound('Client introuvable.');

    if (data.registeredAt) {
      const today = todayInTimeZone();
      if (data.registeredAt > today) {
        throw ApiError.unprocessable("La date d'inscription ne peut pas être dans le futur.");
      }
    }

    try {
      await sequelize.transaction(async (transaction) => {
        const changes = {};
        for (const field of ['name', 'registrationNumber', 'registeredAt', 'notes']) {
          if (data[field] !== undefined) {
            const value =
              field === 'notes' ? data[field]?.trim() || null : data[field].trim?.() ?? data[field];
            if (client[field] !== value) {
              changes[field] = { from: client[field], to: value };
              client[field] = value;
            }
          }
        }
        await client.save({ transaction });

        if (Array.isArray(data.taxCodes)) {
          const { changes: taxChanges } = await this.syncTaxAssignments(client.id, data.taxCodes, {
            transaction,
            userId
          });
          changes.taxCodes = taxChanges;
          if (client.status === 'active' && data.taxCodes.length) {
            await declarationService.generateForClient(client.id, {
              userId,
              transaction
            });
          }
        }

        await activityService.log(
          {
            userId,
            action: 'client.updated',
            entityType: 'client',
            entityId: client.id,
            clientId: client.id,
            description: `Fiche client modifiée : ${client.name}.`,
            metadata: changes
          },
          { transaction }
        );
      });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        throw ApiError.conflict('Ce numéro OBR/extranet est déjà utilisé par un autre client.');
      }
      throw error;
    }

    return this.findById(id);
  }

  async setStatus(id, status, { userId }) {
    const client = await Client.findByPk(id);
    if (!client) throw ApiError.notFound('Client introuvable.');
    if (client.status === status) return this.findById(id);

    await sequelize.transaction(async (transaction) => {
      const previous = client.status;
      await client.update({ status }, { transaction });

      if (status === 'active') {
        await declarationService.generateForClient(client.id, {
          userId,
          transaction
        });
      }

      await activityService.log(
        {
          userId,
          action: 'client.status_changed',
          entityType: 'client',
          entityId: client.id,
          clientId: client.id,
          description:
            status === 'active'
              ? `Suivi réactivé : ${client.name}.`
              : `Suivi suspendu : ${client.name}. L'historique est conservé.`,
          metadata: { from: previous, to: status }
        },
        { transaction }
      );
    });

    return this.findById(id);
  }

  async countsByClientIds(clientIds, { monitoringStart = null, today = todayInTimeZone() } = {}) {
    if (!clientIds.length) return new Map();
    const where = { clientId: { [Op.in]: clientIds } };
    if (monitoringStart) where.dueDate = { [Op.gte]: monitoringStart };

    const declarations = await Declaration.findAll({
      attributes: ['clientId', 'status', 'dueDate'],
      where,
      raw: true
    });

    const map = new Map();
    for (const id of clientIds) {
      map.set(String(id), { total: 0, paid: 0, declared: 0, todo: 0, overdue: 0 });
    }
    for (const declaration of declarations) {
      const entry = map.get(String(declaration.clientId));
      if (!entry) continue;
      entry.total += 1;
      if (declaration.status === 'declare_paye') entry.paid += 1;
      else if (declaration.status === 'declare') entry.declared += 1;
      else entry.todo += 1;
      if (declaration.status !== 'declare_paye' && declaration.dueDate < today) {
        entry.overdue += 1;
      }
    }
    return map;
  }
}

export default new ClientService();
