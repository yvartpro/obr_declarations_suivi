import { DataTypes, Model } from 'sequelize';

class ClientTax extends Model {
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
        isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        assignedAt: { type: DataTypes.DATEONLY, allowNull: false }
      },
      {
        sequelize,
        modelName: 'ClientTax',
        tableName: 'client_taxes',
        underscored: true,
        indexes: [
          { unique: true, fields: ['client_id', 'tax_type_id'], name: 'client_taxes_client_tax_unique' }
        ]
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
    this.belongsTo(models.TaxType, { foreignKey: 'taxTypeId', as: 'taxType' });
  }
}

export default ClientTax;
