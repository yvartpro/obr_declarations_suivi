export default class CreateDeclarations {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('declarations', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false
      },
      client_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'clients', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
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
      period_key: { type: Sequelize.STRING(20), allowNull: false },
      period_label: { type: Sequelize.STRING(80), allowNull: false },
      due_date: { type: Sequelize.DATEONLY, allowNull: false },
      status: {
        type: Sequelize.ENUM('a_faire', 'declare', 'declare_paye'),
        allowNull: false,
        defaultValue: 'a_faire'
      },
      declared_at: { type: Sequelize.DATEONLY, allowNull: true },
      paid_at: { type: Sequelize.DATEONLY, allowNull: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      source: {
        type: Sequelize.ENUM('generated', 'manual'),
        allowNull: false,
        defaultValue: 'generated'
      },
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
    await queryInterface.addConstraint('declarations', {
      fields: ['client_id', 'tax_type_id', 'period_key'],
      type: 'unique',
      name: 'declarations_client_tax_period_unique'
    });
    await queryInterface.addIndex('declarations', ['due_date', 'status'], {
      name: 'declarations_due_status_idx'
    });
    await queryInterface.addIndex('declarations', ['client_id', 'due_date'], {
      name: 'declarations_client_due_idx'
    });
    await queryInterface.addIndex('declarations', ['tax_type_id', 'due_date'], {
      name: 'declarations_tax_due_idx'
    });
    await queryInterface.addIndex('declarations', ['status'], {
      name: 'declarations_status_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.dropTable('declarations');
  }
}
