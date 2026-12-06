import { DataTypes, Model } from 'sequelize';

class TaxDeadlineRule extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        taxTypeId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
        taxScheduleId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        scheduleVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        scheduleYear: { type: DataTypes.INTEGER, allowNull: false },
        fiscalYear: { type: DataTypes.INTEGER, allowNull: false },
        periodKey: { type: DataTypes.STRING(20), allowNull: false },
        periodLabel: { type: DataTypes.STRING(80), allowNull: false },
        periodStartDate: { type: DataTypes.DATEONLY, allowNull: true },
        periodEndDate: { type: DataTypes.DATEONLY, allowNull: true },
        dueDate: { type: DataTypes.DATEONLY, allowNull: false },
        verificationStatus: {
          type: DataTypes.ENUM('confirmed', 'verify', 'assumption'),
          allowNull: false,
          defaultValue: 'confirmed'
        },
        ruleNote: { type: DataTypes.TEXT, allowNull: true }
      },
      {
        sequelize,
        modelName: 'TaxDeadlineRule',
        tableName: 'tax_deadline_rules',
        underscored: true,
        indexes: [
          {
            unique: true,
            fields: ['tax_type_id', 'schedule_year', 'period_key'],
            name: 'deadline_rules_tax_year_period_unique'
          },
          { fields: ['tax_schedule_id'], name: 'deadline_rules_schedule_idx' }
        ]
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.TaxType, { foreignKey: 'taxTypeId', as: 'taxType' });
    this.belongsTo(models.TaxSchedule, { foreignKey: 'taxScheduleId', as: 'taxSchedule' });
    this.hasMany(models.Declaration, { foreignKey: 'deadlineRuleId', as: 'declarations' });
    this.hasMany(models.DeadlineException, {
      foreignKey: 'deadlineRuleId',
      as: 'exceptions'
    });
  }
}

export default TaxDeadlineRule;
