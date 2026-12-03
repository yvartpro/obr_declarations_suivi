import { TaxType } from '../database/index.js';
import { sendSuccess } from '../utils/responses.js';

class TaxTypeController {
  async index(req, res) {
    const taxes = await TaxType.findAll({
      order: [['sortOrder', 'ASC']],
      attributes: [
        'id',
        'code',
        'label',
        'description',
        'frequency',
        'deadlineSummary',
        'notes',
        'verificationStatus',
        'sourceUrl',
        'paymentRequired',
        'isActive'
      ]
    });
    return sendSuccess(res, taxes);
  }
}

export default new TaxTypeController();
