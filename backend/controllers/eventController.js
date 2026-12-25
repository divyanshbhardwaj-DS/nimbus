const mongoose = require('mongoose');
const VirtualMachine = require('../models/VirtualMachine');
const { EVENT_TYPES } = require('../models/EventLog');
const eventService = require('../services/eventService');
const { asyncHandler } = require('../middleware/error');
const { AppError } = require('../utils/errors');

const listEvents = asyncHandler(async (req, res) => {
  const filter = {};

  if (req.user.role !== 'admin') {
    filter.tenant = req.user.tenant._id;
  } else if (req.query.tenant) {
    if (!mongoose.isValidObjectId(String(req.query.tenant))) {
      res.json({ items: [], total: 0, page: 1, limit: 50, pages: 1 });
      return;
    }
    filter.tenant = req.query.tenant;
  }

  if (req.query.type) {
    if (!EVENT_TYPES.includes(req.query.type)) {
      throw new AppError('Invalid event type filter.', 422, 'VALIDATION_ERROR');
    }
    filter.type = req.query.type;
  }

  if (req.query.vm) {
    let vmDoc = null;
    if (mongoose.isValidObjectId(String(req.query.vm))) {
      vmDoc = await VirtualMachine.findById(req.query.vm).select('_id').lean();
    }
    if (!vmDoc) {
      vmDoc = await VirtualMachine.findOne({ vmId: String(req.query.vm) }).select('_id').lean();
    }
    if (!vmDoc) {
      res.json({ items: [], total: 0, page: 1, limit: 50, pages: 1 });
      return;
    }
    filter.vm = vmDoc._id;
  }

  const result = await eventService.listEvents({
    filter,
    page: req.query.page,
    limit: req.query.limit,
  });
  res.json(result);
});

module.exports = { listEvents };
