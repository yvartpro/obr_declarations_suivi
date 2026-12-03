import taxRulesService from '../services/TaxRulesService.js';
import { sendSuccess } from '../utils/responses.js';

class TaxRulesController {
  async index(req, res) {
    const data = await taxRulesService.getAll();
    return sendSuccess(res, data);
  }
}

export default new TaxRulesController();
