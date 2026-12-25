const systemConfig = require('../config/systemConfig');
const { getAvailability } = require('./hostService');
const { osImageName } = require('../utils/serializers');

/**
 * Rule-based assistant fallback: turns plain-English lab requests into a
 * concrete VM specification. It NEVER creates a VM; the caller must confirm.
 */
function analyzePrompt(promptInput) {
  const prompt = String(promptInput || '').trim();
  const lower = prompt.toLowerCase();
  const limits = systemConfig.vmLimits;

  let osImage = 'ubuntu-24.04';
  if (/\bwindows\b/.test(lower)) osImage = 'windows-server-2022';
  else if (/\bdebian\b/.test(lower)) osImage = 'debian-12';
  else if (/ubuntu\s*22|22\.04/.test(lower)) osImage = 'ubuntu-22.04';
  else if (/\bubuntu\b/.test(lower)) osImage = 'ubuntu-24.04';

  const studentMatch =
    lower.match(/(\d+)\s*(?:students?|learners?|participants?|users?|people|members?|seats?)/) ||
    lower.match(/lab\s+of\s+(\d+)/) ||
    lower.match(/for\s+(\d+)\s+(?:person|persons|peoples)/);
  const students = studentMatch ? Number(studentMatch[1]) : null;

  const quantityMatch = lower.match(
    /(\d+)\s+(?:[a-z]+\s+){0,2}(?:vms?|virtual\s+machines?|machines?|instances?|servers?)\b/
  );
  let quantity = quantityMatch ? Number(quantityMatch[1]) : 1;
  quantity = Math.min(Math.max(Number.isInteger(quantity) ? quantity : 1, 1), 10);

  const explicitVcpu = lower.match(/(\d+)\s*(?:vcpus?|cores?|cpus?)\b/);
  const explicitRam = lower.match(/(\d+(?:\.\d+)?)\s*gb\b/) || lower.match(/\bram\s*(?:of\s*)?(\d+)\s*gb/);

  let vcpu;
  let ramGB;
  if (students) {
    vcpu = Math.ceil(students / 10);
    ramGB = Math.ceil(students / 5);
  } else if (/machine learning|\bml\b|\bai\b|deep learning|training|model/.test(lower)) {
    vcpu = 8;
    ramGB = 16;
  } else if (/database|\bsql\b|postgres|mysql|mongo|redis/.test(lower)) {
    vcpu = 4;
    ramGB = 16;
  } else if (/\bwindows\b/.test(lower)) {
    vcpu = 4;
    ramGB = 8;
  } else if (/web|api|app|python|java|node|docker|lab|development|dev/.test(lower)) {
    vcpu = 2;
    ramGB = 4;
  } else {
    vcpu = 2;
    ramGB = 4;
  }

  if (explicitVcpu) vcpu = Number(explicitVcpu[1]);
  if (explicitRam) ramGB = Number(explicitRam[1]);
  vcpu = Math.min(Math.max(Math.round(vcpu), limits.minVcpu), limits.maxVcpu);
  ramGB = Math.min(Math.max(Math.round(ramGB), limits.minRamGB), limits.maxRamGB);

  let baseName = 'nimbus-vm';
  if (/python|programming|coding|software/.test(lower)) baseName = 'python-lab';
  else if (/machine learning|\bml\b|\bai\b/.test(lower)) baseName = 'ml-workspace';
  else if (/database|\bsql\b|postgres|mysql|mongo/.test(lower)) baseName = 'database';
  else if (/web|api|frontend|backend/.test(lower)) baseName = 'web-app';
  else if (/windows/.test(lower)) baseName = 'windows-server';
  else if (/lab/.test(lower)) baseName = 'lab-vm';
  const name = `${baseName}-vm`.slice(0, 72);

  const reasons = [];
  if (students) reasons.push(`sized for a lab of ${students} students (${vcpu} vCPU, ${ramGB} GB RAM)`);
  if (osImage.startsWith('ubuntu')) reasons.push('Ubuntu 24.04 is a free, widely supported Linux LTS for developer workloads');
  else if (osImage === 'windows-server-2022') reasons.push('Windows Server 2022 matches the requested Windows environment');
  else reasons.push(`${osImageName(osImage)} matches the requested OS`);
  if (explicitVcpu || explicitRam) reasons.push('explicit CPU/RAM values from your prompt were applied');

  const confidence = explicitVcpu || explicitRam || students ? 'high' : 'medium';
  return {
    name,
    vcpu,
    ramGB,
    osImage,
    osImageName: osImageName(osImage),
    quantity,
    rationale: `${reasons.join('; ')}.`,
    parser: 'rule-based',
    confidence,
  };
}

async function suggest(prompt) {
  const suggestion = analyzePrompt(prompt);
  const availability = await getAvailability();
  return {
    requiresConfirmation: true,
    confirmationMessage: 'Review and confirm the suggested specification before the VM is created.',
    suggestion,
    availability: {
      availableVcpu: availability.availableVcpu,
      availableRamGB: availability.availableRamGB,
      largestFreeVcpu: availability.largestFreeVcpu,
      largestFreeRamGB: availability.largestFreeRamGB,
      onlineHosts: availability.onlineHosts,
    },
  };
}

module.exports = { analyzePrompt, suggest };
