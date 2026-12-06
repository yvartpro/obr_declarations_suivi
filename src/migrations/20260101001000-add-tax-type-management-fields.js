export default class AddTaxTypeManagementFields {
  static async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('tax_types', 'source_description', {
      type: Sequelize.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn('tax_types', 'archived_at', {
      type: Sequelize.DATEONLY,
      allowNull: true
    });
    await queryInterface.addColumn('tax_types', 'archived_by', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addColumn('tax_types', 'created_by', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addColumn('tax_types', 'updated_by', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addIndex('tax_types', ['is_active', 'archived_at'], {
      name: 'tax_types_active_archive_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.removeIndex('tax_types', 'tax_types_active_archive_idx');
    await queryInterface.removeColumn('tax_types', 'updated_by');
    await queryInterface.removeColumn('tax_types', 'created_by');
    await queryInterface.removeColumn('tax_types', 'archived_by');
    await queryInterface.removeColumn('tax_types', 'archived_at');
    await queryInterface.removeColumn('tax_types', 'source_description');
  }
}
