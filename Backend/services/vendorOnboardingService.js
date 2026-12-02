const Vendor = require('../models/Vendor');
const VendorBankDetails = require('../models/VendorBankDetails');
const VendorDocument = require('../models/VendorDocument');
const City = require('../models/City');

const hasText = (val) => Boolean(val && String(val).trim().length > 0);

/**
 * Pure computation of a vendor's onboarding/profile completion state.
 * Works identically for auth responses, profile updates, submit validation, and admin lead summaries.
 */
function computeVendorProfileCompletion(vendor, bankDetails = null, documents = [], options = {}) {
  const { hasActiveCities = true } = options;
  if (!vendor) {
    return {
      percentage: 0,
      completedStepsCount: 0,
      totalSteps: 5,
      steps: {
        basic: false,
        qualification: false,
        training: false,
        kyc: false,
        address: false
      },
      missingFields: ['Profile record not found'],
      nextStep: 'basic',
      canSubmitForReview: false
    };
  }

  const docTypes = new Set(
    (Array.isArray(documents) ? documents : [])
      .filter((d) => d && d.isActive !== false && d.documentType)
      .map((d) => String(d.documentType).toUpperCase())
  );

  // Fallback support for legacy embedded documents object
  if (vendor.documents && typeof vendor.documents === 'object') {
    if (vendor.documents.aadharCard?.url || vendor.documents.aadharCards?.length) docTypes.add('AADHAR');
    if (vendor.documents.panCard?.url) docTypes.add('PAN');
    if (vendor.documents.certificates?.length) docTypes.add('CERTIFICATE');
    if (vendor.documents.equipmentPhoto?.url) docTypes.add('EQUIPMENT_PHOTO');
  }

  const missingFields = [];

  // 1. Basic Info
  const basicMissing = [];
  if (!hasText(vendor.name)) basicMissing.push('Full Name');
  if (!hasText(vendor.email)) basicMissing.push('Email Address');
  if (!hasText(vendor.phone)) basicMissing.push('Mobile Number');
  if (!hasText(vendor.gender)) basicMissing.push('Gender');
  if (!hasText(vendor.dob)) basicMissing.push('Date of Birth');
  if (!hasText(vendor.bloodGroup)) basicMissing.push('Blood Group');
  if (!hasText(vendor.designation)) basicMissing.push('Designation');
  const basicComplete = basicMissing.length === 0;
  missingFields.push(...basicMissing);

  // 2. Qualification
  const qualMissing = [];
  if (!hasText(vendor.education)) qualMissing.push('Highest Qualification');
  if (!hasText(vendor.specialization)) qualMissing.push('Specialization');
  if (!hasText(vendor.institution)) qualMissing.push('University / Institution');
  if (!hasText(vendor.graduationYear)) qualMissing.push('Graduation Year');
  if (vendor.experience === undefined || vendor.experience === null || Number(vendor.experience) < 0) {
    qualMissing.push('Years of Experience');
  }
  if (!docTypes.has('CERTIFICATE')) qualMissing.push('Degree Certificate');
  const qualificationComplete = qualMissing.length === 0;
  missingFields.push(...qualMissing);

  // 3. Equipment & Survey Details
  const trainingMissing = [];
  const hasMachine = hasText(vendor.machineType) || (Array.isArray(vendor.instruments) && vendor.instruments.length > 0);
  if (!hasMachine) trainingMissing.push('Survey Equipment Used');
  if (vendor.servicePrice === undefined || vendor.servicePrice === null || Number(vendor.servicePrice) <= 0) {
    trainingMissing.push('Survey Base Fee');
  }
  if (!docTypes.has('EQUIPMENT_PHOTO')) trainingMissing.push('Equipment Photo');
  const galleryCount = Array.isArray(vendor.gallery) ? vendor.gallery.length : 0;
  if (galleryCount < 3) trainingMissing.push(`Survey Photos (${galleryCount}/3 uploaded)`);
  const trainingComplete = trainingMissing.length === 0;
  missingFields.push(...trainingMissing);

  // 4. KYC & Bank Details
  const kycMissing = [];
  if (!hasText(vendor.isGstRegistered)) {
    kycMissing.push('GST Registration Status');
  } else if (vendor.isGstRegistered === 'Yes' && !hasText(vendor.gstNumber)) {
    kycMissing.push('GST Number');
  }
  if (!hasText(vendor.panNo)) kycMissing.push('PAN Number');
  if (!docTypes.has('PAN')) kycMissing.push('PAN Card Upload');
  if (!docTypes.has('AADHAR')) kycMissing.push('Aadhaar Card Upload');

  const activeBank = bankDetails || vendor.bankDetails || null;
  if (
    !activeBank ||
    !hasText(activeBank.accountHolderName) ||
    !hasText(activeBank.bankName) ||
    !hasText(activeBank.ifscCode) ||
    !hasText(activeBank.accountNumber)
  ) {
    kycMissing.push('Bank Account Details');
  }
  const kycComplete = kycMissing.length === 0;
  missingFields.push(...kycMissing);

  // 5. Address, Service Area & Zone
  const addressMissing = [];
  if (!hasText(vendor.state)) addressMissing.push('State');
  if (!hasText(vendor.district) && !hasText(vendor.address?.city)) addressMissing.push('District / City');
  const hasCoverageSelection = !hasActiveCities
    ? (hasText(vendor.state) && (hasText(vendor.district) || hasText(vendor.address?.city)))
    : Boolean(
        vendor.cityId ||
        vendor.zoneId ||
        vendor.coverageStatus === 'WAITLISTED_CITY' ||
        hasText(vendor.requestedCity)
      );
  if (!hasCoverageSelection) addressMissing.push('Operating City / Service Zone');
  if (!hasText(vendor.serviceRadius)) addressMissing.push('Service Radius');
  if (!hasText(vendor.willingToTravel)) {
    addressMissing.push('Willing to Travel Preference');
  } else if (vendor.willingToTravel === 'Yes' && (!Array.isArray(vendor.modeOfTravel) || vendor.modeOfTravel.length === 0)) {
    addressMissing.push('Mode of Travel');
  }
  const addressComplete = addressMissing.length === 0;
  missingFields.push(...addressMissing);

  const steps = {
    basic: basicComplete,
    qualification: qualificationComplete,
    training: trainingComplete,
    kyc: kycComplete,
    address: addressComplete
  };

  const stepOrder = ['basic', 'qualification', 'training', 'kyc', 'address'];
  const completedStepsCount = stepOrder.filter((key) => steps[key]).length;
  const percentage = Math.round((completedStepsCount / stepOrder.length) * 100);
  const firstIncomplete = stepOrder.find((key) => !steps[key]);

  return {
    percentage,
    completedStepsCount,
    totalSteps: stepOrder.length,
    steps,
    missingFields,
    nextStep: firstIncomplete || 'submit',
    canSubmitForReview: completedStepsCount === stepOrder.length
  };
}

/**
 * Loads vendor, bank details, and active documents from DB and computes profileCompletion.
 */
async function getVendorCompletionSummary(vendorId) {
  const [vendor, bankDetails, documents, activeCitiesCount] = await Promise.all([
    Vendor.findById(vendorId).lean(),
    VendorBankDetails.findOne({ vendor: vendorId, isActive: { $ne: false } }).lean(),
    VendorDocument.find({ vendor: vendorId, isActive: { $ne: false } }).lean(),
    City.countDocuments({ isActive: true })
  ]);

  if (!vendor) return null;
  return computeVendorProfileCompletion(vendor, bankDetails, documents, {
    hasActiveCities: activeCitiesCount > 0
  });
}

module.exports = {
  computeVendorProfileCompletion,
  getVendorCompletionSummary
};
