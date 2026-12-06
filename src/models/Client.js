import { DataTypes, Model } from 'sequelize';
import { CLIENT_STATUS } from '../domain/declarations.js';

class Client extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        name: { type: DataTypes.STRING(190), allowNull: false },
        registrationNumber: { type: DataTypes.STRING(64), allowNull: false, unique: true },
        status: {
          type: DataTypes.ENUM(...Object.values(CLIENT_STATUS)),
          allowNull: false,
          defaultValue: CLIENT_STATUS.ACTIVE
        },
        registeredAt: { type: DataTypes.DATEONLY, allowNull: false },
        monitoringStartedAt: { type: DataTypes.DATEONLY, allowNull: true },
        monitoringStartReason: { type: DataTypes.TEXT, allowNull: true },
        notes: { type: DataTypes.TEXT, allowNull: true },
        createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true }
      },
      {
        sequelize,
        modelName: 'Client',
        tableName: 'clients',
        underscored: true,
        indexes: [
          { fields: ['name'], name: 'clients_name_idx' },
          { fields: ['status'], name: 'clients_status_idx' },
          { fields: ['registered_at'], name: 'clients_registered_at_idx' },
          { fields: ['monitoring_started_at'], name: 'clients_monitoring_started_at_idx' }
        ]
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    this.hasMany(models.ClientTax, {
      foreignKey: 'clientId',
      as: 'taxAssignments',
      onDelete: 'RESTRICT'
    });
    this.belongsToMany(models.TaxType, {
      through: models.ClientTax,
      foreignKey: 'clientId',
      otherKey: 'taxTypeId',
      as: 'taxTypes'
    });
    this.hasMany(models.Declaration, {
      foreignKey: 'clientId',
      as: 'declarations',
      onDelete: 'RESTRICT'
    });
    this.hasMany(models.ActivityLog, { foreignKey: 'clientId', as: 'activityLogs' });
  }

  get isActive() {
    return this.status === CLIENT_STATUS.ACTIVE;
  }

  get effectiveMonitoringStart() {
    return this.monitoringStartedAt ?? this.registeredAt;
  }
}

export default Client;
