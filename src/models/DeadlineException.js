import { DataTypes, Model } from 'sequelize';

class DeadlineException extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        taxTypeId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
        deadlineRuleId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        clientId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        periodKeys: { type: DataTypes.JSON, allowNull: true },
        originalDueDate: { type: DataTypes.DATEONLY, allowNull: false },
        newDueDate: { type: DataTypes.DATEONLY, allowNull: false },
        effectiveFrom: { type: DataTypes.DATEONLY, allowNull: true },
        effectiveTo: { type: DataTypes.DATEONLY, allowNull: true },
        reason: { type: DataTypes.TEXT, allowNull: false },
        sourceUrl: { type: DataTypes.STRING(500), allowNull: true },
        status: {
          type: DataTypes.ENUM('active', 'cancelled'),
          allowNull: false,
          defaultValue: 'active'
        },
        appliedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        cancelledBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        cancelledAt: { type: DataTypes.DATE, allowNull: true }
      },
      {
        sequelize,
        modelName: 'DeadlineException',
        tableName: 'deadline_exceptions',
        underscored: true,
        indexes: [
          { fields: ['tax_type_id', 'status'], name: 'deadline_exceptions_tax_status_idx' },
          { fields: ['deadline_rule_id'], name: 'deadline_exceptions_rule_idx' },
          { fields: ['client_id'], name: 'deadline_exceptions_client_idx' }
        ]
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.TaxType, { foreignKey: 'taxTypeId', as: 'taxType' });
    this.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
    this.belongsTo(models.TaxDeadlineRule, {
      foreignKey: 'deadlineRuleId',
      as: 'deadlineRule'
    });
    this.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    this.belongsTo(models.User, { foreignKey: 'cancelledBy', as: 'canceller' });
    this.hasMany(models.Declaration, {
      foreignKey: 'deadlineExceptionId',
      as: 'declarations'
    });
  }
}

export default DeadlineException;
