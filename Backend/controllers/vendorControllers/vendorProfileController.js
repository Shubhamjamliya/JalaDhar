const mongoose = require('mongoose');
const Vendor = require('../../models/Vendor');
const VendorBankDetails = require('../../models/VendorBankDetails');
const VendorDocument = require('../../models/VendorDocument');
const City = require('../../models/City');
const { validationResult } = require('express-validator');
const { validateAccountNumber, validateIFSC } = require('../../utils/bankValidator');
const { computeVendorProfileCompletion, getVendorCompletionSummary, getOptionalExpertFields, hasVendorAcceptedBooking, formatVendorDocuments } = require('../../services/vendorOnboardingService');
const { VENDOR_VERIFICATION_STATUS, CITY_ZONE_MATCHING_ENABLED } = require('../../utils/constants');
const { isRadiusMatchingEnabled, getDefaultRadiusKm, normalizeServiceRadius } = require('../../services/serviceRadiusService');
const { ensureVendorCoordinates } = require('../../services/vendorLocationService');
const { extractLatLng } = require('../../utils/geoZoneUtils');
const { uploadToCloudinary, deleteFromCloudinary } = require('../../services/cloudinaryService');

const readLocation = (vendor) => ({
  state: String(vendor.state || vendor.address?.state || '').trim().toLowerCase(),
  district: String(vendor.district || vendor.address?.district || '').trim().toLowerCase(),
  point: extractLatLng(vendor.address?.coordinates)
});

const isSamePoint = (a, b) =>
  Boolean(a && b) && Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

/**
 * Get vendor profile
 */
const getProfile = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.userId)
      .populate('services', 'name machineType price status')
      .select('-password -emailVerificationOTP -emailVerificationOTPExpiry')
      .lean();

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Get active bank details and documents from separate collections
    let [bankDetails, documents] = await Promise.all([
      VendorBankDetails.findOne({ vendor: req.userId, isActive: { $ne: false } }).lean(),
      VendorDocument.find({ vendor: req.userId, isActive: { $ne: false } }).lean()
    ]);

    if (!bankDetails && vendor.bankDetails) {
      bankDetails = vendor.bankDetails;
    }

    const formattedDocuments = formatVendorDocuments(documents, vendor);

    // Add bankDetails and documents to vendor object
    vendor.bankDetails = bankDetails || null;
    vendor.documents = formattedDocuments;
    vendor.documentsList = documents || [];

    if (!vendor.profilePicture && formattedDocuments.profilePicture?.url) {
      vendor.profilePicture = formattedDocuments.profilePicture.url;
    }

    // Extract unique instruments from services or machineType if instruments is empty
    const instrumentsSet = new Set();
    if (vendor.instruments && Array.isArray(vendor.instruments) && vendor.instruments.length > 0) {
      vendor.instruments.forEach(inst => {
        const name = typeof inst === 'object' ? (inst.name || inst.category) : inst;
        if (name) instrumentsSet.add(name);
      });
    }
    if (vendor.services && Array.isArray(vendor.services)) {
      vendor.services.forEach(service => {
        if (service.machineType) {
          const types = service.machineType.split(',').map(t => t.trim()).filter(Boolean);
          types.forEach(type => instrumentsSet.add(type));
        }
      });
    }
    if (vendor.machineType) {
      const types = vendor.machineType.split(',').map(t => t.trim()).filter(Boolean);
      types.forEach(type => instrumentsSet.add(type));
    }

    if (instrumentsSet.size > 0) {
      vendor.instruments = Array.from(instrumentsSet);
    }

    // Ensure educationalQualifications has items if education is stored
    if ((!vendor.educationalQualifications || vendor.educationalQualifications.length === 0) && vendor.education) {
      const parsedYear = vendor.graduationYear ? parseInt(vendor.graduationYear, 10) : NaN;
      vendor.educationalQualifications = [{
        degree: vendor.education,
        institution: vendor.institution || 'Verified on File',
        ...(Number.isFinite(parsedYear) ? { year: parsedYear } : {}),
        specialization: vendor.specialization || ''
      }];
    }

    vendor.expertId = vendor.expertId || (vendor._id ? `EXP-${vendor._id.toString().slice(-6).toUpperCase()}` : null);
    const [activeCitiesCount, optionalFields, hasAcceptedBooking] = await Promise.all([
      City.countDocuments({ isActive: true }),
      getOptionalExpertFields(),
      hasVendorAcceptedBooking(req.userId, vendor)
    ]);
    const profileCompletion = computeVendorProfileCompletion(vendor, bankDetails, documents, {
      hasActiveCities: activeCitiesCount > 0,
      optionalFields
    });
    vendor.profileCompletion = profileCompletion;
    vendor.hasAcceptedBooking = hasAcceptedBooking;

    res.json({
      success: true,
      message: 'Profile retrieved successfully',
      data: {
        vendor,
        profileCompletion,
        hasAcceptedBooking
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve profile',
      error: error.message
    });
  }
};

/**
 * Update vendor profile
 */
const updateProfile = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.userId;
    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Allowed fields to update (excluding bankDetails which is in separate collection)
    const allowedFields = [
      'name',
      'phone',
      'dob',
      'bloodGroup',
      'gender',
      'designation',
      'panNo',
      'isGstRegistered',
      'gstNumber',
      'education',
      'institution',
      'graduationYear',
      'specialization',
      'surveysCompleted',
      'machineType',
      'address',
      'district',
      'state',
      'serviceRadius',
      'multipleStates',
      'willingToTravel',
      'modeOfTravel',
      'travelChargesPerKm',
      'serviceAreas',
      'educationalQualifications',
      'experience',
      'experienceDetails',
      'instruments',
      'servicePrice',
      'serviceCharges',
      'languages',
      'travelChargesPolicy',
      'availableServices',
      'workingDays',
      'workingHours',
      'aboutExpert',
      'isOnline',
      'pausedUntil',
      'pauseReason'
    ];

    if (req.body.email !== undefined) {
      const rawEmail = String(req.body.email || '').trim().toLowerCase();
      if (!rawEmail) {
        return res.status(400).json({ success: false, message: 'Email address is required' });
      }
      if (!/^\S+@\S+\.\S+$/.test(rawEmail)) {
        return res.status(400).json({ success: false, message: 'Please provide a valid email address' });
      }
      const existingEmailVendor = await Vendor.findOne({ email: rawEmail, _id: { $ne: vendorId } }).select('_id');
      if (existingEmailVendor) {
        return res.status(400).json({ success: false, message: 'Email address is already registered with another account' });
      }
      vendor.email = rawEmail;
    }

    // Location before this update, to tell a real move from an unchanged resend
    const locationBefore = readLocation(vendor);

    // Update allowed fields
    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        let value = req.body[field];

        // Sanitize empty strings for enum fields
        if ((field === 'bloodGroup' || field === 'gender' || field === 'designation' || field === 'willingToTravel') && value === '') {
          value = null;
        }

        if (typeof value === 'string' && (
          field === 'address' ||
          field === 'educationalQualifications' ||
          field === 'instruments' ||
          field === 'languages' ||
          field === 'availableServices' ||
          field === 'workingDays' ||
          field === 'workingHours' ||
          field === 'multipleStates' ||
          field === 'modeOfTravel' ||
          field === 'serviceAreas'
        )) {
          try {
            vendor[field] = JSON.parse(value);
          } catch (e) {
            if (field === 'multipleStates' || field === 'modeOfTravel' || field === 'serviceAreas') {
              vendor[field] = value.split(',').map(s => s.trim()).filter(Boolean);
            } else {
              vendor[field] = value;
            }
          }
        } else if (field === 'servicePrice' || field === 'travelChargesPerKm') {
          vendor[field] = (value !== null && value !== '' && value !== undefined) ? parseFloat(value) : (field === 'travelChargesPerKm' ? 0 : null);
        } else {
          vendor[field] = value;
        }
      }
    });

    vendor.markModified('workingDays');
    vendor.markModified('workingHours');
    vendor.markModified('address');
    vendor.markModified('multipleStates');
    vendor.markModified('modeOfTravel');
    vendor.markModified('serviceAreas');
    vendor.markModified('instruments');
    vendor.markModified('educationalQualifications');

    if (isRadiusMatchingEnabled()) {
      if (req.body.serviceRadius !== undefined) {
        vendor.serviceRadius = normalizeServiceRadius(req.body.serviceRadius, await getDefaultRadiusKm());
      }
      if (req.body.address !== undefined || req.body.district !== undefined || req.body.state !== undefined) {
        const locationAfter = readLocation(vendor);
        const stateChanged = locationAfter.state !== locationBefore.state;

        // A paused State blocks experts moving into it, not those already there
        if (stateChanged) {
          const { checkAreaAvailability } = require('../../services/zoneService');
          const areaCheck = await checkAreaAvailability({ state: locationAfter.state });
          if (areaCheck.blocked) {
            return res.status(400).json({
              success: false,
              areaDisabled: true,
              disabledScope: areaCheck.scope,
              message: areaCheck.unavailableMessage
            });
          }
        }

        const moved = Boolean(
          (locationBefore.district && locationAfter.district !== locationBefore.district) ||
          (locationBefore.state && stateChanged)
        );
        // The form resends the old pin when only the district is changed
        if (moved && isSamePoint(locationBefore.point, locationAfter.point)) {
          vendor.set('address.coordinates', undefined);
          vendor.set('address.geoLocation', undefined);
        }
        const located = await ensureVendorCoordinates(vendor, { districtOnly: moved });
        if (!located && moved) {
          return res.status(400).json({
            success: false,
            message: 'We could not find your new district on the map. Please pin your location and save again.'
          });
        }
      }
    }

    // Validate and synchronize cityId, coverAllCityZones, zoneId, waitlistCity & additionalZoneIds when updated
    if (CITY_ZONE_MATCHING_ENABLED && (
      req.body.cityId !== undefined ||
      req.body.coverAllCityZones !== undefined ||
      req.body.zoneId !== undefined ||
      req.body.address !== undefined ||
      req.body.additionalZoneIds !== undefined ||
      req.body.waitlistCity !== undefined
    )) {
      const { extractLatLng } = require('../../utils/geoZoneUtils');
      const {
        isPointInZone,
        detectZoneForPoint,
        getZoneEnforcementStatus,
        getEffectiveActiveZoneById,
        checkAreaAvailability,
        validateActiveCityAndState
      } = require('../../services/zoneService');
      const coords = extractLatLng(vendor.address?.coordinates);
      const enforcement = await getZoneEnforcementStatus();
      let cityChanged = false;

      const isWaitlistRequested = req.body.waitlistCity === true || req.body.waitlistCity === 'true';
      if (isWaitlistRequested) {
        vendor.cityId = null;
        vendor.zoneId = null;
        vendor.coverageStatus = 'WAITLISTED_CITY';
        vendor.requestedCity = req.body.requestedCity || vendor.district || vendor.address?.city || null;
      } else if (req.body.waitlistCity === false || req.body.waitlistCity === 'false') {
        vendor.requestedCity = null;
        if (vendor.coverageStatus === 'WAITLISTED_CITY') {
          vendor.coverageStatus = 'UNASSIGNED';
        }
      }

      if (!isWaitlistRequested && req.body.cityId !== undefined) {
        if (!req.body.cityId) {
          cityChanged = Boolean(vendor.cityId);
          vendor.cityId = null;
        } else {
          const cityCheck = await validateActiveCityAndState(req.body.cityId);
          if (!cityCheck.valid) {
            return res.status(400).json({ success: false, message: cityCheck.message });
          }
          const { cityDoc } = cityCheck;
          cityChanged = String(vendor.cityId || '') !== String(cityDoc._id);
          vendor.cityId = cityDoc._id;
          vendor.stateId = cityDoc.stateId || vendor.stateId || null;
          if (!vendor.address) vendor.address = {};
          if (!vendor.address.city) vendor.address.city = cityDoc.name;
          if (!vendor.state && cityDoc.stateName) vendor.state = cityDoc.stateName;
        }
      }

      if (cityChanged && !req.body.zoneId) {
        vendor.zoneId = null;
      }

      if (!vendor.cityId) {
        const areaCheck = await checkAreaAvailability({
          state: vendor.state || vendor.address?.state || '',
          city: vendor.address?.city || vendor.district || '',
          lat: coords?.lat,
          lng: coords?.lng
        });
        if (areaCheck.blocked) {
          return res.status(400).json({
            success: false,
            areaDisabled: true,
            disabledScope: areaCheck.scope,
            message: areaCheck.unavailableMessage
          });
        }
      }

      if (req.body.coverAllCityZones !== undefined) {
        vendor.coverAllCityZones = req.body.coverAllCityZones === true || req.body.coverAllCityZones === 'true';
      }

      if (req.body.zoneId === null || req.body.zoneId === '') {
        vendor.zoneId = null;
      } else if (req.body.zoneId) {
        if (!coords) {
          return res.status(400).json({
            success: false,
            message: 'Valid map coordinates are required to verify the selected service zone'
          });
        }
        const zoneCheck = await isPointInZone(coords.lat, coords.lng, req.body.zoneId);
        if (!zoneCheck.zone) {
          return res.status(400).json({
            success: false,
            message: 'Selected service zone is not found or inactive'
          });
        }
        if (!zoneCheck.inside) {
          return res.status(400).json({
            success: false,
            message: `Your address coordinates lie outside the "${zoneCheck.zone.displayName || zoneCheck.zone.name}" service zone`
          });
        }
        if (
          vendor.cityId &&
          zoneCheck.zone.cityId &&
          String(vendor.cityId) !== String(zoneCheck.zone.cityId)
        ) {
          return res.status(400).json({
            success: false,
            message: 'Selected service zone does not belong to your selected operating city'
          });
        }
        vendor.zoneId = zoneCheck.zone._id;
        if (!vendor.cityId && zoneCheck.zone.cityId) vendor.cityId = zoneCheck.zone.cityId;
        if (!vendor.stateId && zoneCheck.zone.stateId) vendor.stateId = zoneCheck.zone.stateId;
      } else if (req.body.address !== undefined && coords && enforcement.hasActiveZones) {
        const detection = await detectZoneForPoint(coords.lat, coords.lng);
        if (detection.zone) {
          vendor.zoneId = detection.zone._id;
        } else if (enforcement.strictZoneEnforcement && !vendor.cityId) {
          return res.status(400).json({
            success: false,
            message: 'Updated business coordinates lie outside all active service zones'
          });
        }
      }

      if (vendor.cityId && vendor.coverAllCityZones === false && !vendor.zoneId) {
        const Zone = require('../../models/Zone');
        const cityZoneCount = await Zone.countDocuments({ cityId: vendor.cityId, isActive: true });
        if (cityZoneCount > 1) {
          return res.status(400).json({
            success: false,
            message: 'Please select a primary service zone or enable serving all active zones in this city'
          });
        }
      }

      if (vendor.cityId || vendor.zoneId) {
        vendor.coverageStatus = 'ACTIVE_CITY';
      } else if (vendor.coverageStatus !== 'WAITLISTED_CITY') {
        vendor.coverageStatus = 'UNASSIGNED';
      }

      if (req.body.additionalZoneIds !== undefined) {
        let rawExtra = req.body.additionalZoneIds;
        if (typeof rawExtra === 'string') {
          try {
            rawExtra = JSON.parse(rawExtra);
          } catch (e) {
            rawExtra = rawExtra.split(',').map((s) => s.trim()).filter(Boolean);
          }
        }
        rawExtra = Array.isArray(rawExtra) ? rawExtra : [];
        const primaryStr = vendor.zoneId ? vendor.zoneId.toString() : null;
        const validExtras = [];
        for (const zId of rawExtra) {
          if (!zId || String(zId) === primaryStr) continue;
          const activeZone = await getEffectiveActiveZoneById(zId);
          if (activeZone && !validExtras.some((id) => id.toString() === activeZone._id.toString())) {
            validExtras.push(activeZone._id);
          }
        }
        vendor.additionalZoneIds = validExtras;
      }
    }

    // Parse and validate bankDetails BEFORE saving vendor to avoid partial profile saves on invalid bank input
    let parsedBankDetailsData = null;
    if (req.body.bankDetails !== undefined || req.body['bankDetails[accountHolderName]'] !== undefined || req.body.accountNumber !== undefined) {
      if (typeof req.body.bankDetails === 'string') {
        try {
          parsedBankDetailsData = JSON.parse(req.body.bankDetails);
        } catch (e) {
          parsedBankDetailsData = null;
        }
      } else if (typeof req.body.bankDetails === 'object') {
        parsedBankDetailsData = req.body.bankDetails;
      }

      if (!parsedBankDetailsData) {
        const holder = req.body['bankDetails[accountHolderName]'] || req.body['bankDetails.accountHolderName'] || req.body.accountHolderName;
        const num = req.body['bankDetails[accountNumber]'] || req.body['bankDetails.accountNumber'] || req.body.accountNumber;
        const ifsc = req.body['bankDetails[ifscCode]'] || req.body['bankDetails.ifscCode'] || req.body.ifscCode;
        const bank = req.body['bankDetails[bankName]'] || req.body['bankDetails.bankName'] || req.body.bankName;
        const branch = req.body['bankDetails[branchName]'] || req.body['bankDetails.branchName'] || req.body.branchName;
        if (holder && num && ifsc && bank) {
          parsedBankDetailsData = {
            accountHolderName: holder,
            accountNumber: num,
            ifscCode: ifsc,
            bankName: bank,
            branchName: branch || null
          };
        }
      }

      if (parsedBankDetailsData && parsedBankDetailsData.accountNumber) {
        const accCheck = validateAccountNumber(parsedBankDetailsData.accountNumber);
        if (!accCheck.isValid) {
          return res.status(400).json({ success: false, message: accCheck.message });
        }
        const ifscCheck = validateIFSC(parsedBankDetailsData.ifscCode);
        if (!ifscCheck.isValid) {
          return res.status(400).json({ success: false, message: ifscCheck.message });
        }
        parsedBankDetailsData.accountNumber = accCheck.sanitized;
        parsedBankDetailsData.ifscCode = ifscCheck.sanitized;
      }
    }

    let parsedAdditionalAccounts = undefined;
    if (req.body.additionalAccounts !== undefined) {
      let rawAdditional = req.body.additionalAccounts;
      if (typeof rawAdditional === 'string') {
        try {
          rawAdditional = JSON.parse(rawAdditional);
        } catch {
          rawAdditional = [];
        }
      }
      if (Array.isArray(rawAdditional)) {
        parsedAdditionalAccounts = [];
        for (const acc of rawAdditional) {
          if (!acc?.accountNumber) continue;
          const accCheck = validateAccountNumber(acc.accountNumber);
          if (!accCheck.isValid) {
            return res.status(400).json({ success: false, message: accCheck.message });
          }
          const ifscCheck = validateIFSC(acc.ifscCode);
          if (!ifscCheck.isValid) {
            return res.status(400).json({ success: false, message: ifscCheck.message });
          }
          parsedAdditionalAccounts.push({
            id: acc.id || String(Date.now()),
            accountHolderName: acc.accountHolderName || '',
            accountNumber: accCheck.sanitized,
            ifscCode: ifscCheck.sanitized,
            bankName: acc.bankName || '',
            branchName: acc.branchName || null,
            isVerified: Boolean(acc.isVerified)
          });
        }
      }
    }

    await vendor.save();

    // Sync vendor's updated service price, machineType, category to any referenced Service records
    try {
      const Service = require('../../models/Service');
      const serviceUpdates = {};
      if (vendor.servicePrice !== undefined && vendor.servicePrice !== null) {
        serviceUpdates.price = vendor.servicePrice;
      }
      if (vendor.machineType) {
        serviceUpdates.machineType = vendor.machineType;
      }
      if (vendor.designation) {
        serviceUpdates.category = vendor.designation;
      }
      if (Object.keys(serviceUpdates).length > 0) {
        await Service.updateMany(
          { vendor: vendor._id },
          { $set: serviceUpdates }
        );
      }
    } catch (syncErr) {
      console.warn('Could not sync Service collection with vendor profile:', syncErr.message);
    }

    // Persist validated bank details + optional additional accounts
    let savedBankDetails = null;
    if ((parsedBankDetailsData && parsedBankDetailsData.accountNumber) || parsedAdditionalAccounts !== undefined) {
      let bankDetails = await VendorBankDetails.findOne({ vendor: vendorId });

      if (bankDetails) {
        if (parsedBankDetailsData && parsedBankDetailsData.accountNumber) {
          bankDetails.previousAccountNumber = bankDetails.accountNumber;
          bankDetails.accountHolderName = parsedBankDetailsData.accountHolderName;
          bankDetails.accountNumber = parsedBankDetailsData.accountNumber;
          bankDetails.ifscCode = parsedBankDetailsData.ifscCode ? parsedBankDetailsData.ifscCode.toUpperCase() : bankDetails.ifscCode;
          bankDetails.bankName = parsedBankDetailsData.bankName;
          bankDetails.branchName = parsedBankDetailsData.branchName || null;
        }
        if (parsedAdditionalAccounts !== undefined) {
          bankDetails.additionalAccounts = parsedAdditionalAccounts;
        }
        bankDetails.isActive = true;
        bankDetails.updatedBy = vendorId;
        await bankDetails.save();
      } else if (parsedBankDetailsData && parsedBankDetailsData.accountNumber) {
        bankDetails = await VendorBankDetails.create({
          vendor: vendorId,
          accountHolderName: parsedBankDetailsData.accountHolderName,
          accountNumber: parsedBankDetailsData.accountNumber,
          ifscCode: parsedBankDetailsData.ifscCode ? parsedBankDetailsData.ifscCode.toUpperCase() : '',
          bankName: parsedBankDetailsData.bankName,
          branchName: parsedBankDetailsData.branchName || null,
          additionalAccounts: parsedAdditionalAccounts || [],
          isActive: true,
          isVerified: false,
          updatedBy: vendorId
        });
      }
      if (bankDetails) {
        savedBankDetails = bankDetails.toObject ? bankDetails.toObject() : bankDetails;
      }
    }

    const vendorResponse = vendor.toObject();
    if (savedBankDetails) {
      vendorResponse.bankDetails = savedBankDetails;
    }
    const profileCompletion = await getVendorCompletionSummary(vendorId);
    vendorResponse.profileCompletion = profileCompletion;

    res.json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        vendor: vendorResponse,
        profileCompletion
      }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update profile',
      error: error.message
    });
  }
};

/**
 * Upload/Update profile picture
 */
const uploadProfilePicture = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please upload an image file'
      });
    }

    const vendor = await Vendor.findById(req.userId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Find existing active profile picture document(s) before uploading
    const existingProfilePics = await VendorDocument.find({
      vendor: req.userId,
      documentType: 'PROFILE_PICTURE',
      isActive: { $ne: false }
    }).sort({ uploadedAt: -1 });
    const latestExistingPic = existingProfilePics[0] || null;

    // Upload new profile picture first so failed uploads never orphan/delete existing photo
    const result = await uploadToCloudinary(req.file.buffer, 'vendor-documents/profile');

    // Create new profile picture document
    const profilePictureDoc = await VendorDocument.create({
      vendor: req.userId,
      documentType: 'PROFILE_PICTURE',
      url: result.secure_url,
      publicId: result.public_id,
      uploadedAt: new Date(),
      status: latestExistingPic?.status || 'PENDING', // Keep previous status if exists
      version: latestExistingPic ? (latestExistingPic.version || 1) + 1 : 1
    });

    if (existingProfilePics.length > 0) {
      await VendorDocument.updateMany(
        { _id: { $in: existingProfilePics.map((d) => d._id) } },
        { $set: { isActive: false } }
      );
      for (const oldPic of existingProfilePics) {
        if (oldPic.publicId) {
          try {
            await deleteFromCloudinary(oldPic.publicId);
          } catch (delErr) {
            console.warn('Could not delete old profile picture from Cloudinary:', delErr.message);
          }
        }
      }
    }

    vendor.profilePicture = profilePictureDoc.url;
    await vendor.save();

    const profileCompletion = await getVendorCompletionSummary(req.userId);
    res.json({
      success: true,
      message: 'Profile picture uploaded successfully',
      data: {
        profilePicture: {
          url: profilePictureDoc.url,
          publicId: profilePictureDoc.publicId,
          uploadedAt: profilePictureDoc.uploadedAt
        },
        profileCompletion
      }
    });
  } catch (error) {
    console.error('Upload profile picture error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to upload profile picture',
      error: error.message
    });
  }
};

/**
 * Upload gallery images
 */
const uploadGalleryImages = async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please upload at least one image'
      });
    }

    const vendor = await Vendor.findById(req.userId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const uploadedImages = [];
    const captions = req.body.captions ? (typeof req.body.captions === 'string' ? JSON.parse(req.body.captions) : req.body.captions) : [];

    // Upload each image
    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      const result = await uploadToCloudinary(file.buffer, 'vendor-documents/gallery');

      const imageData = {
        url: result.secure_url,
        publicId: result.public_id,
        uploadedAt: new Date(),
        caption: captions[i] || ''
      };

      vendor.gallery.push(imageData);
      uploadedImages.push(imageData);
    }

    await vendor.save();

    const profileCompletion = await getVendorCompletionSummary(req.userId);
    res.json({
      success: true,
      message: `${uploadedImages.length} image(s) uploaded successfully`,
      data: {
        images: uploadedImages,
        totalImages: vendor.gallery.length,
        profileCompletion
      }
    });
  } catch (error) {
    console.error('Upload gallery images error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to upload gallery images',
      error: error.message
    });
  }
};

/**
 * Delete gallery image
 */
const deleteGalleryImage = async (req, res) => {
  try {
    const { imageId } = req.params;

    const vendor = await Vendor.findById(req.userId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Find the image in gallery
    const imageIndex = vendor.gallery.findIndex(
      img => img._id.toString() === imageId
    );

    if (imageIndex === -1) {
      return res.status(404).json({
        success: false,
        message: 'Image not found'
      });
    }

    const image = vendor.gallery[imageIndex];

    // Delete from Cloudinary
    if (image.publicId) {
      await deleteFromCloudinary(image.publicId);
    }

    // Remove from gallery array
    vendor.gallery.splice(imageIndex, 1);
    await vendor.save();

    const profileCompletion = await getVendorCompletionSummary(req.userId);
    res.json({
      success: true,
      message: 'Image deleted successfully',
      data: {
        remainingImages: vendor.gallery.length,
        profileCompletion
      }
    });
  } catch (error) {
    console.error('Delete gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete image',
      error: error.message
    });
  }
};



/**
 * Get payment collection status
 */
const getPaymentStatus = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.userId)
      .select('paymentCollection name email');

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    res.json({
      success: true,
      message: 'Payment status retrieved successfully',
      data: {
        paymentCollection: vendor.paymentCollection,
        vendor: {
          id: vendor._id,
          name: vendor.name,
          email: vendor.email
        }
      }
    });
  } catch (error) {
    console.error('Get payment status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve payment status',
      error: error.message
    });
  }
};

/**
 * Toggle vendor real-time online status / smart pause
 */
const toggleOnlineStatus = async (req, res) => {
  try {
    const vendorId = req.userId;
    const { isOnline, pauseDuration, pauseReason } = req.body;

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    if (vendor.verificationStatus === VENDOR_VERIFICATION_STATUS.INCOMPLETE || !vendor.isApproved) {
      return res.status(403).json({
        success: false,
        message: 'Complete your profile and admin verification to go online.'
      });
    }

    const newOnlineStatus = typeof isOnline === 'boolean' ? isOnline : !vendor.isOnline;
    vendor.isOnline = newOnlineStatus;

    if (newOnlineStatus) {
      vendor.lastOnlineAt = new Date();
      vendor.pausedUntil = null;
      vendor.pauseReason = null;
    } else {
      vendor.lastOfflineAt = new Date();
      vendor.pauseReason = pauseReason || (pauseDuration === '2_HOURS' ? 'QUICK_BREAK' : pauseDuration === 'REST_OF_TODAY' ? 'BUSY_TODAY' : 'MANUAL');

      if (pauseDuration === '2_HOURS') {
        const pauseDate = new Date();
        pauseDate.setHours(pauseDate.getHours() + 2);
        vendor.pausedUntil = pauseDate;
      } else if (pauseDuration === 'REST_OF_TODAY') {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        let startHour = 8;
        let startMin = 0;
        if (vendor.workingHours && vendor.workingHours.start) {
          const [h, m] = vendor.workingHours.start.split(':').map(Number);
          if (!isNaN(h)) startHour = h;
          if (!isNaN(m)) startMin = m;
        }
        tomorrow.setHours(startHour, startMin, 0, 0);
        vendor.pausedUntil = tomorrow;
      } else {
        vendor.pausedUntil = null;
      }
    }

    await vendor.save();

    // Broadcast status change via Socket.IO if available
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        io.emit('vendor_online_status_changed', {
          vendorId: vendor._id,
          isOnline: vendor.isOnline,
          pausedUntil: vendor.pausedUntil,
          pauseReason: vendor.pauseReason,
          timestamp: new Date()
        });
      }
    } catch (socketErr) {
      console.warn('[Socket] Could not broadcast vendor status update:', socketErr.message);
    }

    res.json({
      success: true,
      message: `Status updated to ${vendor.isOnline ? 'Online' : 'Offline'}`,
      data: {
        vendor: {
          _id: vendor._id,
          isOnline: vendor.isOnline,
          pausedUntil: vendor.pausedUntil,
          pauseReason: vendor.pauseReason,
          lastOnlineAt: vendor.lastOnlineAt,
          lastOfflineAt: vendor.lastOfflineAt
        }
      }
    });
  } catch (error) {
    console.error('Toggle online status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update availability status',
      error: error.message
    });
  }
};

/**
 * Upload or replace a KYC document (used when MORE_DOCS_NEEDED or updating docs)
 * POST /api/vendors/documents
 */
const uploadKycDocument = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select a document file to upload'
      });
    }

    const rawType = String(req.body.documentType || '').trim().toUpperCase();
    const allowedTypes = [
      'PROFILE_PICTURE',
      'AADHAR',
      'PAN',
      'CERTIFICATE',
      'PG_CERTIFICATE',
      'CHEQUE',
      'GROUNDWATER_REG',
      'TRAINING_CERTIFICATE',
      'EQUIPMENT_PHOTO',
      'SAMPLE_REPORT',
      'PROFESSIONAL_MEMBERSHIP',
      'REGISTRATION_CERTIFICATE'
    ];
    if (!allowedTypes.includes(rawType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid document type specified'
      });
    }

    const vendor = await Vendor.findById(req.userId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const folderMap = {
      PROFILE_PICTURE: 'vendor-documents/profile',
      AADHAR: 'vendor-documents/aadhar',
      PAN: 'vendor-documents/pan',
      CHEQUE: 'vendor-documents/cheque',
      CERTIFICATE: 'vendor-documents/certificates',
      PG_CERTIFICATE: 'vendor-documents/certificates',
      GROUNDWATER_REG: 'vendor-documents/groundwater',
      TRAINING_CERTIFICATE: 'vendor-documents/training',
      EQUIPMENT_PHOTO: 'vendor-documents/equipment',
      SAMPLE_REPORT: 'vendor-documents/sample-reports',
      PROFESSIONAL_MEMBERSHIP: 'vendor-documents/memberships',
      REGISTRATION_CERTIFICATE: 'vendor-documents/registrations'
    };

    const replaceDocId = req.body.replaceDocId ? String(req.body.replaceDocId).trim() : null;
    const shouldReplaceSingle = rawType === 'PROFILE_PICTURE' || req.body.replace === 'true' || Boolean(replaceDocId);

    const existingDocs = await VendorDocument.find({
      vendor: req.userId,
      documentType: rawType,
      isActive: { $ne: false }
    }).sort({ uploadedAt: -1 });

    // Upload first so a failed upload never deletes an existing valid document
    const result = await uploadToCloudinary(
      req.file.buffer,
      folderMap[rawType] || 'vendor-documents',
      { resource_type: 'auto' }
    );

    const docsToDeactivate = rawType === 'PROFILE_PICTURE'
      ? existingDocs
      : shouldReplaceSingle
        ? (replaceDocId ? existingDocs.filter((d) => String(d._id) === replaceDocId) : existingDocs.slice(0, 1))
        : [];

    const newDoc = await VendorDocument.create({
      vendor: req.userId,
      documentType: rawType,
      url: result.secure_url,
      publicId: result.public_id,
      name: req.body.name || req.file.originalname,
      uploadedAt: new Date(),
      status: 'PENDING',
      version: existingDocs.length + 1
    });

    if (docsToDeactivate.length > 0) {
      await VendorDocument.updateMany(
        { _id: { $in: docsToDeactivate.map((d) => d._id) } },
        { $set: { isActive: false } }
      );
      for (const oldDoc of docsToDeactivate) {
        if (oldDoc.publicId) {
          try {
            const resType = oldDoc.url?.toLowerCase().includes('.pdf') ? 'raw' : 'image';
            await deleteFromCloudinary(oldDoc.publicId, { resource_type: resType });
          } catch (delErr) {
            console.warn('Could not delete previous KYC document from Cloudinary:', delErr.message);
          }
        }
      }
    }

    let vendorChanged = false;
    if (rawType === 'PROFILE_PICTURE') {
      vendor.profilePicture = newDoc.url;
      vendorChanged = true;
    }
    if (vendorChanged) {
      await vendor.save();
    }

    const profileCompletion = await getVendorCompletionSummary(req.userId);

    res.json({
      success: true,
      message: vendor.verificationStatus === 'MORE_DOCS_NEEDED'
        ? 'Document uploaded. Submit for verification once your corrections are complete'
        : 'Document uploaded successfully',
      data: { document: newDoc, profileCompletion }
    });
  } catch (error) {
    console.error('Upload KYC document error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to upload document',
      error: error.message
    });
  }
};

/**
 * Delete a specific uploaded document by ID
 * DELETE /api/vendors/documents/:documentId
 */
const deleteKycDocument = async (req, res) => {
  try {
    const { documentId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(documentId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid document ID'
      });
    }

    const doc = await VendorDocument.findOne({
      _id: documentId,
      vendor: req.userId,
      isActive: { $ne: false }
    });

    if (!doc) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    if (doc.publicId) {
      try {
        const resType = doc.url?.toLowerCase().includes('.pdf') ? 'raw' : 'image';
        await deleteFromCloudinary(doc.publicId, { resource_type: resType });
      } catch (delErr) {
        console.warn('Could not delete KYC document from Cloudinary:', delErr.message);
      }
    }

    doc.isActive = false;
    await doc.save();

    if (doc.documentType === 'PROFILE_PICTURE') {
      const nextPic = await VendorDocument.findOne({
        vendor: req.userId,
        documentType: 'PROFILE_PICTURE',
        isActive: { $ne: false }
      }).sort({ uploadedAt: -1 });
      await Vendor.findByIdAndUpdate(req.userId, { $set: { profilePicture: nextPic?.url || null } });
    }

    const profileCompletion = await getVendorCompletionSummary(req.userId);
    return res.json({
      success: true,
      message: 'Document removed successfully',
      data: { profileCompletion }
    });
  } catch (error) {
    console.error('Delete KYC document error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to remove document',
      error: error.message
    });
  }
};

/**
 * Submit completed onboarding profile for Admin KYC review
 * POST /api/vendors/profile/submit-application
 */
const submitApplication = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.userId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const profileCompletion = await getVendorCompletionSummary(vendor._id);
    if (!profileCompletion || !profileCompletion.canSubmitForReview) {
      return res.status(400).json({
        success: false,
        message: 'Please complete all required profile steps before submitting for verification.',
        data: { profileCompletion }
      });
    }

    if (
      vendor.verificationStatus === VENDOR_VERIFICATION_STATUS.INCOMPLETE ||
      vendor.verificationStatus === VENDOR_VERIFICATION_STATUS.MORE_DOCS_NEEDED ||
      !vendor.verificationStatus
    ) {
      vendor.verificationStatus = VENDOR_VERIFICATION_STATUS.APPLICATION_SUBMITTED;
      vendor.correctionRequest = null;
      vendor.rejectionReason = null;
    }
    vendor.onboardingCompletedAt = vendor.onboardingCompletedAt || new Date();

    // Assign a verification admin; a resubmission keeps the one already assigned
    if (vendor.verificationStatus === VENDOR_VERIFICATION_STATUS.APPLICATION_SUBMITTED && !vendor.assignedTo) {
      const { autoAssignRequest } = require('../../services/workloadDistributionService');
      const assignment = await autoAssignRequest({
        department: 'VERIFICATION',
        statusAtAssignment: 'APPLICATION_SUBMITTED',
        notes: 'Auto-assigned on application submission'
      });
      if (assignment.assignedTo) {
        vendor.assignedTo = assignment.assignedTo;
        vendor.assignmentHistory.push(assignment.auditRecord);
      }
    }
    await vendor.save();

    // Ensure at least one Service record exists for booking matching once approved
    if ((!vendor.services || vendor.services.length === 0) && vendor.machineType) {
      try {
        const Service = require('../../models/Service');
        const newService = await Service.create({
          vendor: vendor._id,
          name: 'Groundwater Survey',
          description: 'Expert Groundwater Survey Services using advanced instruments.',
          machineType: vendor.machineType,
          skills: ['Groundwater Survey'],
          price: vendor.servicePrice ? parseFloat(vendor.servicePrice) : 0,
          duration: 60,
          status: 'PENDING',
          images: (vendor.gallery || [])
            .filter((g) => g && g.url && g.publicId)
            .map((g) => ({ url: g.url, publicId: g.publicId })),
          category: 'Groundwater Survey',
          isActive: true
        });
        vendor.services.push(newService._id);
        await vendor.save();
      } catch (svcErr) {
        console.warn('Could not create default Service on submitApplication:', svcErr.message);
      }
    }

    // Notify active Admins about completed vendor submission
    try {
      const Admin = require('../../models/Admin');
      const { sendNotification } = require('../../services/notificationService');
      const admins = await Admin.find({ isActive: true }).select('_id').lean();
      let io = null;
      try {
        io = require('../../sockets').getIO();
      } catch (_) {}

      await Promise.all(
        admins.map((admin) =>
          sendNotification(
            {
              recipient: admin._id,
              recipientModel: 'Admin',
              type: 'NEW_VENDOR_REGISTRATION',
              title: 'New Expert Application Submitted',
              message: `${vendor.name} (${vendor.district || vendor.state || 'India'}) has completed registration and is ready for KYC review.`,
              relatedEntity: { entityType: 'Vendor', entityId: vendor._id },
              actionUrl: `/admin/vendors/${vendor._id}`
            },
            io
          ).catch((e) => console.warn('Admin submit notification error:', e.message))
        )
      );
    } catch (notifErr) {
      console.warn('Admin notification dispatch skipped:', notifErr.message);
    }

    return res.json({
      success: true,
      message: 'Application submitted successfully! Our team will review your profile shortly.',
      data: {
        vendor: vendor.toJSON(),
        profileCompletion
      }
    });
  } catch (error) {
    console.error('Submit vendor application error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to submit application',
      error: error.message
    });
  }
};

module.exports = {
  getProfile,
  updateProfile,
  uploadProfilePicture,
  uploadKycDocument,
  deleteKycDocument,
  uploadGalleryImages,
  deleteGalleryImage,
  getPaymentStatus,
  toggleOnlineStatus,
  submitApplication
};


