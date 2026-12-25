const autoscalingService = require('../services/autoscalingService');
const { asyncHandler } = require('../middleware/error');

const listGroups = asyncHandler(async (req, res) => {
  const result = await autoscalingService.listGroups(req.user);
  res.json(result);
});

const createGroup = asyncHandler(async (req, res) => {
  const group = await autoscalingService.createGroup(req.body, req.user);
  res.status(201).json({ group });
});

const updateGroup = asyncHandler(async (req, res) => {
  const group = await autoscalingService.updateGroup(req.params.id, req.body, req.user);
  res.json({ group });
});

const deleteGroup = asyncHandler(async (req, res) => {
  const result = await autoscalingService.deleteGroup(req.params.id, req.user);
  res.json(result);
});

const evaluateGroups = asyncHandler(async (req, res) => {
  const tenantId = req.user.role === 'admin' ? req.query.tenant || null : req.user.tenant._id;
  const result = await autoscalingService.evaluateAllGroups({ actor: req.user, tenantId });
  res.json(result);
});

module.exports = { listGroups, createGroup, updateGroup, deleteGroup, evaluateGroups };
