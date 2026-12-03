import calendarService from '../services/CalendarService.js';
import { ApiError } from '../utils/ApiError.js';
import { addDays, isValidIsoDate, todayInTimeZone } from '../utils/dates.js';
import { sendSuccess } from '../utils/responses.js';

class CalendarController {
  async index(req, res) {
    const today = todayInTimeZone();
    const from = req.query.from || today;
    const to = req.query.to || addDays(today, 60);
    if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
      throw ApiError.badRequest('Période invalide.');
    }
    if (from > to) throw ApiError.badRequest('La date de début dépasse la date de fin.');

    const includePaid = ['1', 'true'].includes(String(req.query.includePaid).toLowerCase());
    const [summary, list] = await Promise.all([
      calendarService.getSummary(),
      calendarService.list({
        from,
        to,
        taxCode: req.query.taxCode || null,
        clientId: req.query.clientId ? Number(req.query.clientId) : null,
        includePaid,
        status: req.query.status || null
      })
    ]);

    return sendSuccess(res, { summary, ...list });
  }
}

export default new CalendarController();
