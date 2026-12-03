import { DataTypes, Model } from 'sequelize';
import { DECLARATION_STATUS, DECLARATION_STATUS_VALUES } from '../domain/declarations.js';

class Declaration extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        clientId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
        taxTypeId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
        deadlineRuleId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        periodKey: { type: DataTypes.STRING(20), allowNull: false },
        periodLabel: { type: DataTypes.STRING(80), allowNull: false },
        dueDate: { type: DataTypes.DATEONLY, allowNull: false },
        status: {
          type: DataTypes.ENUM(...DECLARATION_STATUS_VALUES),
          allowNull: false,
          defaultValue: DECLARATION_STATUS.A_FAIRE
        },
        declaredAt: { type: DataTypes.DATEONLY, allowNull: true },
        paidAt: { type: DataTypes.DATEONLY, allowNull: true },
        notes: { type: DataTypes.TEXT, allowNull: true },
        source: {
          type: DataTypes.ENUM('generated', 'manual'),
          allowNull: false,
          defaultValue: 'generated'
        },
        createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true }
      },
      {
        sequelize,
        modelName: 'Declaration',
        tableName: 'declarations',
        underscored: true,
        indexes: [
          {
            unique: true,
            fields: ['client_id', 'tax_type_id', 'period_key'],
            name: 'declarations_client_tax_period_unique'
          }
        ]
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
    this.belongsTo(models.TaxType, { foreignKey: 'taxTypeId', as: 'taxType' });
    this.belongsTo(models.TaxDeadlineRule, {
      foreignKey: 'deadlineRuleId',
      as: 'deadlineRule'
    });
    this.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    this.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    this.hasMany(models.ActivityLog, {
      foreignKey: 'declarationId',
      as: 'activityLogs'
    });
  }

  get isPaid() {
    return this.status === DECLARATION_STATUS.DECLARE_PAYE;
  }
}

export default Declaration;
