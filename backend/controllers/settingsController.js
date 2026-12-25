const settingsService = require('../services/settingsService');
const { asyncHandler } = require('../middleware/error');

const getSettings = asyncHandler(async (_req, res) => {
  const settings = await settingsService.getSettingsDocument();
  res.json(settingsService.serializeSettings(settings));
});

const updatePolicy = asyncHandler(async (req, res) => {
  const settings = await settingsService.updateAllocationPolicy(req.body.policy, req.user);
  res.json(settingsService.serializeSettings(settings));
});

module.exports = { getSettings, updatePolicy };
