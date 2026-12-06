export default class CreateTaxSchedules {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tax_schedules', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false
      },
      tax_type_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'tax_types', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      name: { type: Sequelize.STRING(120), allowNull: false },
      schedule_type: {
        type: Sequelize.ENUM('monthly', 'quarterly', 'annual', 'provisional', 'custom', 'none'),
        allowNull: false
      },
      frequency: {
        type: Sequelize.ENUM('monthly', 'quarterly', 'annual', 'provisional', 'none'),
        allowNull: false
      },
      config: { type: Sequelize.JSON, allowNull: false },
      effective_from: { type: Sequelize.DATEONLY, allowNull: false },
      effective_to: { type: Sequelize.DATEONLY, allowNull: true },
      verification_status: {
        type: Sequelize.ENUM('confirmed', 'verify', 'assumption'),
        allowNull: false,
        defaultValue: 'confirmed'
      },
      source_url: { type: Sequelize.STRING(500), allowNull: true },
      source_description: { type: Sequelize.TEXT, allowNull: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      archived_at: { type: Sequelize.DATEONLY, allowNull: true },
      created_by: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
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
    await queryInterface.addIndex('tax_schedules', ['tax_type_id', 'is_active'], {
      name: 'tax_schedules_tax_active_idx'
    });
    await queryInterface.addIndex('tax_schedules', ['effective_from', 'effective_to'], {
      name: 'tax_schedules_effective_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.dropTable('tax_schedules');
  }
}
