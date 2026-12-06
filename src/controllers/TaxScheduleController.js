import scheduleAdminService from '../services/ScheduleAdminService.js';
import { parsePagination, paginationMeta, toPositiveInt } from '../utils/pagination.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/responses.js';

function idOf(req) {
  const id = toPositiveInt(req.params.id);
  if (!id) throw ApiError.notFound('Planning introuvable.');
  return id;
}

class TaxScheduleController {
  async index(req, res) {
    const { page, limit } = parsePagination(req.query, { defaultLimit: 25 });
    const { rows, total } = await scheduleAdminService.list({
      taxTypeId: req.query.taxTypeId ? Number(req.query.taxTypeId) : null,
      q: req.query.q,
      status: req.query.status,
      page,
      limit
    });
    return sendSuccess(res, rows, {
      ...paginationMeta({ page, limit, count: total }),
      filters: {
        q: req.query.q || '',
        status: req.query.status || '',
        taxTypeId: req.query.taxTypeId || null
      }
    });
  }

  async show(req, res) {
    const schedule = await scheduleAdminService.get(idOf(req));
    return sendSuccess(res, schedule);
  }

  async store(req, res) {
    const schedule = await scheduleAdminService.create(req.body, { userId: req.user.id });
    return sendSuccess(res, schedule, undefined, 201);
  }

  async update(req, res) {
    const schedule = await scheduleAdminService.update(idOf(req), req.body, {
      userId: req.user.id,
      reason: req.body.reason
    });
    return sendSuccess(res, schedule);
  }

  async archive(req, res) {
    const schedule = await scheduleAdminService.update(
      idOf(req),
      { status: 'archived', reason: req.body.reason },
      { userId: req.user.id, reason: req.body.reason }
    );
    return sendSuccess(res, schedule);
  }

  async destroy(req, res) {
    const result = await scheduleAdminService.remove(idOf(req), {
      userId: req.user.id,
      reason: req.body?.reason
    });
    return sendSuccess(res, result);
  }

  async preview(req, res) {
    const schedule = await scheduleAdminService.previewForSchedule(idOf(req), {
      years: req.query.years
        ? String(req.query.years)
            .split(',')
            .map((year) => Number(year.trim()))
        : []
    });
    return sendSuccess(res, schedule);
  }

  /** Prévisualisation d'une définition avant création. */
  async previewDefinition(req, res) {
    const result = await scheduleAdminService.previewDefinition(req.body);
    return sendSuccess(res, result);
  }

  async apply(req, res) {
    const result = await scheduleAdminService.apply(idOf(req), {
      years: req.body.years,
      confirm: req.body.confirm,
      userId: req.user.id,
      reason: req.body.reason
    });
    return sendSuccess(res, result, undefined, 201);
  }
}

export default new TaxScheduleController();
