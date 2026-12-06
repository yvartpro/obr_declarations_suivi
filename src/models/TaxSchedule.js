import { DataTypes, Model } from 'sequelize';

class TaxSchedule extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        taxTypeId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
        name: { type: DataTypes.STRING(120), allowNull: false },
        scheduleType: {
          type: DataTypes.ENUM('monthly', 'quarterly', 'annual', 'provisional', 'custom', 'none'),
          allowNull: false
        },
        frequency: {
          type: DataTypes.ENUM('monthly', 'quarterly', 'annual', 'provisional', 'none'),
          allowNull: false
        },
        config: { type: DataTypes.JSON, allowNull: false },
        effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false },
        effectiveTo: { type: DataTypes.DATEONLY, allowNull: true },
        verificationStatus: {
          type: DataTypes.ENUM('confirmed', 'verify', 'assumption'),
          allowNull: false,
          defaultValue: 'confirmed'
        },
        sourceUrl: { type: DataTypes.STRING(500), allowNull: true },
        sourceDescription: { type: DataTypes.TEXT, allowNull: true },
        notes: { type: DataTypes.TEXT, allowNull: true },
        version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        archivedAt: { type: DataTypes.DATEONLY, allowNull: true },
        createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true }
      },
      {
        sequelize,
        modelName: 'TaxSchedule',
        tableName: 'tax_schedules',
        underscored: true,
        indexes: [
          { fields: ['tax_type_id', 'is_active'], name: 'tax_schedules_tax_active_idx' },
          { fields: ['effective_from', 'effective_to'], name: 'tax_schedules_effective_idx' }
        ]
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.TaxType, { foreignKey: 'taxTypeId', as: 'taxType' });
    this.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    this.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    this.hasMany(models.TaxDeadlineRule, {
      foreignKey: 'taxScheduleId',
      as: 'deadlineRules',
      onDelete: 'RESTRICT'
    });
  }

  get parsedConfig() {
    if (!this.config) return {};
    if (typeof this.config === 'string') {
      try {
        return JSON.parse(this.config);
      } catch {
        return {};
      }
    }
    return this.config;
  }

  get status() {
    if (this.archivedAt) return 'archived';
    return this.isActive ? 'active' : 'inactive';
  }

  toJSON() {
    return { ...super.toJSON(), status: this.status };
  }
}

export default TaxSchedule;
