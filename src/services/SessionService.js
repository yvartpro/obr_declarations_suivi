import crypto from 'node:crypto';
import { Session, User } from '../database/index.js';
import { env } from '../config/env.js';

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

class SessionService {
  async create({ userId = null, userAgent = null, ipAddress = null, ttlHours } = {}) {
    const rawToken = randomToken();
    const now = new Date();
    const ttl = ttlHours ?? env.session.ttlHours;
    const expiresAt = new Date(now.getTime() + ttl * 60 * 60 * 1000);

    const session = await Session.create({
      tokenHash: sha256(rawToken),
      csrfToken: randomToken(),
      userId,
      expiresAt,
      lastSeenAt: now,
      userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
      ipAddress: ipAddress ? String(ipAddress).slice(0, 45) : null
    });

    return { session, rawToken };
  }

  async resolve(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const session = await Session.findOne({
      where: { tokenHash: sha256(rawToken) },
      include: [{ model: User, as: 'user' }]
    });
    if (!session) return null;

    if (session.isExpired()) {
      await session.destroy();
      return null;
    }

    if (session.userId && (!session.user || !session.user.isActive)) {
      await session.destroy();
      return null;
    }

    return session;
  }

  async touch(session) {
    const now = new Date();
    const last = session.lastSeenAt ? session.lastSeenAt.getTime() : 0;
    if (now.getTime() - last < 5 * 60 * 1000) return;
    const expiresAt = new Date(now.getTime() + env.session.ttlHours * 60 * 60 * 1000);
    await session.update({ lastSeenAt: now, expiresAt });
  }

  async rotate(session, { userId, userAgent, ipAddress }) {
    await session.destroy();
    return this.create({ userId, userAgent, ipAddress });
  }

  async destroy(session) {
    if (session) await session.destroy();
  }

  async destroyOtherSessions(userId, keepSessionId) {
    const { Op } = await import('sequelize');
    await Session.destroy({
      where: {
        userId,
        ...(keepSessionId ? { id: { [Op.ne]: keepSessionId } } : {})
      }
    });
  }

  async cleanupExpired() {
    const { Op } = await import('sequelize');
    await Session.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
  }
}

export const SESSION_TOKEN_DIGEST = sha256;
export default new SessionService();
