export default class AddAuditFieldsToActivityLogs {
  static async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('activity_logs', 'reason', {
      type: Sequelize.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn('activity_logs', 'before', {
      type: Sequelize.JSON,
      allowNull: true
    });
    await queryInterface.addColumn('activity_logs', 'after', {
      type: Sequelize.JSON,
      allowNull: true
    });
  }

  static async down(queryInterface) {
    await queryInterface.removeColumn('activity_logs', 'after');
    await queryInterface.removeColumn('activity_logs', 'before');
    await queryInterface.removeColumn('activity_logs', 'reason');
  }
}
