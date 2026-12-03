import bcrypt from 'bcryptjs';
import { User } from '../database/index.js';
import { ApiError } from '../utils/ApiError.js';

class AuthService {
  async authenticate(email, password) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.unscoped().findOne({ where: { email: normalizedEmail } });

    // Comparaison systématique pour limiter les différences de temps de réponse.
    const hash =
      user?.passwordHash ?? '$2a$12$sUwmBkk7PafHVXJ0dTglF.0XxQStfkuFhBB0kSdfOZcPUCiCmKoei';
    const matches = await bcrypt.compare(String(password), hash);

    if (!user || !matches || !user.isActive) {
      throw ApiError.unauthorized('Adresse e-mail ou mot de passe incorrect.');
    }

    await user.update({ lastLoginAt: new Date() });
    return user;
  }

  async hashPassword(password) {
    return bcrypt.hash(password, 12);
  }

  async changePassword(user, currentPassword, newPassword) {
    const withPassword = await User.unscoped().findByPk(user.id);
    if (!withPassword) throw ApiError.notFound('Utilisateur introuvable.');

    const matches = await bcrypt.compare(currentPassword, withPassword.passwordHash);
    if (!matches) {
      throw ApiError.unprocessable('Le mot de passe actuel est incorrect.');
    }

    if (await bcrypt.compare(newPassword, withPassword.passwordHash)) {
      throw ApiError.unprocessable("Le nouveau mot de passe doit être différent de l'actuel.");
    }

    withPassword.passwordHash = await this.hashPassword(newPassword);
    await withPassword.save();
    return withPassword;
  }

  async updateProfile(user, { name, email }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.unscoped().findOne({ where: { email: normalizedEmail } });
    if (existing && existing.id !== user.id) {
      throw ApiError.conflict('Cette adresse e-mail est déjà utilisée.');
    }
    await user.update({ name: name.trim(), email: normalizedEmail });
    return user;
  }
}

export default new AuthService();
