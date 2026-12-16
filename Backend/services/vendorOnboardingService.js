const { CITY_ZONE_MATCHING_ENABLED } = require('../utils/constants');
const Vendor = require('../models/Vendor');
const VendorBankDetails = require('../models/VendorBankDetails');
const VendorDocument = require('../models/VendorDocument');
const Booking = require('../models/Booking');
const WalletTransaction = require('../models/WalletTransaction');
const City = require('../models/City');
const { BOOKING_STATUS } = require('../utils/constants');
const { getSetting } = require('./settingsService');

const ACCEPTED_BOOKING_STATUSES = [
  BOOKING_STATUS.ACCEPTED,
  BOOKING_STATUS.EN_ROUTE,
  BOOKING_STATUS.VISITED,
  BOOKING_STATUS.REPORT_UPLOADED,
  BOOKING_STATUS.AWAITING_PAYMENT,
  BOOKING_STATUS.PAYMENT_SUCCESS,
  BOOKING_STATUS.PAID_FIRST,
  BOOKING_STATUS.COMPLETED,
  BOOKING_STATUS.BOREWELL_UPLOADED,
  BOOKING_STATUS.ADMIN_APPROVED,
  BOOKING_STATUS.APPROVED,
  BOOKING_STATUS.FINAL_SETTLEMENT,
  BOOKING_STATUS.FINAL_SETTLEMENT_COMPLETE,
  BOOKING_STATUS.SUCCESS
];

/**
 * Returns true once the expert has accepted at least one booking (or has prior wallet activity).
 */
async function hasVendorAcceptedBooking(vendorId, vendorDoc = null) {
  if (!vendorId) return false;
  if (vendorDoc && Number(vendorDoc.walletBalance) > 0) return true;
  const [hasAccepted, hasWalletTx] = await Promise.all([
    Booking.exists({
      vendor: vendorId,
      $or: [
        { acceptedAt: { $ne: null } },
        { status: { $in: ACCEPTED_BOOKING_STATUSES } },
        { vendorStatus: { $in: ACCEPTED_BOOKING_STATUSES } }
      ]
    }),
    WalletTransaction.exists({ vendor: vendorId })
  ]);
  return Boolean(hasAccepted || hasWalletTx);
}

const hasText = (val) => Boolean(val && String(val).trim().length > 0);

// Fields an admin may switch to optional. Everything else (including email) is always compulsory.
const CONFIGURABLE_FIELDS = ['gender', 'dob', 'bloodGroup', 'designation', 'profilePicture', 'equipmentPhoto', 'surveyPhotos'];

async function getOptionalExpertFields() {
  const value = await getSetting('EXPERT_OPTIONAL_FIELDS', []);
  return Array.isArray(value) ? value.filter((key) => CONFIGURABLE_FIELDS.includes(key)) : [];
}

/**
 * Pure computation of a vendor's onboarding/profile completion state.
 * Works identically for auth responses, profile updates, submit validation, and admin lead summaries.
 */
function computeVendorProfileCompletion(vendor, bankDetails = null, documents = [], options = {}) {
  const { optionalFields = [] } = options;
  // No caller can require an operating city while zone matching is off
  const hasActiveCities = CITY_ZONE_MATCHING_ENABLED && (options.hasActiveCities ?? true);
  const isRequired = (key) => !optionalFields.includes(key);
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
    if (vendor.documents.profilePicture?.url) docTypes.add('PROFILE_PICTURE');
    if (vendor.documents.aadharCard?.url || vendor.documents.aadharCards?.length) docTypes.add('AADHAR');
    if (vendor.documents.panCard?.url || vendor.documents.panCards?.length) docTypes.add('PAN');
    if (vendor.documents.certificates?.length) docTypes.add('CERTIFICATE');
    if (vendor.documents.equipmentPhoto?.url || vendor.documents.equipmentPhotos?.length) docTypes.add('EQUIPMENT_PHOTO');
  }

  const missingFields = [];

  // 1. Basic Info
  const basicMissing = [];
  if (!hasText(vendor.name)) basicMissing.push('Full Name');
  if (!hasText(vendor.email)) basicMissing.push('Email Address');
  if (!hasText(vendor.phone)) basicMissing.push('Mobile Number');
  if (isRequired('gender') && !hasText(vendor.gender)) basicMissing.push('Gender');
  if (isRequired('dob') && !hasText(vendor.dob)) basicMissing.push('Date of Birth');
  if (isRequired('bloodGroup') && !hasText(vendor.bloodGroup)) basicMissing.push('Blood Group');
  if (isRequired('designation') && !hasText(vendor.designation)) basicMissing.push('Designation');
  const hasProfilePhoto = hasText(vendor.profilePicture) || docTypes.has('PROFILE_PICTURE');
  if (isRequired('profilePicture') && !hasProfilePhoto) basicMissing.push('Passport Photo or Selfie');
  const basicComplete = basicMissing.length === 0;
  missingFields.push(...basicMissing);

  // 2. Qualification
  const qualMissing = [];
  if (!hasText(vendor.education)) qualMissing.push('Highest Qualification');
  if (!hasText(vendor.specialization)) qualMissing.push('Specialization');
  if (!hasText(vendor.institution)) qualMissing.push('College / University / Institution');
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
    trainingMissing.push('Per Visit Charge');
  }
  if (isRequired('equipmentPhoto') && !docTypes.has('EQUIPMENT_PHOTO')) trainingMissing.push('Equipment Photo');
  const galleryCount = Array.isArray(vendor.gallery) ? vendor.gallery.length : 0;
  if (isRequired('surveyPhotos') && galleryCount < 3) trainingMissing.push(`Survey Photos (${galleryCount}/3 uploaded)`);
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

  const stepOrder = ['basic', 'qualification', 'training', 'address', 'kyc'];
  const completedStepsCount = stepOrder.filter((key) => steps[key]).length;
  const percentage = Math.round((completedStepsCount / stepOrder.length) * 100);
  const firstIncomplete = stepOrder.find((key) => !steps[key]);

  return {
    percentage,
    completedStepsCount,
    totalSteps: stepOrder.length,
    steps,
    missingFields,
    stepMissing: {
      basic: basicMissing,
      qualification: qualMissing,
      training: trainingMissing,
      kyc: kycMissing,
      address: addressMissing
    },
    optionalFields,
    nextStep: firstIncomplete || 'submit',
    canSubmitForReview: completedStepsCount === stepOrder.length
  };
}

/**
 * Loads vendor, bank details, and active documents from DB and computes profileCompletion.
 */
async function getVendorCompletionSummary(vendorId) {
  const [vendor, bankDetails, documents, activeCitiesCount, optionalFields] = await Promise.all([
    Vendor.findById(vendorId).lean(),
    VendorBankDetails.findOne({ vendor: vendorId, isActive: { $ne: false } }).lean(),
    VendorDocument.find({ vendor: vendorId, isActive: { $ne: false } }).lean(),
    City.countDocuments({ isActive: true }),
    getOptionalExpertFields()
  ]);

  if (!vendor) return null;
  return computeVendorProfileCompletion(vendor, bankDetails, documents, {
    hasActiveCities: activeCitiesCount > 0,
    optionalFields
  });
}

/**
 * Formats VendorDocument rows (+ legacy embedded fallbacks) into vendor.documents
 * preserving singular fields and plural arrays for multi-document uploads.
 */
function formatVendorDocuments(documents = [], vendor = {}) {
  const formatted = {};
  const listKeyMap = {
    AADHAR: { listKey: 'aadharCards', singleKey: 'aadharCard', fallbackName: 'Aadhaar Card' },
    PAN: { listKey: 'panCards', singleKey: 'panCard', fallbackName: 'PAN Card' },
    CHEQUE: { listKey: null, singleKey: 'cancelledCheque' },
    GROUNDWATER_REG: { listKey: 'groundwaterRegDocs', singleKey: 'groundwaterRegDetails', fallbackName: 'Groundwater Reg.' },
    CERTIFICATE: { listKey: 'certificates', singleKey: null },
    PG_CERTIFICATE: { listKey: 'pgCertificates', singleKey: null, fallbackName: 'Post-Graduation Certificate' },
    TRAINING_CERTIFICATE: { listKey: 'trainingCertificates', singleKey: null },
    EQUIPMENT_PHOTO: { listKey: 'equipmentPhotos', singleKey: 'equipmentPhoto' },
    SAMPLE_REPORT: { listKey: 'sampleReports', singleKey: 'sampleReport' },
    PROFESSIONAL_MEMBERSHIP: { listKey: 'professionalMemberships', singleKey: 'professionalMembership' },
    REGISTRATION_CERTIFICATE: { listKey: 'registrationCertificates', singleKey: 'registrationCertificate' }
  };

  (Array.isArray(documents) ? documents : []).forEach((doc) => {
    if (!doc) return;
    if (doc.documentType === 'PROFILE_PICTURE') {
      formatted.profilePicture = {
        _id: doc._id,
        url: doc.url,
        publicId: doc.publicId,
        uploadedAt: doc.uploadedAt,
        status: doc.status
      };
      return;
    }
    const cfg = listKeyMap[doc.documentType];
    if (!cfg) return;
    const entry = {
      _id: doc._id,
      url: doc.url,
      publicId: doc.publicId,
      uploadedAt: doc.uploadedAt,
      name: doc.name || doc.certificateName || cfg.fallbackName || undefined,
      status: doc.status
    };
    if (cfg.listKey) {
      if (!formatted[cfg.listKey]) formatted[cfg.listKey] = [];
      formatted[cfg.listKey].push(entry);
    }
    if (cfg.singleKey && !formatted[cfg.singleKey]) {
      formatted[cfg.singleKey] = entry;
    }
  });

  if (vendor?.documents && typeof vendor.documents === 'object') {
    ['profilePicture', 'aadharCard', 'aadharCards', 'panCard', 'panCards', 'cancelledCheque', 'groundwaterRegDetails', 'groundwaterRegDocs', 'certificates', 'trainingCertificates', 'equipmentPhoto', 'equipmentPhotos', 'sampleReport', 'sampleReports', 'professionalMembership', 'professionalMemberships', 'registrationCertificate', 'registrationCertificates', 'pgCertificates'].forEach((k) => {
      if (!formatted[k] && vendor.documents[k]) {
        formatted[k] = vendor.documents[k];
      }
    });
  }

  if (!formatted.aadharCard && vendor?.aadharCard) {
    formatted.aadharCard = typeof vendor.aadharCard === 'string' ? { url: vendor.aadharCard } : vendor.aadharCard;
  }
  if (!formatted.aadharCards?.length && formatted.aadharCard) {
    formatted.aadharCards = [formatted.aadharCard];
  }
  if (!formatted.panCard && vendor?.panCard) {
    formatted.panCard = typeof vendor.panCard === 'string' ? { url: vendor.panCard } : vendor.panCard;
  }
  if (!formatted.panCards?.length && formatted.panCard) {
    formatted.panCards = [formatted.panCard];
  }
  if (!formatted.cancelledCheque && vendor?.cancelledCheque) {
    formatted.cancelledCheque = typeof vendor.cancelledCheque === 'string' ? { url: vendor.cancelledCheque } : vendor.cancelledCheque;
  }
  if (!formatted.groundwaterRegDetails && vendor?.groundwaterRegDetails) {
    formatted.groundwaterRegDetails = typeof vendor.groundwaterRegDetails === 'string' ? { url: vendor.groundwaterRegDetails } : vendor.groundwaterRegDetails;
  }
  if (!formatted.groundwaterRegDocs?.length && formatted.groundwaterRegDetails) {
    formatted.groundwaterRegDocs = [formatted.groundwaterRegDetails];
  }
  if (!formatted.equipmentPhotos?.length && formatted.equipmentPhoto) {
    formatted.equipmentPhotos = [formatted.equipmentPhoto];
  }
  if (!formatted.sampleReports?.length && formatted.sampleReport) {
    formatted.sampleReports = [formatted.sampleReport];
  }
  if (!formatted.professionalMemberships?.length && formatted.professionalMembership) {
    formatted.professionalMemberships = [formatted.professionalMembership];
  }
  if (!formatted.registrationCertificates?.length && formatted.registrationCertificate) {
    formatted.registrationCertificates = [formatted.registrationCertificate];
  }

  return formatted;
}

module.exports = {
  computeVendorProfileCompletion,
  getVendorCompletionSummary,
  getOptionalExpertFields,
  hasVendorAcceptedBooking,
  formatVendorDocuments
};
