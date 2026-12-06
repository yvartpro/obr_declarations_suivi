import taxTypeService from '../services/TaxTypeService.js';
import { parsePagination, paginationMeta, toPositiveInt } from '../utils/pagination.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/responses.js';

function idOf(req) {
  const id = toPositiveInt(req.params.id);
  if (!id) throw ApiError.notFound('Taxe introuvable.');
  return id;
}

class TaxTypeController {
  async index(req, res) {
    const { page, limit } = parsePagination(req.query, { defaultLimit: 25 });
    const { rows, total } = await taxTypeService.list({
      q: req.query.q,
      status: req.query.status,
      verification: req.query.verification,
      frequency: req.query.frequency,
      page,
      limit,
      sort: req.query.sort
    });
    return sendSuccess(res, rows, {
      ...paginationMeta({ page, limit, count: total }),
      filters: {
        q: req.query.q || '',
        status: req.query.status || '',
        verification: req.query.verification || '',
        frequency: req.query.frequency || '',
        sort: req.query.sort || 'sortOrder'
      }
    });
  }

  async show(req, res) {
    const tax = await taxTypeService.getById(idOf(req));
    const dependencies = await taxTypeService.dependencies(tax.id);
    return sendSuccess(res, { ...tax.toJSON(), status: tax.status, dependencies });
  }

  async store(req, res) {
    const tax = await taxTypeService.create(req.body, { userId: req.user.id });
    return sendSuccess(res, tax, undefined, 201);
  }

  async update(req, res) {
    const tax = await taxTypeService.update(idOf(req), req.body, {
      userId: req.user.id,
      reason: req.body.reason
    });
    return sendSuccess(res, tax);
  }

  async archive(req, res) {
    const tax = await taxTypeService.update(
      idOf(req),
      { status: 'archived', reason: req.body.reason },
      { userId: req.user.id, reason: req.body.reason }
    );
    return sendSuccess(res, tax);
  }

  async destroy(req, res) {
    const result = await taxTypeService.remove(idOf(req), {
      userId: req.user.id,
      reason: req.body?.reason
    });
    return sendSuccess(res, result);
  }
}

export default new TaxTypeController();
