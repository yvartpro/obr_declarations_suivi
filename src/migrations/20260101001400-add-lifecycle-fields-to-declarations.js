export default class AddLifecycleFieldsToDeclarations {
  static async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('declarations', 'source', {
      type: Sequelize.ENUM('generated', 'manual', 'backfill'),
      allowNull: false,
      defaultValue: 'generated'
    });
    await queryInterface.addColumn('declarations', 'original_due_date', {
      type: Sequelize.DATEONLY,
      allowNull: true
    });
    await queryInterface.addColumn('declarations', 'deadline_exception_id', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      references: { model: 'deadline_exceptions', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addColumn('declarations', 'schedule_version', {
      type: Sequelize.INTEGER,
      allowNull: true
    });
    await queryInterface.addColumn('declarations', 'rescheduled_at', {
      type: Sequelize.DATEONLY,
      allowNull: true
    });
    await queryInterface.addColumn('declarations', 'rescheduled_by', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addIndex('declarations', ['deadline_exception_id'], {
      name: 'declarations_deadline_exception_idx'
    });
  }

  static async down(queryInterface, Sequelize) {
    await queryInterface.removeIndex('declarations', 'declarations_deadline_exception_idx');
    await queryInterface.removeColumn('declarations', 'rescheduled_by');
    await queryInterface.removeColumn('declarations', 'rescheduled_at');
    await queryInterface.removeColumn('declarations', 'schedule_version');
    await queryInterface.removeColumn('declarations', 'deadline_exception_id');
    await queryInterface.removeColumn('declarations', 'original_due_date');
    await queryInterface.changeColumn('declarations', 'source', {
      type: Sequelize.ENUM('generated', 'manual'),
      allowNull: false,
      defaultValue: 'generated'
    });
  }
}
