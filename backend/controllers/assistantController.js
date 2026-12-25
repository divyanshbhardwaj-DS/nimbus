const assistantService = require('../services/assistantService');
const { asyncHandler } = require('../middleware/error');

const suggest = asyncHandler(async (req, res) => {
  const result = await assistantService.suggest(req.body.prompt);
  res.json(result);
});

module.exports = { suggest };
