import { sequelize } from '../config/database.js';
import ActivityLog from '../models/ActivityLog.js';
import AppSetting from '../models/AppSetting.js';
import Client from '../models/Client.js';
import ClientTax from '../models/ClientTax.js';
import Declaration from '../models/Declaration.js';
import Session from '../models/Session.js';
import TaxDeadlineRule from '../models/TaxDeadlineRule.js';
import TaxType from '../models/TaxType.js';
import User from '../models/User.js';

const models = {
  User,
  Session,
  Client,
  TaxType,
  ClientTax,
  TaxDeadlineRule,
  Declaration,
  ActivityLog,
  AppSetting
};

for (const model of Object.values(models)) {
  model.initModel(sequelize);
}

for (const model of Object.values(models)) {
  if (typeof model.associate === 'function') {
    model.associate(models);
  }
}

export { sequelize, models };
export {
  ActivityLog,
  AppSetting,
  Client,
  ClientTax,
  Declaration,
  Session,
  TaxDeadlineRule,
  TaxType,
  User
};

export default models;
