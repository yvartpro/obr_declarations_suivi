import { DataTypes, Model } from 'sequelize';

class User extends Model {
  static initModel(sequelize) {
    return super.init(
      {
        id: {
          type: DataTypes.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true
        },
        name: { type: DataTypes.STRING(120), allowNull: false },
        email: { type: DataTypes.STRING(190), allowNull: false, unique: true },
        passwordHash: { type: DataTypes.STRING(255), allowNull: false },
        role: {
          type: DataTypes.ENUM('admin', 'accountant'),
          allowNull: false,
          defaultValue: 'accountant'
        },
        isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        lastLoginAt: { type: DataTypes.DATE, allowNull: true }
      },
      {
        sequelize,
        modelName: 'User',
        tableName: 'users',
        underscored: true,
        defaultScope: {
          attributes: { exclude: ['passwordHash'] }
        },
        scopes: {
          withPassword: { attributes: { include: ['passwordHash'] } }
        }
      }
    );
  }

  static associate(models) {
    this.hasMany(models.Session, { foreignKey: 'userId', as: 'sessions', onDelete: 'CASCADE' });
    this.hasMany(models.Client, { foreignKey: 'createdBy', as: 'createdClients' });
    this.hasMany(models.ActivityLog, { foreignKey: 'userId', as: 'activityLogs' });
    this.hasMany(models.AppSetting, { foreignKey: 'updatedBy', as: 'updatedSettings' });
  }

  toJSON() {
    const values = super.toJSON();
    delete values.passwordHash;
    return values;
  }
}

export default User;
