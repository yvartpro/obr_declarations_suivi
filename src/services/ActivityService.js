import { ActivityLog, Client, Declaration, User } from '../database/index.js';

class ActivityService {
  async log(
    {
      userId = null,
      action,
      entityType,
      entityId = null,
      clientId = null,
      declarationId = null,
      description,
      reason = null,
      before = null,
      after = null,
      metadata = null
    },
    { transaction } = {}
  ) {
    return ActivityLog.create(
      {
        userId,
        action,
        entityType,
        entityId,
        clientId,
        declarationId,
        description,
        reason,
        before,
        after,
        metadata
      },
      { transaction }
    );
  }

  async recent(limit = 10, { action = null, clientId = null, entityType = null } = {}) {
    const where = {};
    if (action) where.action = action;
    if (clientId) where.clientId = clientId;
    if (entityType) where.entityType = entityType;

    return ActivityLog.findAll({
      where,
      limit,
      order: [['createdAt', 'DESC']],
      include: [
        { model: User, as: 'user', attributes: ['id', 'name'] },
        { model: Client, as: 'client', attributes: ['id', 'name', 'status'] },
        {
          model: Declaration,
          as: 'declaration',
          attributes: ['id', 'periodLabel', 'dueDate', 'status'],
          include: [{ model: Client, as: 'client', attributes: ['id', 'name'] }]
        }
      ]
    });
  }
}

export default new ActivityService();
