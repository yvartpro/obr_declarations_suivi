import reportService from '../services/ReportService.js';
import { ApiError } from '../utils/ApiError.js';
import { sendCsv } from '../utils/csv.js';
import { todayInTimeZone } from '../utils/dates.js';
import { sendSuccess } from '../utils/responses.js';

const ALLOWED_EXPORTS = new Set(['clients', 'by-tax', 'outstanding', 'overdue', 'completed']);

class ReportController {
  async summary(req, res) {
    const currentYear = Number(todayInTimeZone().slice(0, 4));
    const year = Number(req.query.year) || currentYear;
    if (!Number.isInteger(year) || year < 2000 || year > 2200) {
      throw ApiError.badRequest('Année invalide.');
    }
    const scope = req.query.scope === 'year' ? 'year' : 'monitored';
    const report = await reportService.build({ year, scope });
    return sendSuccess(res, report);
  }

  async export(req, res) {
    const type = req.params.type;
    if (!ALLOWED_EXPORTS.has(type)) throw ApiError.notFound('Export inconnu.');

    const currentYear = Number(todayInTimeZone().slice(0, 4));
    const year = Number(req.query.year) || currentYear;
    const scope = req.query.scope === 'year' ? 'year' : 'monitored';
    const report = await reportService.build({ year, scope });
    const { headers, rows } = reportService.toCsvRows(report, type);
    return sendCsv(res, `rapport-${type}-${year}.csv`, headers, rows);
  }
}

export default new ReportController();
