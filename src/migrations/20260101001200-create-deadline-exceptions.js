export default class CreateDeadlineExceptions {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('deadline_exceptions', {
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
      deadline_rule_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'tax_deadline_rules', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      client_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'clients', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      period_keys: { type: Sequelize.JSON, allowNull: true },
      original_due_date: { type: Sequelize.DATEONLY, allowNull: false },
      new_due_date: { type: Sequelize.DATEONLY, allowNull: false },
      effective_from: { type: Sequelize.DATEONLY, allowNull: true },
      effective_to: { type: Sequelize.DATEONLY, allowNull: true },
      reason: { type: Sequelize.TEXT, allowNull: false },
      source_url: { type: Sequelize.STRING(500), allowNull: true },
      status: {
        type: Sequelize.ENUM('active', 'cancelled'),
        allowNull: false,
        defaultValue: 'active'
      },
      applied_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_by: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      cancelled_by: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      cancelled_at: { type: Sequelize.DATE, allowNull: true },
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
    await queryInterface.addIndex('deadline_exceptions', ['tax_type_id', 'status'], {
      name: 'deadline_exceptions_tax_status_idx'
    });
    await queryInterface.addIndex('deadline_exceptions', ['deadline_rule_id'], {
      name: 'deadline_exceptions_rule_idx'
    });
    await queryInterface.addIndex('deadline_exceptions', ['client_id'], {
      name: 'deadline_exceptions_client_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.dropTable('deadline_exceptions');
  }
}
