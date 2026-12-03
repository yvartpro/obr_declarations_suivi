import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { ActivityLog, User } from '../database/index.js';

export default class SeedAdminUser {
  static async up() {
    if (!env.admin.password) {
      throw new Error('ADMIN_PASSWORD est requis pour créer le compte administrateur.');
    }

    const passwordHash = await bcrypt.hash(env.admin.password, 12);
    const [user, created] = await User.findOrCreate({
      where: { email: env.admin.email.toLowerCase() },
      defaults: {
        name: env.admin.name,
        email: env.admin.email.toLowerCase(),
        passwordHash,
        role: 'admin',
        isActive: true
      }
    });

    if (!created) {
      await user.update({ name: env.admin.name, role: 'admin', isActive: true });
    }

    const existingLog = await ActivityLog.findOne({
      where: { action: 'seed.system_initialized' }
    });
    if (!existingLog) {
      await ActivityLog.create({
        userId: user.id,
        action: 'seed.system_initialized',
        entityType: 'system',
        entityId: null,
        description: 'Initialisation de la plateforme et import des données historiques.'
      });
    }
  }

  static async down() {
    await User.destroy({ where: { email: env.admin.email.toLowerCase() } });
  }
}
