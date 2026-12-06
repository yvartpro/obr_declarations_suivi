export default class AddMonitoringFieldsToClients {
  static async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('clients', 'monitoring_started_at', {
      type: Sequelize.DATEONLY,
      allowNull: true
    });
    await queryInterface.addColumn('clients', 'monitoring_start_reason', {
      type: Sequelize.TEXT,
      allowNull: true
    });
    // Les dossiers historiques étaient suivis depuis leur date d'inscription
    // (elle-même initialisée à la date de début du suivi global).
    await queryInterface.sequelize.query(
      'UPDATE clients SET monitoring_started_at = registered_at WHERE monitoring_started_at IS NULL'
    );
    await queryInterface.addIndex('clients', ['monitoring_started_at'], {
      name: 'clients_monitoring_started_at_idx'
    });
  }

  static async down(queryInterface) {
    await queryInterface.removeIndex('clients', 'clients_monitoring_started_at_idx');
    await queryInterface.removeColumn('clients', 'monitoring_start_reason');
    await queryInterface.removeColumn('clients', 'monitoring_started_at');
  }
}
