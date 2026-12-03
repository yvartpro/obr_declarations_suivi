import dashboardService from '../services/DashboardService.js';
import { sendSuccess } from '../utils/responses.js';

class DashboardController {
  async index(req, res) {
    const overview = await dashboardService.getOverview();
    return sendSuccess(res, overview);
  }
}

export default new DashboardController();
