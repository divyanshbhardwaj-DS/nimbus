const tenantService = require('../services/tenantService');
const { computeTenantBill, billToCsv } = require('../services/billingService');
const { asyncHandler } = require('../middleware/error');
const { AppError } = require('../utils/errors');

function assertTenantAccess(user, tenantId) {
  if (user.role === 'admin') return;
  if (user.role === 'tenant' && user.tenant && String(user.tenant._id) === String(tenantId)) return;
  throw new AppError('You do not have access to this tenant.', 403, 'FORBIDDEN');
}

const listTenants = asyncHandler(async (_req, res) => {
  const items = await tenantService.listTenants();
  res.json({ items });
});

const createTenant = asyncHandler(async (req, res) => {
  const result = await tenantService.createTenant(
    {
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
      userName: req.body.userName,
    },
    req.user
  );
  res.status(201).json(result);
});

const getTenant = asyncHandler(async (req, res) => {
  assertTenantAccess(req.user, req.params.id);
  const detail = await tenantService.getTenantDetail(req.params.id);
  res.json(detail);
});

const getTenantBill = asyncHandler(async (req, res) => {
  assertTenantAccess(req.user, req.params.id);
  const bill = await computeTenantBill(req.params.id, { persist: true });
  if (String(req.query.format || '').toLowerCase() === 'csv') {
    const safeName = bill.tenant.name.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '') || 'tenant';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nimbuslab-bill-${safeName}-${bill.period}.csv"`);
    res.send(billToCsv(bill));
    return;
  }
  res.json(bill);
});

module.exports = { listTenants, createTenant, getTenant, getTenantBill };
