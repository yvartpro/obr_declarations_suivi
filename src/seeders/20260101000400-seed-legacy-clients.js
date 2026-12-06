import { Client, ClientTax, TaxType, User } from '../database/index.js';
import { DEFAULT_MONITORING_START } from '../domain/declarations.js';
import { LEGACY_CLIENTS } from '../domain/legacyClients.js';

export default class SeedLegacyClients {
  static async up() {
    const admin = await User.findOne({ where: { role: 'admin' } });
    const taxTypes = await TaxType.findAll();
    const taxByCode = new Map(taxTypes.map((tax) => [tax.code, tax]));

    for (const legacy of LEGACY_CLIENTS) {
      const [client] = await Client.findOrCreate({
        where: { registrationNumber: legacy.registrationNumber },
        defaults: {
          name: legacy.name,
          registrationNumber: legacy.registrationNumber,
          status: legacy.status ?? 'active',
          registeredAt: DEFAULT_MONITORING_START,
          monitoringStartedAt: DEFAULT_MONITORING_START,
          notes: '',
          createdBy: admin?.id ?? null
        }
      });

      if (!client.monitoringStartedAt) {
        await client.update({ monitoringStartedAt: client.registeredAt });
      }

      for (const code of legacy.taxes) {
        const tax = taxByCode.get(code);
        if (!tax) continue;
        await ClientTax.findOrCreate({
          where: { clientId: client.id, taxTypeId: tax.id },
          defaults: {
            clientId: client.id,
            taxTypeId: tax.id,
            isActive: true,
            assignedAt: DEFAULT_MONITORING_START
          }
        });
      }
    }
  }

  static async down() {
    const registrations = LEGACY_CLIENTS.map((client) => client.registrationNumber);
    const clients = await Client.findAll({ where: { registrationNumber: registrations } });
    const ids = clients.map((client) => client.id);
    if (!ids.length) return;

    await ClientTax.destroy({ where: { clientId: ids } });
    await Client.destroy({ where: { id: ids } });
  }
}
