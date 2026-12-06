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

/**
 * Le champ persistant est `monitoringStartedAt`. L'API accepte aussi
 * `monitoringStartDate` comme alias lisible pour rester compatible avec les
 * formulaires existants.
 */
function requestedMonitoringStart(data, fallback = null) {
  if (data.monitoringStartedAt !== undefined) return data.monitoringStartedAt;
  if (data.monitoringStartDate !== undefined) return data.monitoringStartDate;
  return fallback;
}

function effectiveStart(client) {
  return client.monitoringStartedAt ?? client.registeredAt;
}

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
      where: { code: { [Op.in]: uniqueCodes }, archivedAt: null },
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

  #validateLifecycleDates(
    { registeredAt, monitoringStartedAt },
    { allowMonitoringBeforeRegistration = false } = {}
  ) {
    const today = todayInTimeZone();
    if (registeredAt && registeredAt > today) {
      throw ApiError.unprocessable("La date d'inscription ne peut pas être dans le futur.");
    }
    if (monitoringStartedAt && monitoringStartedAt > today) {
      throw ApiError.unprocessable("La date de début du suivi ne peut pas être dans le futur.");
    }
    if (
      registeredAt &&
      monitoringStartedAt &&
      monitoringStartedAt < registeredAt &&
      !allowMonitoringBeforeRegistration
    ) {
      throw ApiError.unprocessable(
        "La date de début du suivi ne peut pas être antérieure à la date d'inscription."
      );
    }
  }

  async create(data, { userId }) {
    const today = todayInTimeZone();
    const registeredAt = data.registeredAt ?? today;
    // Par défaut, le suivi démarre le jour de l'inscription (elle-même par
    // défaut aujourd'hui) : on ne crée jamais d'obligation antérieure.
    const monitoringStartedAt = requestedMonitoringStart(data, registeredAt);
    this.#validateLifecycleDates(
      { registeredAt, monitoringStartedAt },
      { allowMonitoringBeforeRegistration: Boolean(data.allowMonitoringBeforeRegistration) }
    );

    let clientId;
    try {
      await sequelize.transaction(async (transaction) => {
        const client = await Client.create(
          {
            name: data.name.trim(),
            registrationNumber: data.registrationNumber.trim(),
            status: data.status ?? 'active',
            registeredAt,
            monitoringStartedAt,
            monitoringStartReason: data.monitoringStartReason?.trim() || null,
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
            after: {
              registeredAt,
              monitoringStartedAt,
              status: client.status,
              taxCodes
            },
            metadata: { taxCodes, registeredAt, monitoringStartedAt }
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

    const nextRegisteredAt = data.registeredAt ?? client.registeredAt;
    const nextMonitoringStart = requestedMonitoringStart(data, client.monitoringStartedAt);
    this.#validateLifecycleDates(
      { registeredAt: nextRegisteredAt, monitoringStartedAt: nextMonitoringStart },
      { allowMonitoringBeforeRegistration: Boolean(data.allowMonitoringBeforeRegistration) }
    );

    try {
      await sequelize.transaction(async (transaction) => {
        const before = {
          name: client.name,
          registrationNumber: client.registrationNumber,
          registeredAt: client.registeredAt,
          monitoringStartedAt: client.monitoringStartedAt,
          monitoringStartReason: client.monitoringStartReason,
          status: client.status,
          notes: client.notes
        };
        const changes = {};

        if (data.name !== undefined && data.name.trim() !== client.name) {
          changes.name = { from: client.name, to: data.name.trim() };
          client.name = data.name.trim();
        }
        if (
          data.registrationNumber !== undefined &&
          data.registrationNumber.trim() !== client.registrationNumber
        ) {
          changes.registrationNumber = {
            from: client.registrationNumber,
            to: data.registrationNumber.trim()
          };
          client.registrationNumber = data.registrationNumber.trim();
        }
        if (data.registeredAt !== undefined && data.registeredAt !== client.registeredAt) {
          changes.registeredAt = { from: client.registeredAt, to: data.registeredAt };
          client.registeredAt = data.registeredAt;
        }
        if (
          nextMonitoringStart !== undefined &&
          nextMonitoringStart !== client.monitoringStartedAt
        ) {
          changes.monitoringStartedAt = {
            from: client.monitoringStartedAt,
            to: nextMonitoringStart
          };
          client.monitoringStartedAt = nextMonitoringStart;
        }
        if (data.monitoringStartReason !== undefined) {
          const reasonValue = data.monitoringStartReason?.trim() || null;
          if (reasonValue !== client.monitoringStartReason) {
            changes.monitoringStartReason = {
              from: client.monitoringStartReason,
              to: reasonValue
            };
            client.monitoringStartReason = reasonValue;
          }
        }
        if (data.notes !== undefined) {
          const notesValue = data.notes?.trim() || null;
          if (notesValue !== client.notes) {
            changes.notes = { from: client.notes, to: notesValue };
            client.notes = notesValue;
          }
        }
        await client.save({ transaction });

        let generated = null;
        if (Array.isArray(data.taxCodes)) {
          const { changes: taxChanges } = await this.syncTaxAssignments(client.id, data.taxCodes, {
            transaction,
            userId
          });
          changes.taxCodes = taxChanges;
          if (client.status === 'active' && data.taxCodes.length) {
            generated = await declarationService.generateForClient(client.id, {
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
            reason: data.reason?.trim() || null,
            before,
            after: {
              name: client.name,
              registrationNumber: client.registrationNumber,
              registeredAt: client.registeredAt,
              monitoringStartedAt: client.monitoringStartedAt,
              monitoringStartReason: client.monitoringStartReason,
              status: client.status,
              notes: client.notes
            },
            metadata: { changes, generated }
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

  async setStatus(id, status, { userId, reason } = {}) {
    const client = await Client.findByPk(id);
    if (!client) throw ApiError.notFound('Client introuvable.');
    if (client.status === status) return this.findById(id);

    await sequelize.transaction(async (transaction) => {
      const previous = client.status;
      await client.update({ status }, { transaction });

      let generated = null;
      if (status === 'active') {
        // La réactivation repart de la date de suivi du client, jamais avant.
        generated = await declarationService.generateForClient(client.id, {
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
          reason: reason?.trim() || null,
          before: { status: previous },
          after: { status },
          metadata: { from: previous, to: status, generated }
        },
        { transaction }
      );
    });

    return this.findById(id);
  }

  /** Prévisualise un rattrapage sans écriture. */
  async previewBackfill({ clientId, taxTypeId = null, from, to }) {
    return declarationService.previewBackfill({ clientId, taxTypeId, from, to });
  }

  /** Rattrapage historique confirmé, réservé aux administrateurs. */
  async backfill({ clientId, taxTypeId = null, from, to, confirm, reason }, { userId }) {
    return declarationService.backfill(
      { clientId, taxTypeId, from, to, confirm, reason },
      { userId }
    );
  }

  async countsByClientIds(clientIds, { today = todayInTimeZone() } = {}) {
    if (!clientIds.length) return new Map();

    const [clients, declarations] = await Promise.all([
      Client.findAll({
        attributes: ['id', 'registeredAt', 'monitoringStartedAt'],
        where: { id: { [Op.in]: clientIds } },
        raw: true
      }),
      Declaration.findAll({
        attributes: ['clientId', 'status', 'dueDate'],
        where: { clientId: { [Op.in]: clientIds } },
        raw: true
      })
    ]);

    const startByClient = new Map(
      clients.map((client) => [
        String(client.id),
        client.monitoringStartedAt ?? client.registeredAt
      ])
    );

    const map = new Map();
    for (const id of clientIds) {
      map.set(String(id), { total: 0, paid: 0, declared: 0, todo: 0, overdue: 0 });
    }
    for (const declaration of declarations) {
      const start = startByClient.get(String(declaration.clientId));
      if (start && declaration.dueDate < start) continue;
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

export { effectiveStart };
export default new ClientService();
