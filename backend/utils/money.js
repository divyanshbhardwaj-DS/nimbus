/**
 * Currency-safe rounding helpers. Charges are stored and returned in INR with
 * two decimal places; usage hours keep six decimals for sub-second precision.
 */
function roundTo(value, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

const round2 = (value) => roundTo(value, 2);
const round6 = (value) => roundTo(value, 6);

function formatINR(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

module.exports = { roundTo, round2, round6, formatINR };
