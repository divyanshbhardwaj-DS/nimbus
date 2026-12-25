const vmService = require('../services/vmService');
const { asyncHandler } = require('../middleware/error');
const { serializeVm } = require('../utils/serializers');

const createVm = asyncHandler(async (req, res) => {
  const vm = await vmService.createVm({
    name: req.body.name,
    tenantId: req.body.tenantId,
    vcpu: req.body.vcpu,
    ramGB: req.body.ramGB,
    osImage: req.body.osImage,
    actor: req.user,
  });
  res.status(201).json({ vm: serializeVm(vm) });
});

const listVms = asyncHandler(async (req, res) => {
  const result = await vmService.listVms(req.query, req.user);
  res.json(result);
});

const getVm = asyncHandler(async (req, res) => {
  const result = await vmService.getVmDetail(req.params.id, req.user);
  res.json(result);
});

const patchVm = asyncHandler(async (req, res) => {
  const vm = await vmService.applyVmAction(req.params.id, req.body.action, req.user);
  res.json({ vm: serializeVm(vm) });
});

const terminateVm = asyncHandler(async (req, res) => {
  const vm = await vmService.terminateVm(req.params.id, req.user);
  res.json({ vm: serializeVm(vm) });
});

const migrateVm = asyncHandler(async (req, res) => {
  const vm = await vmService.migrateVm(req.params.id, req.body.destinationHostId, req.user);
  res.json({ vm: serializeVm(vm) });
});

module.exports = {
  createVm,
  listVms,
  getVm,
  patchVm,
  terminateVm,
  migrateVm,
};
