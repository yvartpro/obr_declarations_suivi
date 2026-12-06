import deadlineExceptionService from '../services/DeadlineExceptionService.js';
import { parsePagination, paginationMeta, toPositiveInt } from '../utils/pagination.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/responses.js';

function idOf(req) {
  const id = toPositiveInt(req.params.id);
  if (!id) throw ApiError.notFound('Exception de délai introuvable.');
  return id;
}

class DeadlineExceptionController {
  async index(req, res) {
    const { page, limit } = parsePagination(req.query, { defaultLimit: 25 });
    const { rows, total } = await deadlineExceptionService.list({
      taxTypeId: req.query.taxTypeId ? Number(req.query.taxTypeId) : null,
      clientId: req.query.clientId ? Number(req.query.clientId) : null,
      status: req.query.status || '',
      page,
      limit
    });
    return sendSuccess(res, rows, {
      ...paginationMeta({ page, limit, count: total }),
      filters: {
        taxTypeId: req.query.taxTypeId || null,
        clientId: req.query.clientId || null,
        status: req.query.status || ''
      }
    });
  }

  async show(req, res) {
    const exception = await deadlineExceptionService.getById(idOf(req));
    return sendSuccess(res, exception);
  }

  async preview(req, res) {
    const result = await deadlineExceptionService.preview(req.body);
    return sendSuccess(res, result);
  }

  async store(req, res) {
    const result = await deadlineExceptionService.create(req.body, {
      userId: req.user.id
    });
    return sendSuccess(res, result, undefined, 201);
  }

  async cancel(req, res) {
    const result = await deadlineExceptionService.cancel(idOf(req), {
      userId: req.user.id,
      reason: req.body?.reason
    });
    return sendSuccess(res, result);
  }
}

export default new DeadlineExceptionController();
