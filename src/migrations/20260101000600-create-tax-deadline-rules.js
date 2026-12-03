export default class CreateTaxDeadlineRules {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tax_deadline_rules', {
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
      schedule_year: { type: Sequelize.INTEGER, allowNull: false },
      fiscal_year: { type: Sequelize.INTEGER, allowNull: false },
      period_key: { type: Sequelize.STRING(20), allowNull: false },
      period_label: { type: Sequelize.STRING(80), allowNull: false },
      due_date: { type: Sequelize.DATEONLY, allowNull: false },
      verification_status: {
        type: Sequelize.ENUM('confirmed', 'verify', 'assumption'),
        allowNull: false,
        defaultValue: 'confirmed'
      },
      rule_note: { type: Sequelize.TEXT, allowNull: true },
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
    await queryInterface.addConstraint('tax_deadline_rules', {
      fields: ['tax_type_id', 'schedule_year', 'period_key'],
      type: 'unique',
      name: 'deadline_rules_tax_year_period_unique'
    });
    await queryInterface.addIndex('tax_deadline_rules', ['due_date'], {
      name: 'deadline_rules_due_date_idx'
    });
    await queryInterface.addIndex('tax_deadline_rules', ['schedule_year'], {
      name: 'deadline_rules_schedule_year_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.dropTable('tax_deadline_rules');
  }
}
