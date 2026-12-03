import { DataTypes, Model } from 'sequelize';

class Session extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
        csrfToken: { type: DataTypes.CHAR(64), allowNull: false },
        userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        expiresAt: { type: DataTypes.DATE, allowNull: false },
        lastSeenAt: { type: DataTypes.DATE, allowNull: false },
        userAgent: { type: DataTypes.STRING(255), allowNull: true },
        ipAddress: { type: DataTypes.STRING(45), allowNull: true }
      },
      {
        sequelize,
        modelName: 'Session',
        tableName: 'sessions',
        underscored: true
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
  }

  isExpired(now = new Date()) {
    return this.expiresAt.getTime() <= now.getTime();
  }
}

export default Session;
