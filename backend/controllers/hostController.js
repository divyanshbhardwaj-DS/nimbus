const hostService = require('../services/hostService');
const consolidationService = require('../services/consolidationService');
const { getActivePolicy } = require('../services/settingsService');
const { asyncHandler } = require('../middleware/error');

const listHosts = asyncHandler(async (_req, res) => {
  const items = await hostService.listHostsWithCounts();
  res.json({ items, allocationPolicy: await getActivePolicy() });
});

const getAvailability = asyncHandler(async (_req, res) => {
  const availability = await hostService.getAvailability();
  res.json({ ...availability, allocationPolicy: await getActivePolicy() });
});

const getHost = asyncHandler(async (req, res) => {
  const detail = await hostService.getHostDetail(req.params.id);
  res.json(detail);
});

const getHeatmap = asyncHandler(async (req, res) => {
  const heatmap = await hostService.getHeatmap(req.query.hours);
  res.json(heatmap);
});

const consolidate = asyncHandler(async (req, res) => {
  const result = await consolidationService.consolidate({ actor: req.user });
  res.json(result);
});

const updateHostStatus = asyncHandler(async (req, res) => {
  const host = await hostService.updateHostStatus(req.params.id, req.body.status, req.user);
  res.json({ host });
});

module.exports = {
  listHosts,
  getAvailability,
  getHost,
  getHeatmap,
  consolidate,
  updateHostStatus,
};
