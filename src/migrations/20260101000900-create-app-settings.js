export default class CreateAppSettings {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('app_settings', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false
      },
      setting_key: { type: Sequelize.STRING(80), allowNull: false, unique: true },
      value: { type: Sequelize.TEXT, allowNull: true },
      value_type: {
        type: Sequelize.ENUM('string', 'date', 'number', 'boolean', 'json'),
        allowNull: false,
        defaultValue: 'string'
      },
      label: { type: Sequelize.STRING(160), allowNull: false },
      updated_by: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
  }

  static async down(queryInterface) {
    await queryInterface.dropTable('app_settings');
  }
}
