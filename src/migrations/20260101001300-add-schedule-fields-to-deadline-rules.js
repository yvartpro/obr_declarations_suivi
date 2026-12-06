export default class AddScheduleFieldsToDeadlineRules {
  static async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('tax_deadline_rules', 'tax_schedule_id', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      references: { model: 'tax_schedules', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT'
    });
    await queryInterface.addColumn('tax_deadline_rules', 'schedule_version', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1
    });
    await queryInterface.addColumn('tax_deadline_rules', 'period_start_date', {
      type: Sequelize.DATEONLY,
      allowNull: true
    });
    await queryInterface.addColumn('tax_deadline_rules', 'period_end_date', {
      type: Sequelize.DATEONLY,
      allowNull: true
    });
    await queryInterface.addIndex('tax_deadline_rules', ['tax_schedule_id'], {
      name: 'deadline_rules_schedule_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.removeIndex('tax_deadline_rules', 'deadline_rules_schedule_idx');
    await queryInterface.removeColumn('tax_deadline_rules', 'period_end_date');
    await queryInterface.removeColumn('tax_deadline_rules', 'period_start_date');
    await queryInterface.removeColumn('tax_deadline_rules', 'schedule_version');
    await queryInterface.removeColumn('tax_deadline_rules', 'tax_schedule_id');
  }
}
