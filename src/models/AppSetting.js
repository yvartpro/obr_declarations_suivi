import { DataTypes, Model } from 'sequelize';

class AppSetting extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        settingKey: { type: DataTypes.STRING(80), allowNull: false, unique: true },
        value: { type: DataTypes.TEXT, allowNull: true },
        valueType: {
          type: DataTypes.ENUM('string', 'date', 'number', 'boolean', 'json'),
          allowNull: false,
          defaultValue: 'string'
        },
        label: { type: DataTypes.STRING(160), allowNull: false },
        updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true }
      },
      {
        sequelize,
        modelName: 'AppSetting',
        tableName: 'app_settings',
        underscored: true
      }
    );
  }

  static associate(models) {
    this.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
  }

  get parsedValue() {
    if (this.value === null || this.value === undefined) return null;
    switch (this.valueType) {
      case 'number':
        return Number(this.value);
      case 'boolean':
        return this.value === 'true';
      case 'json':
        return JSON.parse(this.value);
      default:
        return this.value;
    }
  }

  setParsedValue(value) {
    this.value =
      this.valueType === 'json'
        ? JSON.stringify(value)
        : value === null || value === undefined
          ? null
          : String(value);
  }
}

export default AppSetting;
