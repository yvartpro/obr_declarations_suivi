import { DataTypes, Model } from 'sequelize';

class TaxType extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        code: { type: DataTypes.STRING(16), allowNull: false, unique: true },
        label: { type: DataTypes.STRING(80), allowNull: false },
        description: { type: DataTypes.TEXT, allowNull: false },
        frequency: {
          type: DataTypes.ENUM('monthly', 'quarterly', 'annual', 'provisional', 'none'),
          allowNull: false
        },
        deadlineSummary: { type: DataTypes.STRING(255), allowNull: false },
        notes: { type: DataTypes.TEXT, allowNull: true },
        verificationStatus: {
          type: DataTypes.ENUM('confirmed', 'verify', 'assumption'),
          allowNull: false,
          defaultValue: 'confirmed'
        },
        sourceUrl: { type: DataTypes.STRING(500), allowNull: true },
        sourceDescription: { type: DataTypes.TEXT, allowNull: true },
        paymentRequired: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        archivedAt: { type: DataTypes.DATEONLY, allowNull: true },
        archivedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
        updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true }
      },
      {
        sequelize,
        modelName: 'TaxType',
        tableName: 'tax_types',
        underscored: true,
        indexes: [
          { fields: ['is_active', 'archived_at'], name: 'tax_types_active_archive_idx' }
        ]
      }
    );
  }

  static associate(models) {
    this.hasMany(models.ClientTax, {
      foreignKey: 'taxTypeId',
      as: 'clientAssignments',
      onDelete: 'RESTRICT'
    });
    this.belongsToMany(models.Client, {
      through: models.ClientTax,
      foreignKey: 'taxTypeId',
      otherKey: 'clientId',
      as: 'clients'
    });
    this.hasMany(models.TaxSchedule, {
      foreignKey: 'taxTypeId',
      as: 'schedules',
      onDelete: 'RESTRICT'
    });
    this.hasMany(models.TaxDeadlineRule, {
      foreignKey: 'taxTypeId',
      as: 'deadlineRules',
      onDelete: 'RESTRICT'
    });
    this.hasMany(models.Declaration, {
      foreignKey: 'taxTypeId',
      as: 'declarations',
      onDelete: 'RESTRICT'
    });
    this.hasMany(models.DeadlineException, {
      foreignKey: 'taxTypeId',
      as: 'deadlineExceptions',
      onDelete: 'RESTRICT'
    });
    this.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    this.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    this.belongsTo(models.User, { foreignKey: 'archivedBy', as: 'archiver' });
  }

  get status() {
    if (this.archivedAt) return 'archived';
    return this.isActive ? 'active' : 'inactive';
  }

  toJSON() {
    return { ...super.toJSON(), status: this.status };
  }
}

export default TaxType;
