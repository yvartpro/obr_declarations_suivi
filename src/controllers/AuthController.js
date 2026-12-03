import authService from '../services/AuthService.js';
import activityService from '../services/ActivityService.js';
import sessionService from '../services/SessionService.js';
import { startAuthenticatedSession } from '../middlewares/session.js';
import { logoutSession } from '../middlewares/auth.js';
import { sendSuccess } from '../utils/responses.js';

class AuthController {
  async session(req, res) {
    return sendSuccess(res, {
      authenticated: Boolean(req.user),
      user: req.user ? req.user.toJSON() : null,
      csrfToken: req.csrfToken,
      expiresAt: req.sessionRecord?.expiresAt ?? null
    });
  }

  async login(req, res) {
    const user = await authService.authenticate(req.body.email, req.body.password);
    await startAuthenticatedSession(req, res, user);

    await activityService.log({
      userId: user.id,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      description: `Connexion de ${user.name}.`
    });

    return sendSuccess(
      res,
      {
        authenticated: true,
        user: user.toJSON(),
        csrfToken: req.csrfToken,
        expiresAt: req.sessionRecord?.expiresAt
      },
      undefined,
      200
    );
  }

  async logout(req, res) {
    const userId = req.user?.id;
    const userName = req.user?.name;
    await logoutSession(req, res);
    if (userId) {
      await activityService.log({
        userId,
        action: 'auth.logout',
        entityType: 'user',
        entityId: userId,
        description: `Déconnexion de ${userName}.`
      });
    }
    return sendSuccess(res, { loggedOut: true });
  }

  async changePassword(req, res) {
    await authService.changePassword(
      req.user,
      req.body.currentPassword,
      req.body.newPassword
    );
    await sessionService.destroyOtherSessions(req.user.id, req.sessionRecord.id);
    await activityService.log({
      userId: req.user.id,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: req.user.id,
      description: 'Mot de passe modifié. Les autres sessions ont été fermées.'
    });
    return sendSuccess(res, { message: 'Mot de passe modifié avec succès.' });
  }
}

export default new AuthController();
