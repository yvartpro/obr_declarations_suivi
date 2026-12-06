import { DataTypes, Model } from 'sequelize';

class ActivityLog extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        action: { type: DataTypes.STRING(60), allowNull: false },
        entityType: { type: DataTypes.STRING(40), allowNull: false },
        entityId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        clientId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        declarationId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        description: { type: DataTypes.STRING(500), allowNull: false },
        reason: { type: DataTypes.TEXT, allowNull: true },
        before: { type: DataTypes.JSON, allowNull: true },
        after: { type: DataTypes.JSON, allowNull: true },
        metadata: { type: DataTypes.JSON, allowNull: true }
      },
      {
        sequelize,
        modelName: 'ActivityLog',
        tableName: 'activity_logs',
        underscored: true
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    this.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
    this.belongsTo(models.Declaration, { foreignKey: 'declarationId', as: 'declaration' });
  }
}

export default ActivityLog;
