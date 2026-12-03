export default class CreateTaxTypes {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tax_types', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false
      },
      code: { type: Sequelize.STRING(16), allowNull: false, unique: true },
      label: { type: Sequelize.STRING(80), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: false },
      frequency: {
        type: Sequelize.ENUM('monthly', 'quarterly', 'annual', 'provisional', 'none'),
        allowNull: false
      },
      deadline_summary: { type: Sequelize.STRING(255), allowNull: false },
      notes: { type: Sequelize.TEXT, allowNull: true },
      verification_status: {
        type: Sequelize.ENUM('confirmed', 'verify', 'assumption'),
        allowNull: false,
        defaultValue: 'confirmed'
      },
      source_url: { type: Sequelize.STRING(500), allowNull: true },
      payment_required: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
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
    await queryInterface.dropTable('tax_types');
  }
}
