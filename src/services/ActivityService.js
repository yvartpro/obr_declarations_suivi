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
        metadata
      },
      { transaction }
    );
  }

  async recent(limit = 10) {
    return ActivityLog.findAll({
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
