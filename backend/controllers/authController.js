const authService = require('../services/authService');
const { asyncHandler } = require('../middleware/error');

const register = asyncHandler(async (req, res) => {
  const result = await authService.register({
    name: req.body.name,
    email: req.body.email,
    password: req.body.password,
    tenantName: req.body.tenantName,
  });
  res.status(201).json(result);
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.login({ email: req.body.email, password: req.body.password });
  res.json(result);
});

const me = asyncHandler(async (req, res) => {
  const user = await authService.getMe(req.user._id);
  res.json({ user });
});

const updateMe = asyncHandler(async (req, res) => {
  const user = await authService.updateProfile(req.user._id, { name: req.body.name });
  res.json({ user });
});

const changePassword = asyncHandler(async (req, res) => {
  const result = await authService.changePassword(req.user._id, {
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
  });
  res.json(result);
});

module.exports = { register, login, me, updateMe, changePassword };
