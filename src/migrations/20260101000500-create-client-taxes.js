export default class CreateClientTaxes {
  static async up(queryInterface, Sequelize) {
    await queryInterface.createTable('client_taxes', {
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
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      assigned_at: { type: Sequelize.DATEONLY, allowNull: false },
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
    await queryInterface.addConstraint('client_taxes', {
      fields: ['client_id', 'tax_type_id'],
      type: 'unique',
      name: 'client_taxes_client_tax_unique'
    });
    await queryInterface.addIndex('client_taxes', ['tax_type_id'], {
      name: 'client_taxes_tax_type_id_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.dropTable('client_taxes');
  }
}
