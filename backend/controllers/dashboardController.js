const dashboardService = require('../services/dashboardService');
const { asyncHandler } = require('../middleware/error');

const getOverview = asyncHandler(async (req, res) => {
  const overview = await dashboardService.getOverview(req.user);
  res.json(overview);
});

module.exports = { getOverview };
