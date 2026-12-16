const mongoose = require('mongoose');
const { validationResult } = require('express-validator');
const Booking = require('../../models/Booking');
const Service = require('../../models/Service');
const Vendor = require('../../models/Vendor');
const VendorDocument = require('../../models/VendorDocument');
const Payment = require('../../models/Payment');
const { BOOKING_STATUS, PAYMENT_STATUS, CITY_ZONE_MATCHING_ENABLED } = require('../../utils/constants');
const { isRadiusMatchingEnabled, findVendorsInRange, checkVendorInRange, waitlistFilter } = require('../../services/serviceRadiusService');
const { getRoadDistances } = require('../../services/roadDistanceService');
const { withArrangedExperts, findExpertOffer } = require('../../services/expertOfferService');
const { extractLatLng } = require('../../utils/geoZoneUtils');
const { createOrder } = require('../../services/razorpayService');
const { sendBookingConfirmationEmail, sendBookingStatusUpdateEmail } = require('../../services/emailService');
const { uploadToCloudinary } = require('../../services/cloudinaryService');
const { sendNotification } = require('../../services/notificationService');
const { getIO } = require('../../sockets');
const { calculateDistance, calculateTravelCharges, calculateGST } = require('../../utils/distanceCalculator');
const { getSettings } = require('../../services/settingsService');
const { normalizeAcresGuntas } = require('../../utils/landAreaHelper');

/**
 * Get available vendors for a service
 * Sorted by: Ratings, Experience, Success Ratio, Distance
 */
const getAvailableVendors = async (req, res) => {
  try {
    const { serviceId } = req.params;
    const { lat, lng, zoneId, city, state } = req.query; // User location or detected zoneId

    const Zone = require('../../models/Zone');
    const {
      detectZoneForPoint,
      isVendorInZone,
      formatZoneSummary,
      getZoneEnforcementStatus,
      checkAreaAvailability
    } = require('../../services/zoneService');

    // Find service
    const service = await Service.findById(serviceId).populate('vendor');
    if (!service || service.status !== 'APPROVED' || !service.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Service not found or not available'
      });
    }

    const areaCheck = await checkAreaAvailability({ state, city, lat, lng, customer: true });
    if (areaCheck.blocked) {
      return res.json({
        success: true,
        message: areaCheck.unavailableMessage,
        data: {
          service: {
            id: service._id,
            name: service.name,
            price: service.price
          },
          serviceStatus: 'OUT_OF_SERVICE',
          areaDisabled: true,
          disabledScope: areaCheck.scope,
          unavailableMessage: areaCheck.unavailableMessage,
          zone: null,
          vendors: []
        }
      });
    }

    // Resolve service zone from zoneId or coordinates
    const { getEffectiveActiveZoneById } = require('../../services/zoneService');
    let resolvedZone = null;
    if (zoneId && mongoose.Types.ObjectId.isValid(zoneId)) {
      resolvedZone = await getEffectiveActiveZoneById(zoneId);
    } else if (lat !== undefined && lng !== undefined) {
      const detection = await detectZoneForPoint(lat, lng);
      if (detection.zone) {
        resolvedZone = await Zone.findById(detection.zone._id).lean();
      }
    }

    const enforcement = await getZoneEnforcementStatus();
    if (enforcement.strictZoneEnforcement && enforcement.hasActiveZones && !resolvedZone && (zoneId || (lat !== undefined && lng !== undefined))) {
      return res.json({
        success: true,
        message: 'Location is outside active service zones',
        data: {
          service: {
            id: service._id,
            name: service.name,
            price: service.price
          },
          serviceStatus: 'OUT_OF_SERVICE',
          zone: null,
          vendors: []
        }
      });
    }

    // Find all active and approved vendors offering this service
    let vendors = await Vendor.find({
      isActive: true,
      isApproved: true,
      ...waitlistFilter(),
      verificationStatus: {
        $nin: ['INCOMPLETE', 'APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'VERIFIED_PENDING_AGREEMENT', 'REJECTED']
      },
      services: serviceId
    })
      .populate('zoneId', 'name displayName state district')
      .select('name email phone experience rating serviceRadius address cityId stateId coverAllCityZones coverageStatus zoneId additionalZoneIds workingDays workingHours aboutExpert languages availableServices instruments isApproved verificationStatus expertId isOnline pausedUntil pauseReason lastOnlineAt lastOfflineAt');

    if (resolvedZone) {
      vendors = vendors.filter((v) => isVendorInZone(v, resolvedZone));
    }

    // Radius matching: only experts whose road distance covers the site, nearest first
    let rangeById = null;
    const sitePoint = isRadiusMatchingEnabled() ? extractLatLng({ lat, lng }) : null;
    if (sitePoint) {
      // Plus any expert admin arranged for this customer, even beyond their radius
      const inRange = await withArrangedExperts(req.userId, vendors, sitePoint, await findVendorsInRange(vendors, sitePoint));
      vendors = inRange.map((r) => r.vendor);
      rangeById = new Map(inRange.map((r) => [String(r.vendor._id), r]));
    } else if (isRadiusMatchingEnabled()) {
      // Experts are matched by distance, so without a pin nobody can be booked
      vendors = [];
    }

    // Calculate distance and sort vendors
    const vendorsWithDistance = vendors.map(vendor => {
      let distance = null;
      const range = rangeById?.get(String(vendor._id));
      if (range) {
        distance = range.distanceKm;
      } else if (lat && lng && vendor.address?.coordinates?.lat && vendor.address?.coordinates?.lng) {
        distance = calculateDistance(
          vendor.address.coordinates.lat,
          vendor.address.coordinates.lng,
          parseFloat(lat),
          parseFloat(lng)
        );
      }

      return {
        ...vendor.toObject(),
        distance,
        arrangedByAdmin: !!range?.arrangedByAdmin,
        successRatio: vendor.rating?.successRatio || 0,
        averageRating: vendor.rating?.averageRating || 0
      };
    });

    // Sort by: Rating (desc), Success Ratio (desc), Experience (desc), Distance (asc)
    // (radius results are already nearest first)
    if (!rangeById) vendorsWithDistance.sort((a, b) => {
      if (b.averageRating !== a.averageRating) return b.averageRating - a.averageRating;
      if (b.successRatio !== a.successRatio) return b.successRatio - a.successRatio;
      if (b.experience !== a.experience) return b.experience - a.experience;
      if (a.distance !== null && b.distance !== null) return a.distance - b.distance;
      return 0;
    });

    res.json({
      success: true,
      message: 'Vendors retrieved successfully',
      data: {
        service: {
          id: service._id,
          name: service.name,
          price: service.price
        },
        serviceStatus: resolvedZone ? 'IN_SERVICE' : (enforcement.hasActiveZones ? 'OUT_OF_SERVICE' : 'IN_SERVICE'),
        zone: resolvedZone ? formatZoneSummary(resolvedZone) : null,
        vendors: vendorsWithDistance
      }
    });
  } catch (error) {
    console.error('Get available vendors error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve vendors',
      error: error.message
    });
  }
};

/**
 * Create booking and initiate advance payment
 */
const createBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0]?.msg || 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.userId;
    const {
      serviceId,
      vendorId,
      scheduledDate,
      scheduledTime,
      address,
      notes,
      alternatePhone,
      // Customer Enquiry Form fields
      village,
      mandal,
      district,
      state,
      purpose,
      surveyCategory,
      purposeExtent,
      areaUnit,
      existingBorewell,
      existingBorewellInfo,
      customerNotes,
      customerPhotos,
      supportingDocuments,
      images,
      documents,
      surveyNumber,
      zoneId
    } = req.body;

    // Validate required fields
    if (!serviceId || !vendorId || !scheduledDate || !address) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }

    // Check if new bookings are disabled platform-wide by admin
    const bookingPolicySettings = await getSettings([
      'ALLOW_NEW_BOOKINGS',
      'BOOKING_DISABLED_MESSAGE',
      'BOOKING_REOPEN_DATE',
      'BOOKING_DISABLED_POPUP_TITLE'
    ]);
    const allowNewBookings = bookingPolicySettings.ALLOW_NEW_BOOKINGS !== false && bookingPolicySettings.ALLOW_NEW_BOOKINGS !== 'false';
    if (!allowNewBookings) {
      const disabledMsg = bookingPolicySettings.BOOKING_DISABLED_MESSAGE || 'Bookings will be open from Nov. 1 onwards';
      return res.status(403).json({
        success: false,
        isBookingDisabled: true,
        title: bookingPolicySettings.BOOKING_DISABLED_POPUP_TITLE || 'Survey Bookings Opening Soon',
        message: disabledMsg,
        reopenDate: bookingPolicySettings.BOOKING_REOPEN_DATE || '1st November, 2026'
      });
    }

    // Check if user has an active booking (only one booking at a time)
    // Exclude bookings that are cancelled, completed, rejected, or in final settlement stages
    // An active booking is one that is either paid (advancePaid = true) or already assigned (status != PENDING)
    // Final stages where user can create new booking: ADMIN_APPROVED, FINAL_SETTLEMENT, FINAL_SETTLEMENT_COMPLETE, APPROVED

    // DISABLED: Allowing multiple bookings as per user request
    /*
    const activeBooking = await Booking.findOne({
      user: userId,
      status: {
        $nin: [
          BOOKING_STATUS.COMPLETED,
          BOOKING_STATUS.CANCELLED,
          BOOKING_STATUS.REJECTED,
          BOOKING_STATUS.FAILED,
          BOOKING_STATUS.SUCCESS,
          BOOKING_STATUS.ADMIN_APPROVED,
          BOOKING_STATUS.FINAL_SETTLEMENT,
          BOOKING_STATUS.FINAL_SETTLEMENT_COMPLETE,
          BOOKING_STATUS.APPROVED
        ]
      },
      $or: [
        { 'payment.advancePaid': true }, // Any paid booking is active
        // Removed { status: { $ne: BOOKING_STATUS.PENDING } } to allow multiple pending (unpaid) bookings
      ]
    });

    if (activeBooking) {
      return res.status(400).json({
        success: false,
        message: 'You already have an active booking. Please complete or cancel your current booking before creating a new one.',
        data: {
          activeBookingId: activeBooking._id,
          activeBookingStatus: activeBooking.status
        }
      });
    }
    */

    // Find vendor (support ObjectId or string)
    let vendor = null;
    if (vendorId && mongoose.Types.ObjectId.isValid(vendorId)) {
      vendor = await Vendor.findById(vendorId);
    } else if (vendorId) {
      vendor = await Vendor.findOne({ _id: vendorId });
    }

    if (!vendor) {
      console.warn(`Vendor not found during createBooking: ${vendorId}`);
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    if (vendor.isActive === false) {
      return res.status(404).json({
        success: false,
        message: 'Vendor is currently inactive'
      });
    }

    if (
      !vendor.isApproved ||
      (CITY_ZONE_MATCHING_ENABLED && vendor.coverageStatus === 'WAITLISTED_CITY') ||
      ['INCOMPLETE', 'APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'VERIFIED_PENDING_AGREEMENT', 'REJECTED'].includes(vendor.verificationStatus)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Selected expert is not approved or active for bookings in this area.'
      });
    }

    // Find service with multiple fallback strategies
    let service = null;
    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
      service = await Service.findById(serviceId);
    }

    // If service not found by direct ID, check vendor's populated/referenced services
    if (!service && vendor.services && vendor.services.length > 0) {
      const firstService = vendor.services[0];
      if (mongoose.Types.ObjectId.isValid(firstService)) {
        service = await Service.findById(firstService);
      } else if (firstService && typeof firstService === 'object') {
        service = firstService;
      }
    }

    // If still not found, find any active Service in the database
    if (!service) {
      service = await Service.findOne({ status: 'ACTIVE', isActive: { $ne: false } }) || await Service.findOne();
    }

    // Auto-create standard Service in DB if table is completely empty
    if (!service) {
      service = await Service.create({
        name: 'Groundwater Survey',
        category: 'Groundwater Survey',
        price: 5000,
        status: 'ACTIVE',
        isActive: true
      });
    }

    // Validate vendor working day availability
    if (scheduledDate && vendor.workingDays) {
      let bookingDate;
      if (typeof scheduledDate === 'string' && scheduledDate.includes('-')) {
        const parts = scheduledDate.split('T')[0].split('-');
        if (parts.length === 3) {
          bookingDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        } else {
          bookingDate = new Date(scheduledDate);
        }
      } else {
        bookingDate = new Date(scheduledDate);
      }

      if (!isNaN(bookingDate.getTime())) {
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        if (bookingDate < startOfToday) {
          return res.status(400).json({
            success: false,
            message: 'Scheduled date cannot be in the past. Please select today or a future date.'
          });
        }

        const dayOfWeek = bookingDate.toLocaleDateString('en-US', { weekday: 'long' });
        
        let activeDays = [];
        const rawDays = vendor.workingDays;
        if (Array.isArray(rawDays)) {
          activeDays = rawDays;
        } else if (typeof rawDays === 'string') {
          const trimmed = rawDays.trim().toLowerCase();
          if (trimmed === 'all days' || trimmed === 'everyday' || trimmed === 'all' || trimmed === 'monday - sunday' || trimmed === 'monday to sunday') {
            activeDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
          } else if (trimmed === 'weekdays' || trimmed === 'monday - friday' || trimmed === 'monday to friday') {
            activeDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
          } else if (trimmed === 'weekends' || trimmed === 'weekends only' || trimmed === 'saturday & sunday' || trimmed === 'saturday - sunday') {
            activeDays = ['Saturday', 'Sunday'];
          } else if (trimmed === 'monday - saturday' || trimmed === 'monday to saturday') {
            activeDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
          } else if (rawDays.includes(',')) {
            activeDays = rawDays.split(',').map(d => d.trim());
          }
        }

        if (activeDays.length > 0) {
          const isDayActive = activeDays.some(d => d.toLowerCase() === dayOfWeek.toLowerCase() || d.toLowerCase().startsWith(dayOfWeek.substring(0, 3).toLowerCase()));
          if (!isDayActive) {
            return res.status(400).json({
              success: false,
              message: `Expert is not available on ${dayOfWeek}s. Please select an available working date.`
            });
          }
        }
      }
    }

    // Get settings
    const settings = await getSettings(['TRAVEL_CHARGE_PER_KM', 'BASE_RADIUS_KM', 'GST_PERCENTAGE', 'ADVANCE_PAYMENT_PERCENTAGE', 'REMAINING_PAYMENT_PERCENTAGE', 'TRAVEL_CHARGE_SLABS']);
    const adminTravelChargePerKm = Number(settings.TRAVEL_CHARGE_PER_KM) || 10;
    const adminBaseRadius = Number(settings.BASE_RADIUS_KM) || 30;
    const gstPercentage = Number(settings.GST_PERCENTAGE) || 18;
    const advancePercentage = Number(settings.ADVANCE_PAYMENT_PERCENTAGE) || 40;
    const remainingPercentage = Number(settings.REMAINING_PAYMENT_PERCENTAGE) || 60;

    // Resolve effective base radius & travel rate (vendor custom settings take priority, admin acts as platform default)
    let baseRadius = adminBaseRadius;
    if (CITY_ZONE_MATCHING_ENABLED && vendor.serviceRadius) {
      const parsedRadius = parseInt(vendor.serviceRadius, 10);
      if (!isNaN(parsedRadius) && parsedRadius > 0) {
        baseRadius = parsedRadius;
      }
    }

    // Standard platform travel charge set by Admin under Settings > Pricing
    const travelChargePerKm = adminTravelChargePerKm;

    // Get vendor location (handles both object and GeoJSON array)
    let vendorLat = vendor.address?.coordinates?.lat;
    let vendorLng = vendor.address?.coordinates?.lng;
    if (vendorLat === undefined && Array.isArray(vendor.address?.coordinates?.coordinates)) {
      vendorLng = vendor.address.coordinates.coordinates[0];
      vendorLat = vendor.address.coordinates.coordinates[1];
    }

    // Get user booking location from address
    let userLat = address.coordinates?.lat;
    let userLng = address.coordinates?.lng;
    if (userLat === undefined && Array.isArray(address.coordinates?.coordinates)) {
      userLng = address.coordinates.coordinates[0];
      userLat = address.coordinates.coordinates[1];
    }

    // Calculate distance and slab-based travel charges
    let distance = null;
    let travelCharges = 0;
    let travelSlab = null;

    const parsedUserLat = parseFloat(userLat);
    const parsedUserLng = parseFloat(userLng);

    // Zone serviceability & operational eligibility validation
    const Zone = require('../../models/Zone');
    const {
      detectZoneForPoint,
      isPointInZone,
      isVendorInZone,
      getZoneEnforcementStatus,
      getEffectiveActiveZoneById,
      checkAreaAvailability
    } = require('../../services/zoneService');

    // Explicit State/City disabled block (applies in both Strict and Open modes)
    const bookingAreaCheck = await checkAreaAvailability({
      state: address?.state || req.body?.state || '',
      city: address?.city || address?.district || req.body?.city || '',
      lat: !isNaN(parsedUserLat) ? parsedUserLat : null,
      lng: !isNaN(parsedUserLng) ? parsedUserLng : null,
      customer: true
    });
    if (bookingAreaCheck.blocked) {
      return res.status(400).json({
        success: false,
        serviceStatus: 'OUT_OF_SERVICE',
        areaDisabled: true,
        disabledScope: bookingAreaCheck.scope,
        message: bookingAreaCheck.unavailableMessage
      });
    }

    const zoneEnforcement = await getZoneEnforcementStatus();
    let bookingZone = null;

    if (CITY_ZONE_MATCHING_ENABLED && zoneId && mongoose.Types.ObjectId.isValid(zoneId)) {
      bookingZone = await getEffectiveActiveZoneById(zoneId);
      if (!bookingZone) {
        return res.status(400).json({
          success: false,
          message: 'Selected service zone is unavailable or inactive'
        });
      }
      if (!isNaN(parsedUserLat) && !isNaN(parsedUserLng)) {
        const pointCheck = await isPointInZone(parsedUserLat, parsedUserLng, bookingZone);
        if (!pointCheck.inside && zoneEnforcement.strictZoneEnforcement) {
          return res.status(400).json({
            success: false,
            message: `Survey site coordinates fall outside the "${bookingZone.displayName || bookingZone.name}" service zone`
          });
        }
      }
    } else if (!isNaN(parsedUserLat) && !isNaN(parsedUserLng) && zoneEnforcement.hasActiveZones) {
      const detection = await detectZoneForPoint(parsedUserLat, parsedUserLng);
      if (detection.zone) {
        bookingZone = await Zone.findById(detection.zone._id).lean();
      }
    }

    if (zoneEnforcement.strictZoneEnforcement && zoneEnforcement.hasActiveZones) {
      if (!bookingZone) {
        return res.status(400).json({
          success: false,
          serviceStatus: 'OUT_OF_SERVICE',
          message: 'Your survey location is currently outside our active service zones (OUT_OF_SERVICE).'
        });
      }
      if (!isVendorInZone(vendor, bookingZone)) {
        return res.status(400).json({
          success: false,
          message: `Selected expert does not operate in the "${bookingZone.displayName || bookingZone.name}" service zone.`
        });
      }
    }

    let distanceSource = null;
    if (isRadiusMatchingEnabled()) {
      const range = await checkVendorInRange(vendor, { lat: parsedUserLat, lng: parsedUserLng });
      const arranged = !range.inRange && typeof range.distanceKm === 'number' &&
        await findExpertOffer(req.userId, vendor._id, { lat: parsedUserLat, lng: parsedUserLng });
      if (!range.inRange && !arranged) {
        return res.status(400).json({
          success: false,
          serviceStatus: 'OUT_OF_SERVICE',
          message: range.message
        });
      }
      distance = range.distanceKm;
      distanceSource = range.distanceSource;
    } else if (vendorLat != null && vendorLng != null && !isNaN(parsedUserLat) && !isNaN(parsedUserLng)) {
      distance = calculateDistance(Number(vendorLat), Number(vendorLng), parsedUserLat, parsedUserLng);
      distanceSource = 'ESTIMATE';
    }

    if (typeof distance === 'number' && !isNaN(distance)) {
      const { getTravelSlab } = require('../../utils/distanceCalculator');
      const slabInfo = getTravelSlab(distance, settings.TRAVEL_CHARGE_SLABS);
      travelCharges = slabInfo.charge;
      travelSlab = slabInfo.slab;
    }

    // Calculate amounts according to standard formula:
    // 1. Base Service Fee - Dynamic based on vendor's set servicePrice, or service price, or default
    // 2. GST (18% on Base Service Fee)
    // 3. Subtotal = Base Service Fee + GST
    // 4. Travel Charges
    // 5. Total Amount = Subtotal + Travel Charges
    const baseServiceFee = (typeof vendor.servicePrice === 'number' && vendor.servicePrice > 0)
      ? vendor.servicePrice
      : (service && typeof service.price === 'number' && service.price > 0 ? service.price : 3500);
    const gst = parseFloat(calculateGST(baseServiceFee, gstPercentage).toFixed(2));
    const subtotal = parseFloat((baseServiceFee + gst).toFixed(2));
    const travelChargesRounded = parseFloat(travelCharges.toFixed(2));
    const totalAmount = parseFloat((subtotal + travelChargesRounded).toFixed(2));

    // Calculate advance and remaining from configurable percentages
    const advanceAmount = parseFloat((totalAmount * (advancePercentage / 100)).toFixed(2));
    const remainingAmount = parseFloat((totalAmount - advanceAmount).toFixed(2));

    // Create Razorpay order for advance payment
    let razorpayOrder;
    try {
      razorpayOrder = await createOrder(advanceAmount, 'INR', {
        receipt: `advance_${Date.now()}`,
        notes: {
          bookingType: 'ADVANCE',
          serviceId: serviceId.toString(),
          vendorId: vendorId.toString()
        }
      });

      // Validate order creation
      if (!razorpayOrder || !razorpayOrder.orderId) {
        throw new Error('Failed to create Razorpay order');
      }
    } catch (razorpayError) {
      console.error('Razorpay order creation error:', razorpayError);
      return res.status(500).json({
        success: false,
        message: 'Payment service unavailable. Please try again later or contact support.',
        error: razorpayError.message
      });
    }

    // Auto-assign to available Operations Admin using Least-Active-Load engine
    const { autoAssignRequest } = require('../../services/workloadDistributionService');
    const opsAssignment = await autoAssignRequest({
      department: 'OPERATIONS',
      statusAtAssignment: BOOKING_STATUS.AWAITING_ADVANCE,
      notes: 'Auto-assigned booking operations lifecycle'
    });

    // Calculate vendor payment breakdown using dynamic Admin Platform Fee %
    const { getSetting } = require('../../services/settingsService');
    const { calculateVendorPayment } = require('../../services/walletService');
    const platformFeePercentage = await getSetting('PLATFORM_FEE_PERCENTAGE', 15);
    const vendorPayment = calculateVendorPayment(baseServiceFee, travelCharges, platformFeePercentage);

    // Create booking in PENDING status - will be set to ASSIGNED only after payment verification
    const booking = await Booking.create({
      user: userId,
      vendor: vendor._id,
      service: service._id,
      assignedTo: opsAssignment.assignedTo || null,
      assignmentHistory: opsAssignment.auditRecord ? [opsAssignment.auditRecord] : [],
      status: BOOKING_STATUS.AWAITING_ADVANCE,
      vendorStatus: BOOKING_STATUS.AWAITING_ADVANCE,
      userStatus: BOOKING_STATUS.AWAITING_ADVANCE,
      scheduledDate: new Date(scheduledDate),
      scheduledTime: scheduledTime || 'TBD', // Expert sets the actual time upon acceptance
      address: {
        street: address.street,
        city: address.city,
        state: address.state,
        pincode: address.pincode,
        coordinates: address.coordinates || {},
        landmark: address.landmark,
        village: village || address.village,
        mandal: mandal || address.mandal,
        district: district || address.district
      },
      zoneId: bookingZone?._id || null,
      zoneName: bookingZone ? (bookingZone.displayName || bookingZone.name) : null,
      notes,
      alternatePhone: alternatePhone || undefined,
      // Customer Enquiry Form fields
      village: village || undefined,
      mandal: mandal || undefined,
      district: district || undefined,
      state: state || undefined,
      purpose: purpose || undefined,
      surveyCategory: surveyCategory || purpose || undefined,
      purposeExtent: purposeExtent
        ? ((!areaUnit || String(areaUnit).toLowerCase() === 'acres')
            ? normalizeAcresGuntas(purposeExtent).decimalValue
            : (parseFloat(purposeExtent) || undefined))
        : undefined,
      areaUnit: areaUnit || 'Acres',
      existingBorewellInfo: existingBorewellInfo || (existingBorewell?.hasExisting ? `Yes (${[existingBorewell.depthInFeet ? `${existingBorewell.depthInFeet}ft` : null, existingBorewell.yearOfDrilling ? `Year: ${existingBorewell.yearOfDrilling}` : null, existingBorewell.gapsAndDepths ? `Gaps: ${existingBorewell.gapsAndDepths}` : null].filter(Boolean).join(', ')})` : 'None'),
      customerNotes: customerNotes || notes || undefined,
      customerPhotos: Array.isArray(customerPhotos) && customerPhotos.length > 0 ? customerPhotos : (Array.isArray(images) && images.length > 0 ? images.map(img => typeof img === 'string' ? { url: img } : img) : []),
      supportingDocuments: Array.isArray(supportingDocuments) && supportingDocuments.length > 0 ? supportingDocuments : (Array.isArray(documents) && documents.length > 0 ? documents.map(doc => typeof doc === 'string' ? { url: doc, name: 'Attachment' } : doc) : []),
      surveyNumber: surveyNumber || undefined,
      payment: {
        baseServiceFee: parseFloat(baseServiceFee.toFixed(2)),
        distance: (distance !== null && !isNaN(distance)) ? parseFloat(distance.toFixed(2)) : null,
        travelCharges: travelChargesRounded,
        travelSlab,
        distanceSource,
        subtotal,
        gst,
        totalAmount,
        advanceAmount,
        remainingAmount,
        advancePaid: false,
        remainingPaid: false,
        status: PAYMENT_STATUS.PENDING,
        advanceRazorpayOrderId: razorpayOrder.orderId,
        // Calculate vendor payment breakdown
        vendorWalletPayments: {
          base: vendorPayment.base,
          gst: vendorPayment.customerGST,
          gross: vendorPayment.gross,
          commissionRate: vendorPayment.commissionRate,
          platformCommission: vendorPayment.platformCommission,
          gstOnCommission: vendorPayment.gstOnCommission,
          tds: vendorPayment.tds,
          platformFee: vendorPayment.platformFee,
          netServiceFee: vendorPayment.netServiceFee,
          travelCharges: vendorPayment.travelCharges,
          totalVendorPayment: vendorPayment.totalVendorPayment,
          siteVisitPayment: {
            amount: vendorPayment.siteVisitAmount,
            credited: false
          },
          reportUploadPayment: {
            amount: vendorPayment.reportUploadAmount,
            credited: false
          },
          totalCredited: 0
        }
      },
      assignedAt: new Date()
    });

    // Create payment record
    await Payment.create({
      booking: booking._id,
      user: userId,
      vendor: vendorId,
      paymentType: 'ADVANCE',
      amount: advanceAmount,
      status: PAYMENT_STATUS.PENDING,
      razorpayOrderId: razorpayOrder.orderId,
      description: `Advance payment for ${service.name}`
    });

    // Populate booking for response
    await booking.populate('user', 'name email phone alternatePhone');
    await booking.populate('vendor', 'name email phone designation workingDays workingHours');
    await booking.populate('service', 'name price');

    // Send notifications (asynchronously)
    Promise.all([
      sendBookingConfirmationEmail({
        email: booking.user.email,
        name: booking.user.name,
        bookingId: booking._id.toString(),
        displayBookingId: booking.bookingId || `JLD-${booking._id.toString().slice(-5).toUpperCase()}`,
        serviceName: service.name,
        surveyCategory: booking.surveyCategory || service.name || 'Agriculture Survey',
        surveyDate: booking.scheduledDate,
        location: booking.address ? `${booking.address.city || booking.village || ''}, ${booking.address.state || booking.state || ''}`.trim().replace(/^,\s*/, '') : (booking.district ? `${booking.district}, ${booking.state}` : 'Nizamabad, Telangana'),
        propertyType: booking.propertyType || 'Residential',
        vendorName: vendor.name,
        vendorDesignation: vendor.designation || 'Geophysicist',
        surveyPurpose: booking.purpose || 'Borewell',
        area: booking.purposeExtent ? `${booking.purposeExtent} ${booking.areaUnit || 'Acres'}` : '3.50 Acres',
        totalAmount: booking.payment?.totalAmount || 15000,
        advancePaidPercentage: '40%',
        paymentStatus: 'Advance Paid'
      }).catch(err => console.error('Email notification error:', err)),

      (async () => {
        try {
          let io = null;
    try {
      io = getIO();
    } catch {
      io = null;
    }
          await sendNotification({
            recipient: vendorId,
            recipientModel: 'Vendor',
            type: 'BOOKING_CREATED',
            title: 'New Booking Request',
            message: `New booking request from ${booking.user.name} for ${service.name}`,
            relatedEntity: {
              entityType: 'Booking',
              entityId: booking._id
            },
            metadata: {
              serviceName: service.name,
              userName: booking.user.name,
              scheduledDate: booking.scheduledDate
            }
          }, io);
        } catch (err) {
          console.error('Socket notification error:', err);
        }
      })()
    ]);

    res.status(201).json({
      success: true,
      message: 'Booking created successfully. Please complete advance payment.',
      data: {
        booking: {
          id: booking._id,
          status: booking.status,
          scheduledDate: booking.scheduledDate,
          scheduledTime: booking.scheduledTime,
          service: booking.service,
          vendor: booking.vendor
        },
        payment: {
          advanceAmount,
          remainingAmount,
          totalAmount,
          razorpayOrderId: razorpayOrder.orderId,
          keyId: process.env.RAZORPAY_KEY_ID
        },
        razorpayOrder: {
          id: razorpayOrder.orderId,
          amount: razorpayOrder.amount,
          currency: razorpayOrder.currency
        }
      }
    });
  } catch (error) {
    console.error('Create booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create booking',
      error: error.message
    });
  }
};

/**
 * Get user bookings
 */
const getUserBookings = async (req, res) => {
  try {
    const userId = req.userId;
    const { status, page = 1, limit = 10 } = req.query;

    const query = { user: userId };
    if (status) {
      // Use userStatus for user queries
      query.userStatus = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .populate('vendor', 'name email phone rating designation workingDays workingHours')
        .populate('service', 'name price machineType')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      Booking.countDocuments(query)
    ]);

    // Fetch profile pictures for all vendors in the list
    const vendorIds = [...new Set(bookings.map(b => b.vendor?._id).filter(id => id))];
    if (vendorIds.length > 0) {
      const VendorDocument = require('../../models/VendorDocument');
      const profilePics = await VendorDocument.find({
        vendor: { $in: vendorIds },
        documentType: 'PROFILE_PICTURE',
        isActive: true
      }).select('vendor url');

      const profilePicMap = {};
      profilePics.forEach(pic => {
        profilePicMap[pic.vendor.toString()] = pic.url;
      });

      // Update bookings with profile pictures
      bookings.forEach(booking => {
        if (booking.vendor && profilePicMap[booking.vendor._id.toString()]) {
          const vendorObj = booking.vendor.toObject ? booking.vendor.toObject() : booking.vendor;
          const url = profilePicMap[booking.vendor._id.toString()];
          vendorObj.profilePicture = url;
          vendorObj.documents = { profilePicture: { url } };
          booking.vendor = vendorObj;
        }
      });
    }

    // Fetch dynamic reschedule policy settings
    const reschedulePolicySettings = await getSettings([
      'ALLOW_CUSTOMER_RESCHEDULE',
      'MAX_FREE_RESCHEDULES',
      'RESCHEDULE_NOTICE_HOURS',
      'RESCHEDULE_WINDOW_DAYS'
    ]);
    const allowReschedule = reschedulePolicySettings.ALLOW_CUSTOMER_RESCHEDULE !== false && reschedulePolicySettings.ALLOW_CUSTOMER_RESCHEDULE !== 'false';
    const maxReschedules = typeof reschedulePolicySettings.MAX_FREE_RESCHEDULES === 'number'
      ? reschedulePolicySettings.MAX_FREE_RESCHEDULES
      : (parseInt(reschedulePolicySettings.MAX_FREE_RESCHEDULES, 10) >= 0 ? parseInt(reschedulePolicySettings.MAX_FREE_RESCHEDULES, 10) : 1);
    const minNoticeHours = typeof reschedulePolicySettings.RESCHEDULE_NOTICE_HOURS === 'number'
      ? reschedulePolicySettings.RESCHEDULE_NOTICE_HOURS
      : (parseInt(reschedulePolicySettings.RESCHEDULE_NOTICE_HOURS, 10) || 24);
    const windowDays = typeof reschedulePolicySettings.RESCHEDULE_WINDOW_DAYS === 'number'
      ? reschedulePolicySettings.RESCHEDULE_WINDOW_DAYS
      : (parseInt(reschedulePolicySettings.RESCHEDULE_WINDOW_DAYS, 10) || 30);

    const nowTime = Date.now();
    const formattedBookings = bookings.map(b => {
      const bObj = b.toObject ? b.toObject() : { ...b };
      let hoursUntilSurvey = null;
      let isNoticeExpired = false;
      if (b.scheduledDate) {
        try {
          const dateStr = b.scheduledDate instanceof Date ? b.scheduledDate.toISOString().split('T')[0] : String(b.scheduledDate).split('T')[0];
          let timeStr = '09:00:00';
          if (b.scheduledTime) {
            const match = String(b.scheduledTime).match(/(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?/);
            if (match) {
              let h = parseInt(match[1], 10);
              const m = match[2];
              const ampm = match[3]?.toUpperCase();
              if (ampm === 'PM' && h < 12) h += 12;
              if (ampm === 'AM' && h === 12) h = 0;
              timeStr = `${String(h).padStart(2, '0')}:${m}:00`;
            }
          }
          const surveyDateTime = new Date(`${dateStr}T${timeStr}`);
          if (!isNaN(surveyDateTime.getTime())) {
            hoursUntilSurvey = Math.max(0, Math.round(((surveyDateTime.getTime() - nowTime) / (1000 * 60 * 60)) * 10) / 10);
            isNoticeExpired = hoursUntilSurvey < minNoticeHours;
          }
        } catch (e) {}
      }

      bObj.allowReschedule = allowReschedule;
      bObj.maxReschedules = maxReschedules;
      bObj.rescheduleNoticeHours = minNoticeHours;
      bObj.rescheduleWindowDays = windowDays;
      bObj.reschedulesRemaining = Math.max(0, maxReschedules - (b.rescheduleCount || 0));
      bObj.hoursUntilSurvey = hoursUntilSurvey;
      bObj.isRescheduleNoticeExpired = isNoticeExpired;
      return bObj;
    });

    res.json({
      success: true,
      message: 'Bookings retrieved successfully',
      data: {
        bookings: formattedBookings,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(total / parseInt(limit)),
          totalBookings: total
        },
        reschedulePolicy: {
          allowReschedule,
          maxReschedules,
          rescheduleNoticeHours: minNoticeHours,
          rescheduleWindowDays: windowDays
        }
      }
    });
  } catch (error) {
    console.error('Get user bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve bookings',
      error: error.message
    });
  }
};

/**
 * Get booking details
 */
const getBookingDetails = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    })
      .populate('user', 'name email phone alternatePhone')
      .populate('vendor', 'name email phone rating address designation workingDays workingHours')
      .populate('service', 'name price machineType description');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Fetch vendor's profile picture from VendorDocument collection
    if (booking.vendor) {
      const VendorDocument = require('../../models/VendorDocument');
      const profilePic = await VendorDocument.findOne({
        vendor: booking.vendor._id,
        documentType: 'PROFILE_PICTURE',
        isActive: true
      }).select('url');

      if (profilePic) {
        // Convert to plain object if it's a Mongoose document
        const vendorObj = booking.vendor.toObject ? booking.vendor.toObject() : booking.vendor;
        vendorObj.profilePicture = profilePic.url;

        // Also provide standard documents object for compatibility
        vendorObj.documents = {
          profilePicture: {
            url: profilePic.url
          }
        };

        booking.vendor = vendorObj;
      }
    }

    // Get payment config if payment is pending
    let paymentConfig = null;
    if (booking.status === BOOKING_STATUS.PENDING || booking.status === BOOKING_STATUS.AWAITING_PAYMENT || booking.status === BOOKING_STATUS.AWAITING_ADVANCE) {
      const Payment = require('../../models/Payment');
      const { PAYMENT_STATUS } = require('../../utils/constants');

      const payment = await Payment.findOne({
        booking: bookingId,
        paymentType: 'ADVANCE',
        status: PAYMENT_STATUS.PENDING
      });

      if (payment) {
        paymentConfig = {
          razorpayOrderId: payment.razorpayOrderId,
          keyId: process.env.RAZORPAY_KEY_ID,
          amount: payment.amount,
          currency: 'INR'
        };
      } else if (booking.payment?.advanceRazorpayOrderId && !booking.payment?.advancePaid) {
        // Fallback: use booking's own payment data if Payment record not found
        paymentConfig = {
          razorpayOrderId: booking.payment.advanceRazorpayOrderId,
          keyId: process.env.RAZORPAY_KEY_ID,
          amount: booking.payment.advanceAmount,
          currency: 'INR'
        };
      }
    }

    // Fetch dynamic reschedule policy settings
    const reschedulePolicySettings = await getSettings([
      'ALLOW_CUSTOMER_RESCHEDULE',
      'MAX_FREE_RESCHEDULES',
      'RESCHEDULE_NOTICE_HOURS',
      'RESCHEDULE_WINDOW_DAYS'
    ]);
    const allowReschedule = reschedulePolicySettings.ALLOW_CUSTOMER_RESCHEDULE !== false && reschedulePolicySettings.ALLOW_CUSTOMER_RESCHEDULE !== 'false';
    const maxReschedules = typeof reschedulePolicySettings.MAX_FREE_RESCHEDULES === 'number'
      ? reschedulePolicySettings.MAX_FREE_RESCHEDULES
      : (parseInt(reschedulePolicySettings.MAX_FREE_RESCHEDULES, 10) >= 0 ? parseInt(reschedulePolicySettings.MAX_FREE_RESCHEDULES, 10) : 1);
    const minNoticeHours = typeof reschedulePolicySettings.RESCHEDULE_NOTICE_HOURS === 'number'
      ? reschedulePolicySettings.RESCHEDULE_NOTICE_HOURS
      : (parseInt(reschedulePolicySettings.RESCHEDULE_NOTICE_HOURS, 10) || 24);
    const windowDays = typeof reschedulePolicySettings.RESCHEDULE_WINDOW_DAYS === 'number'
      ? reschedulePolicySettings.RESCHEDULE_WINDOW_DAYS
      : (parseInt(reschedulePolicySettings.RESCHEDULE_WINDOW_DAYS, 10) || 30);

    let hoursUntilSurvey = null;
    let isNoticeExpired = false;
    if (booking.scheduledDate) {
      try {
        const dateStr = booking.scheduledDate instanceof Date ? booking.scheduledDate.toISOString().split('T')[0] : String(booking.scheduledDate).split('T')[0];
        let timeStr = '09:00:00';
        if (booking.scheduledTime) {
          const match = String(booking.scheduledTime).match(/(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?/);
          if (match) {
            let h = parseInt(match[1], 10);
            const m = match[2];
            const ampm = match[3]?.toUpperCase();
            if (ampm === 'PM' && h < 12) h += 12;
            if (ampm === 'AM' && h === 12) h = 0;
            timeStr = `${String(h).padStart(2, '0')}:${m}:00`;
          }
        }
        const surveyDateTime = new Date(`${dateStr}T${timeStr}`);
        if (!isNaN(surveyDateTime.getTime())) {
          hoursUntilSurvey = Math.max(0, Math.round(((surveyDateTime.getTime() - Date.now()) / (1000 * 60 * 60)) * 10) / 10);
          isNoticeExpired = hoursUntilSurvey < minNoticeHours;
        }
      } catch (e) {}
    }

    const bookingObj = booking.toObject ? booking.toObject() : { ...booking };
    bookingObj.allowReschedule = allowReschedule;
    bookingObj.maxReschedules = maxReschedules;
    bookingObj.rescheduleNoticeHours = minNoticeHours;
    bookingObj.rescheduleWindowDays = windowDays;
    bookingObj.reschedulesRemaining = Math.max(0, maxReschedules - (booking.rescheduleCount || 0));
    bookingObj.hoursUntilSurvey = hoursUntilSurvey;
    bookingObj.isRescheduleNoticeExpired = isNoticeExpired;

    res.json({
      success: true,
      message: 'Booking details retrieved successfully',
      data: {
        booking: bookingObj,
        paymentConfig,
        reschedulePolicy: {
          allowReschedule,
          maxReschedules,
          rescheduleNoticeHours: minNoticeHours,
          rescheduleWindowDays: windowDays,
          reschedulesRemaining: bookingObj.reschedulesRemaining,
          hoursUntilSurvey,
          isRescheduleNoticeExpired: isNoticeExpired
        }
      }
    });
  } catch (error) {
    console.error('Get booking details error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve booking details',
      error: error.message
    });
  }
};

/**
 * Initiate remaining payment (60%)
 */
const initiateRemainingPayment = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId,
      userStatus: BOOKING_STATUS.AWAITING_PAYMENT
    }).populate('service', 'name price');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or payment not required'
      });
    }

    if (booking.payment.remainingPaid) {
      return res.status(400).json({
        success: false,
        message: 'Remaining payment already completed'
      });
    }

    // Create Razorpay order for remaining payment
    const razorpayOrder = await createOrder(booking.payment.remainingAmount, 'INR', {
      receipt: `remaining_${Date.now()}`,
      notes: {
        bookingType: 'REMAINING',
        bookingId: bookingId.toString()
      }
    });

    // Update booking with remaining payment order ID
    booking.payment.remainingRazorpayOrderId = razorpayOrder.orderId;
    await booking.save();

    // Create payment record
    await Payment.create({
      booking: booking._id,
      user: userId,
      vendor: booking.vendor,
      paymentType: 'REMAINING',
      amount: booking.payment.remainingAmount,
      status: PAYMENT_STATUS.PENDING,
      razorpayOrderId: razorpayOrder.orderId,
      description: `Remaining payment for ${booking.service.name}`
    });

    res.json({
      success: true,
      message: 'Payment order created successfully',
      data: {
        bookingId: booking._id,
        amount: booking.payment.remainingAmount,
        razorpayOrderId: razorpayOrder.orderId,
        keyId: process.env.RAZORPAY_KEY_ID
      }
    });
  } catch (error) {
    console.error('Initiate remaining payment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to initiate payment',
      error: error.message
    });
  }
};

/**
 * Upload borewell result (success/failure)
 */
const uploadBorewellResult = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;
    const { status } = req.body; // status: 'SUCCESS' or 'FAILED'

    if (!['SUCCESS', 'FAILED'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status. Must be SUCCESS or FAILED'
      });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId,
      userStatus: BOOKING_STATUS.PAYMENT_SUCCESS
    }).populate('vendor', 'name email designation');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or not eligible for result upload'
      });
    }

    // Handle file uploads (images)
    const borewellImages = [];
    if (req.files && req.files.images && req.files.images.length > 0) {
      for (const file of req.files.images) {
        const result = await uploadToCloudinary(file.buffer, 'borewell-results/images');
        borewellImages.push({
          url: result.secure_url,
          publicId: result.public_id,
          uploadedAt: new Date()
        });
      }
    }

    // Auto-assign to available Quality Control Admin using Least-Active-Load engine
    const { autoAssignRequest } = require('../../services/workloadDistributionService');
    const assignment = await autoAssignRequest({
      department: 'QUALITY_CONTROL',
      statusAtAssignment: 'PENDING',
      notes: `Auto-assigned borewell ${status} result verification`
    });

    // Update borewell result
    booking.borewellResult = {
      status,
      images: borewellImages,
      uploadedAt: new Date(),
      uploadedBy: userId,
      assignedTo: assignment.assignedTo || null,
      assignmentHistory: assignment.auditRecord ? [assignment.auditRecord] : []
    };

    // When user uploads borewell result:
    // - Both user and vendor status: BOREWELL_UPLOADED
    // - Main status: BOREWELL_UPLOADED (will be changed to SUCCESS/FAILED after admin approval)
    booking.status = BOOKING_STATUS.BOREWELL_UPLOADED;
    booking.userStatus = BOOKING_STATUS.BOREWELL_UPLOADED;
    booking.vendorStatus = BOOKING_STATUS.BOREWELL_UPLOADED;
    await booking.save();

    // Send notifications
    try {
      let io = null;
    try {
      io = getIO();
    } catch {
      io = null;
    }
      const { sendNotification } = require('../../services/notificationService');

      // Notify vendor - borewell result uploaded by user
      await sendNotification({
        recipient: booking.vendor._id || booking.vendor,
        recipientModel: 'Vendor',
        type: 'BOREWELL_UPLOADED',
        title: 'Borewell Result Uploaded by User',
        message: `User has uploaded borewell result for booking #${booking._id.toString().slice(-6)} - Status: ${status}. Awaiting admin approval.`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        },
        metadata: {
          bookingId: booking._id.toString(),
          status: status,
          userId: userId.toString()
        }
      }, io);

      // Notify admin
      const Admin = require('../../models/Admin');
      const admins = await Admin.find({ isActive: true });

      for (const admin of admins) {
        await sendNotification({
          recipient: admin._id,
          recipientModel: 'Admin',
          type: 'BOREWELL_UPLOADED',
          title: 'Borewell Result Uploaded',
          message: `Borewell result uploaded for booking #${booking._id.toString().slice(-6)} - Status: ${status}`,
          relatedEntity: {
            entityType: 'Booking',
            entityId: booking._id
          },
          metadata: {
            bookingId: booking._id.toString(),
            status: status,
            userId: userId.toString()
          }
        }, io);
      }
    } catch (notifError) {
      console.error('Notification error:', notifError);
    }

    res.json({
      success: true,
      message: 'Borewell result uploaded successfully. Awaiting admin approval.',
      data: {
        booking: {
          id: booking._id,
          status: booking.status,
          borewellResult: booking.borewellResult
        }
      }
    });
  } catch (error) {
    console.error('Upload borewell result error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to upload borewell result',
      error: error.message
    });
  }
};

/**
 * Download invoice
 */
const downloadInvoice = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId,
      status: {
        $in: [
          BOOKING_STATUS.PAYMENT_SUCCESS,
          BOOKING_STATUS.BOREWELL_UPLOADED,
          BOOKING_STATUS.ADMIN_APPROVED,
          BOOKING_STATUS.FINAL_SETTLEMENT,
          BOOKING_STATUS.COMPLETED,
          BOOKING_STATUS.SUCCESS,
          BOOKING_STATUS.FAILED
        ]
      }
    })
      .populate('user', 'name email phone alternatePhone address')
      .populate('vendor', 'name email phone designation')
      .populate('service', 'name price machineType');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or invoice not available'
      });
    }

    if (!booking.invoice?.invoiceUrl) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not generated yet'
      });
    }

    res.json({
      success: true,
      message: 'Invoice retrieved successfully',
      data: {
        invoiceUrl: booking.invoice.invoiceUrl,
        invoiceNumber: booking.invoice.invoiceNumber
      }
    });
  } catch (error) {
    console.error('Download invoice error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve invoice',
      error: error.message
    });
  }
};

/**
 * Get all available services (for users to browse)
 */
const getAllServices = async (req, res) => {
  try {
    const { category, zoneId, lat, lng, page = 1, limit = 20 } = req.query;

    let activeZoneId = (CITY_ZONE_MATCHING_ENABLED && zoneId && mongoose.Types.ObjectId.isValid(zoneId)) ? zoneId : null;
    if (!activeZoneId && lat !== undefined && lng !== undefined) {
      const { detectZoneForPoint } = require('../../services/zoneService');
      const detection = await detectZoneForPoint(lat, lng);
      if (detection.zone) {
        activeZoneId = detection.zone._id;
      }
    }

    // Show zone-specific + global (zoneId: null/missing) services when zone context is present
    const query = {
      isActive: true
    };

    if (category) {
      query.category = category;
    }

    if (activeZoneId) {
      query.$or = [
        { zoneId: null },
        { zoneId: { $exists: false } },
        { zoneId: activeZoneId }
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [services, total] = await Promise.all([
      Service.find(query)
        .populate('vendor', 'name rating designation zoneId')
        .select('name description price duration machineType category images vendor zoneId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      Service.countDocuments(query)
    ]);

    // Get unique categories (zone-specific + global active services)
    const categories = await Service.distinct('category', query);

    res.json({
      success: true,
      message: 'Services retrieved successfully',
      data: {
        services,
        categories: categories.filter(c => c),
        activeZoneId,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(total / parseInt(limit)),
          totalServices: total
        }
      }
    });
  } catch (error) {
    console.error('Get all services error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve services',
      error: error.message
    });
  }
};

/**
 * Get nearby vendors with their services (for user dashboard and listings)
 */
const getNearbyVendors = async (req, res) => {
  try {
    const { lat, lng, zoneId, city, state, limit = 10, minPrice, maxPrice, minRating, minExperience, serviceType } = req.query;

    const Zone = require('../../models/Zone');
    const {
      detectZoneForPoint,
      isVendorInZone,
      buildVendorZoneFilter,
      formatZoneSummary,
      getZoneEnforcementStatus,
      getEffectiveActiveZoneById,
      checkAreaAvailability
    } = require('../../services/zoneService');

    const areaCheck = await checkAreaAvailability({ state, city, lat, lng, customer: true });
    if (areaCheck.blocked) {
      return res.json({
        success: true,
        message: areaCheck.unavailableMessage,
        data: {
          serviceStatus: 'OUT_OF_SERVICE',
          areaDisabled: true,
          disabledScope: areaCheck.scope,
          unavailableMessage: areaCheck.unavailableMessage,
          zone: null,
          vendors: []
        }
      });
    }

    const enforcement = await getZoneEnforcementStatus();
    let resolvedZone = null;
    let serviceStatus = 'IN_SERVICE';

    if (CITY_ZONE_MATCHING_ENABLED && zoneId && mongoose.Types.ObjectId.isValid(zoneId)) {
      resolvedZone = await getEffectiveActiveZoneById(zoneId);
      if (!resolvedZone) {
        serviceStatus = 'OUT_OF_SERVICE';
      }
    } else if (lat !== undefined && lng !== undefined && lat !== '' && lng !== '') {
      const detection = await detectZoneForPoint(lat, lng);
      if (detection.zone) {
        resolvedZone = await Zone.findById(detection.zone._id).lean();
        serviceStatus = 'IN_SERVICE';
      } else if (enforcement.hasActiveZones) {
        serviceStatus = 'OUT_OF_SERVICE';
      }
    }

    if (serviceStatus === 'OUT_OF_SERVICE' && enforcement.strictZoneEnforcement && enforcement.hasActiveZones) {
      return res.json({
        success: true,
        message: 'Selected location is outside active service zones',
        data: {
          serviceStatus: 'OUT_OF_SERVICE',
          zone: null,
          vendors: []
        }
      });
    }

    const query = {
      isActive: true,
      isApproved: true,
      ...waitlistFilter(),
      verificationStatus: {
        $nin: ['INCOMPLETE', 'APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'VERIFIED_PENDING_AGREEMENT', 'REJECTED']
      }
    };

    if (resolvedZone) {
      Object.assign(query, buildVendorZoneFilter(resolvedZone));
    }

    // First, get candidate vendors with services populated
    let vendors = await Vendor.find(query)
      .select('name email phone experience experienceDetails designation education institution graduationYear specialization surveysCompleted rating bookingStats serviceAreas designation address location services servicePrice serviceCharges machineType workingDays workingHours aboutExpert languages availableServices instruments district state serviceRadius willingToTravel modeOfTravel travelChargesPerKm multipleStates cityId stateId coverAllCityZones coverageStatus zoneId additionalZoneIds isApproved verificationStatus expertId isOnline pausedUntil pauseReason lastOnlineAt lastOfflineAt')
      .populate('zoneId', 'name displayName state district')
      .populate({
        path: 'services',
        select: 'name category price description images status isActive machineType zoneId'
      })
      .lean();

    if (resolvedZone) {
      vendors = vendors.filter((v) => isVendorInZone(v, resolvedZone));
    }

    // Radius matching: only experts whose road distance covers the user, nearest first
    let rangeById = null;
    const sitePoint = isRadiusMatchingEnabled() ? extractLatLng({ lat, lng }) : null;
    if (sitePoint) {
      // Plus any expert admin arranged for this customer, even beyond their radius
      const inRange = await withArrangedExperts(req.userId, vendors, sitePoint, await findVendorsInRange(vendors, sitePoint));
      vendors = inRange.map((r) => r.vendor);
      rangeById = new Map(inRange.map((r) => [String(r.vendor._id), r]));
    } else if (isRadiusMatchingEnabled()) {
      // Experts are matched by distance, so without a pin nobody can be booked
      vendors = [];
    }

    if (vendors.length === 0) {
      return res.json({
        success: true,
        message: 'No vendors found',
        data: {
          serviceStatus,
          zone: resolvedZone ? formatZoneSummary(resolvedZone) : null,
          vendors: []
        }
      });
    }

    // Ensure vendors array has sanitized services
    let vendorsWithServices = vendors.map(v => {
      const allServices = v.services ? v.services.filter(s => s !== null && s !== undefined) : [];
      v.services = allServices;
      return v;
    });

    // Fetch profile pictures for all vendors at once
    const vendorIds = vendorsWithServices.map(v => v._id);
    const profilePics = await VendorDocument.find({
      vendor: { $in: vendorIds },
      documentType: 'PROFILE_PICTURE',
      isActive: true
    }).select('vendor url').lean();

    // Create a map for quick lookup
    const profilePicMap = profilePics.reduce((acc, pic) => {
      acc[pic.vendor.toString()] = pic.url;
      return acc;
    }, {});

    // Calculate distance and format vendors
    const formattedVendors = vendorsWithServices.map(vendor => {
      let distance = null;
      // Use address.coordinates for distance calculation
      const vendorLat = vendor.address?.coordinates?.lat;
      const vendorLng = vendor.address?.coordinates?.lng;

      if (lat && lng && vendorLat !== null && vendorLat !== undefined && vendorLng !== null && vendorLng !== undefined) {
        // Haversine formula for accurate distance
        const R = 6371; // Earth's radius in km
        const dLat = (parseFloat(vendorLat) - parseFloat(lat)) * Math.PI / 180;
        const dLon = (parseFloat(vendorLng) - parseFloat(lng)) * Math.PI / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(parseFloat(lat) * Math.PI / 180) * Math.cos(parseFloat(vendorLat) * Math.PI / 180) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        distance = R * c;
      }
      const range = rangeById?.get(String(vendor._id));
      if (range) distance = range.distanceKm;

      // Get primary service category
      const primaryService = vendor.services && vendor.services.length > 0
        ? vendor.services[0]
        : null;

      // Get vendor's dynamic servicePrice (or minimum price from services)
      const prices = (vendor.services || []).map(s => s.price).filter(p => p > 0);
      const minPrice = (typeof vendor.servicePrice === 'number' && vendor.servicePrice > 0)
        ? vendor.servicePrice
        : (prices.length > 0 ? Math.min(...prices) : 3500);

      const serviceCategory = primaryService?.category || vendor.designation || 'Groundwater Survey';

      // Enhanced Expert Profile Stats calculation
      const successfulSurveys = vendor.rating?.successCount ?? vendor.bookingStats?.success ?? (typeof vendor.surveysCompleted === 'number' ? vendor.surveysCompleted : 0);
      const failedSurveys = vendor.rating?.failureCount ?? vendor.bookingStats?.failed ?? 0;
      const totalSurveys = successfulSurveys + failedSurveys;
      const successRate = vendor.rating?.successRatio ?? (totalSurveys > 0 ? Math.round((successfulSurveys / totalSurveys) * 100) : (successfulSurveys > 0 ? 100 : 0));

      const serviceAreas = (Array.isArray(vendor.serviceAreas) && vendor.serviceAreas.length > 0)
        ? vendor.serviceAreas
        : ([vendor.address?.city, vendor.address?.state].filter(Boolean).length > 0
          ? [vendor.address.city, vendor.address.state].filter(Boolean)
          : ['Local Region']);

      return {
        ...vendor, // Already a plain object due to lean()
        expertId: vendor.expertId || `EXP-${vendor._id.toString().slice(-6).toUpperCase()}`,
        distance,
        arrangedByAdmin: !!range?.arrangedByAdmin,
        profilePicture: profilePicMap[vendor._id.toString()] || null,
        experience: vendor.experience || 0,
        experienceDetails: vendor.experienceDetails || null,
        designation: vendor.designation || null,
        machineType: vendor.machineType || primaryService?.machineType || null,
        surveysCompleted: vendor.surveysCompleted || successfulSurveys,
        averageRating: vendor.rating?.averageRating || 0,
        totalRatings: vendor.rating?.totalRatings || 0,
        successfulSurveys,
        failedSurveys,
        successRate,
        serviceAreas,
        category: serviceCategory,
        servicePrice: vendor.servicePrice || minPrice,
        serviceCharges: vendor.serviceCharges,
        minPrice,
        serviceTags: (vendor.services && vendor.services.length > 0)
          ? vendor.services.map(s => s.category || s.name).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3)
          : [serviceCategory],
        allServices: (vendor.services && vendor.services.length > 0) ? vendor.services.map(s => ({
          id: s._id,
          name: s.name,
          category: s.category,
          price: (typeof vendor.servicePrice === 'number' && vendor.servicePrice > 0) ? vendor.servicePrice : (s.price || minPrice),
          description: s.description,
          images: s.images,
          machineType: s.machineType || vendor.machineType || null
        })) : [{
          id: vendor._id,
          name: `${serviceCategory} Service`,
          category: serviceCategory,
          price: minPrice,
          description: 'Geoscientific groundwater survey & borewell point detection service.',
          images: [],
          machineType: vendor.machineType || null
        }]
      };
    });

    // Apply filters
    let filteredVendors = formattedVendors;

    // Filter by price range
    if (minPrice) {
      filteredVendors = filteredVendors.filter(v => v.minPrice >= parseFloat(minPrice));
    }
    if (maxPrice) {
      filteredVendors = filteredVendors.filter(v => v.minPrice <= parseFloat(maxPrice));
    }

    // Filter by rating
    if (minRating) {
      filteredVendors = filteredVendors.filter(v => v.averageRating >= parseFloat(minRating));
    }

    // Filter by experience
    if (minExperience) {
      filteredVendors = filteredVendors.filter(v => (v.experience || 0) >= parseFloat(minExperience));
    }

    // Filter by service type/category
    if (serviceType) {
      filteredVendors = filteredVendors.filter(v => {
        const type = serviceType.toLowerCase();

        // Check service tags
        const hasTag = v.serviceTags.some(tag => tag && tag.toLowerCase().includes(type));

        // Check primary category
        const hasCategory = v.category && v.category.toLowerCase().includes(type);

        // Check actual service names - more robust
        const hasServiceName = v.allServices.some(s => s.name.toLowerCase().includes(type) || (s.category && s.category.toLowerCase().includes(type)));

        return hasTag || hasCategory || hasServiceName;
      });
    }

    // Note: We show all vendors, but only calculate distance for those with coordinates
    // Vendors without coordinates will be shown but without distance badge
    // IMPORTANT: We show vendors WITH distance even if outside radius, so users can see all vendors with their distances

    // Sort by distance (if available), then by rating
    filteredVendors.sort((a, b) => {
      // Experts admin arranged for this customer stay first, so the limit never drops them
      if (!!a.arrangedByAdmin !== !!b.arrangedByAdmin) return a.arrangedByAdmin ? -1 : 1;
      if (a.distance !== null && b.distance !== null) {
        return a.distance - b.distance;
      }
      if (a.distance !== null) return -1;
      if (b.distance !== null) return 1;
      return (b.averageRating || 0) - (a.averageRating || 0);
    });

    const parsedLimit = parseInt(limit);
    const limitedVendors = !isNaN(parsedLimit) && parsedLimit > 0
      ? filteredVendors.slice(0, parsedLimit)
      : filteredVendors;

    res.json({
      success: true,
      message: 'Nearby vendors retrieved successfully',
      data: {
        serviceStatus,
        zone: resolvedZone ? formatZoneSummary(resolvedZone) : null,
        vendors: limitedVendors
      }
    });
  } catch (error) {
    console.error('Get nearby vendors error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve nearby vendors',
      error: error.message
    });
  }
};

const getVendorProfile = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { lat, lng } = req.query; // User location for distance calculation


    if (!vendorId) {
      return res.status(400).json({
        success: false,
        message: 'Vendor ID is required'
      });
    }

    const vendor = await Vendor.findById(vendorId)
      .select('name email phone experience experienceDetails designation education institution graduationYear specialization surveysCompleted machineType rating bookingStats serviceAreas address location services servicePrice serviceCharges isActive isApproved gender educationalQualifications workingDays workingHours aboutExpert languages availableServices instruments district state serviceRadius willingToTravel modeOfTravel travelChargesPerKm multipleStates panNo isGstRegistered gstNumber isOnline pausedUntil pauseReason lastOnlineAt lastOfflineAt')
      .populate({
        path: 'services',
        select: 'name category price description images status isActive machineType'
      })
      .lean();

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    if (!vendor.isActive || !vendor.isApproved) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not available'
      });
    }

    // specific documents fetch (Profile Picture and Certificates)
    const documents = await VendorDocument.find({
      vendor: vendorId,
      documentType: { $in: ['CERTIFICATE', 'PG_CERTIFICATE', 'TRAINING_CERTIFICATE', 'PROFILE_PICTURE'] },
      isActive: true
    }).select('documentType url name certificateName');

    const profilePicDoc = documents.find(doc => doc.documentType === 'PROFILE_PICTURE');
    const degreeCertificates = documents.filter(doc => ['CERTIFICATE', 'PG_CERTIFICATE'].includes(doc.documentType));
    const trainingCertificates = documents.filter(doc => doc.documentType === 'TRAINING_CERTIFICATE');

    // Calculate distance if user location provided
    let distance = null;
    const profileSite = isRadiusMatchingEnabled() ? extractLatLng({ lat, lng }) : null;
    const expertPoint = extractLatLng(vendor.address?.coordinates);
    if (profileSite && expertPoint) {
      [{ km: distance }] = await getRoadDistances([expertPoint], profileSite);
    } else if (lat && lng && vendor.address?.coordinates?.lat && vendor.address?.coordinates?.lng) {
      const R = 6371; // Earth's radius in km
      const dLat = (vendor.address.coordinates.lat - parseFloat(lat)) * Math.PI / 180;
      const dLon = (vendor.address.coordinates.lng - parseFloat(lng)) * Math.PI / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(parseFloat(lat) * Math.PI / 180) * Math.cos(vendor.address.coordinates.lat * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      distance = R * c;
    }

    // Enhanced Expert Profile Stats calculation
    const successfulSurveys = vendor.rating?.successCount ?? vendor.bookingStats?.success ?? (typeof vendor.surveysCompleted === 'number' ? vendor.surveysCompleted : 0);
    const failedSurveys = vendor.rating?.failureCount ?? vendor.bookingStats?.failed ?? 0;
    const totalSurveys = successfulSurveys + failedSurveys;
    const successRate = vendor.rating?.successRatio ?? (totalSurveys > 0 ? Math.round((successfulSurveys / totalSurveys) * 100) : (successfulSurveys > 0 ? 100 : 0));

    const serviceAreas = (Array.isArray(vendor.serviceAreas) && vendor.serviceAreas.length > 0)
      ? vendor.serviceAreas
      : ([vendor.address?.city, vendor.address?.state].filter(Boolean).length > 0
        ? [vendor.address.city, vendor.address.state].filter(Boolean)
        : ['Local Region']);

    const expertPrice = (typeof vendor.servicePrice === 'number' && vendor.servicePrice > 0)
      ? vendor.servicePrice
      : (vendor.services?.[0]?.price || 3500);

    const qualifications = (Array.isArray(vendor.educationalQualifications) && vendor.educationalQualifications.length > 0)
      ? vendor.educationalQualifications
      : (vendor.education ? [{
          degree: vendor.education,
          institution: vendor.institution || 'Verified on File',
          year: vendor.graduationYear || '',
          specialization: vendor.specialization || ''
        }] : []);

    // Format vendor data
    const formattedVendor = {
      ...vendor,
      expertId: vendor.expertId || `EXP-${vendor._id.toString().slice(-6).toUpperCase()}`,
      distance,
      profilePicture: profilePicDoc ? profilePicDoc.url : null,
      education: qualifications, // Map for frontend compatibility
      educationalQualifications: qualifications,
      degree: vendor.education || qualifications[0]?.degree || null,
      experience: vendor.experience || 0,
      experienceDetails: vendor.experienceDetails || null,
      machineType: vendor.machineType || vendor.services?.[0]?.machineType || null,
      surveysCompleted: vendor.surveysCompleted || successfulSurveys,
      servicePrice: expertPrice,
      serviceCharges: vendor.serviceCharges,
      averageRating: vendor.rating?.averageRating || 0,
      totalRatings: vendor.rating?.totalRatings || 0,
      successCount: successfulSurveys,
      failureCount: failedSurveys,
      successfulSurveys,
      failedSurveys,
      successRatio: successRate,
      successRate,
      serviceAreas,
      degreeCertificates,
      trainingCertificates,
      services: (vendor.services && vendor.services.length > 0)
        ? vendor.services.filter(s => s !== null && s !== undefined).map(s => ({
            id: s._id,
            name: s.name,
            category: s.category,
            price: (typeof vendor.servicePrice === 'number' && vendor.servicePrice > 0) ? vendor.servicePrice : (s.price || 3500),
            description: s.description,
            images: s.images,
            status: s.status,
            isActive: s.isActive,
            machineType: s.machineType || vendor.machineType || null
          }))
        : [{
            id: vendor._id,
            name: `${vendor.designation || 'Groundwater Survey'} Service`,
            category: vendor.designation || 'Groundwater Survey',
            price: expertPrice,
            description: 'Geoscientific groundwater survey & borewell point detection service.',
            images: [],
            status: 'ACTIVE',
            isActive: true,
            machineType: vendor.machineType || null
          }]
    };

    res.json({
      success: true,
      message: 'Vendor profile retrieved successfully',
      data: {
        vendor: formattedVendor
      }
    });
  } catch (error) {
    console.error('Get vendor profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve vendor profile',
      error: error.message
    });
  }
};

/**
 * Get user dashboard statistics
 */
const getDashboardStats = async (req, res) => {
  try {
    const userId = req.userId;

    // Get booking counts by status
    const bookingStats = await Booking.aggregate([
      { $match: { user: userId } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    // Get total bookings
    const totalBookings = await Booking.countDocuments({ user: userId });

    // Get recent bookings (last 5)
    let recentBookings = await Booking.find({ user: userId })
      .populate('vendor', 'name rating designation')
      .populate('service', 'name price')
      .sort({ createdAt: -1 })
      .limit(5)
      .select('status scheduledDate scheduledTime service vendor createdAt payment report')
      .lean();

    // Fetch profile pictures for vendors in recent bookings
    const vendorIds = [...new Set(recentBookings.filter(b => b.vendor).map(b => b.vendor._id.toString()))];
    if (vendorIds.length > 0) {
      const profilePics = await VendorDocument.find({
        vendor: { $in: vendorIds },
        documentType: 'PROFILE_PICTURE',
        isActive: true
      }).select('vendor url').lean();

      const profilePicMap = profilePics.reduce((acc, pic) => {
        acc[pic.vendor.toString()] = pic.url;
        return acc;
      }, {});

      recentBookings = recentBookings.map(booking => {
        if (booking.vendor) {
          booking.vendor.profilePicture = profilePicMap[booking.vendor._id.toString()] || null;
        }
        return booking;
      });
    }

    // Format stats
    const stats = {
      total: totalBookings,
      pending: 0,
      accepted: 0,
      completed: 0,
      cancelled: 0
    };

    bookingStats.forEach(stat => {
      if (stat._id === 'PENDING' || stat._id === 'ASSIGNED' || stat._id === 'AWAITING_ADVANCE') {
        stats.pending += stat.count;
      } else if (stat._id === 'ACCEPTED' || stat._id === 'VISITED' || stat._id === 'REPORT_UPLOADED' || stat._id === 'AWAITING_PAYMENT') {
        stats.accepted += stat.count;
      } else if (stat._id === 'COMPLETED') {
        stats.completed += stat.count;
      } else if (stat._id === 'CANCELLED' || stat._id === 'REJECTED') {
        stats.cancelled += stat.count;
      }
    });

    res.json({
      success: true,
      message: 'Dashboard stats retrieved successfully',
      data: {
        stats,
        recentBookings
      }
    });
  } catch (error) {
    console.error('Get dashboard stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve dashboard stats',
      error: error.message
    });
  }
};

/**
 * Cancel a booking
 */
const cancelBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;
    const { cancellationReason } = req.body;

    // Find booking
    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    }).populate('vendor', 'name email designation');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if booking can be cancelled
    const cancellableStatuses = [
      BOOKING_STATUS.AWAITING_ADVANCE,
      BOOKING_STATUS.PENDING,
      BOOKING_STATUS.ASSIGNED,
      BOOKING_STATUS.ACCEPTED
    ];

    if (!cancellableStatuses.includes(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `Booking cannot be cancelled. Current status: ${booking.status}`
      });
    }

    // Update booking status
    booking.status = BOOKING_STATUS.CANCELLED;
    booking.vendorStatus = BOOKING_STATUS.CANCELLED;
    booking.userStatus = BOOKING_STATUS.CANCELLED;
    booking.cancelledAt = new Date();
    booking.cancellationReason = cancellationReason || 'Cancelled by user';
    await booking.save();

    // Check if advance payment was made and credit refund to user wallet
    try {
      const Payment = require('../../models/Payment');
      const { creditToUserWallet } = require('../../services/userWalletService');
      
      const isAdvancePaidOnBooking = booking.payment?.advancePaid && (booking.payment?.advanceAmount > 0);
      const completedAdvancePayment = await Payment.findOne({
        booking: booking._id,
        paymentType: 'ADVANCE',
        status: { $in: [PAYMENT_STATUS.SUCCESS, 'SUCCESS', 'COMPLETED'] }
      });

      const refundAmount = isAdvancePaidOnBooking 
        ? booking.payment.advanceAmount 
        : (completedAdvancePayment ? completedAdvancePayment.amount : 0);

      if (refundAmount > 0) {
        await creditToUserWallet(
          userId,
          refundAmount,
          booking._id,
          `Refund for cancelled booking #${booking._id.toString().slice(-6).toUpperCase()}`
        );

        await Payment.create({
          booking: booking._id,
          user: userId,
          vendor: booking.vendor?._id || booking.vendor,
          paymentType: 'REFUND',
          amount: refundAmount,
          status: PAYMENT_STATUS.SUCCESS,
          paidAt: new Date(),
          refundedAt: new Date(),
          description: `Refund credited to user wallet for cancelled booking #${booking._id.toString().slice(-6).toUpperCase()}`
        });
      }
    } catch (refundErr) {
      console.error('Error auto-refunding to user wallet on cancelBooking:', refundErr);
    }

    // Claw back travel allowance from vendor wallet if it was credited upon acceptance
    try {
      if (booking.vendor) {
        const { reverseTravelAllowance } = require('../../services/walletService');
        await reverseTravelAllowance(
          booking.vendor._id || booking.vendor,
          booking._id,
          `Travel allowance reversed due to user cancellation of booking #${booking._id.toString().slice(-6).toUpperCase()}`
        );
      }
    } catch (clawbackErr) {
      console.error('[cancelBooking] Error clawing back vendor travel allowance:', clawbackErr);
    }

    // Send notification email to vendor
    try {
      await sendBookingStatusUpdateEmail({
        email: booking.vendor.email,
        name: booking.vendor.name,
        bookingId: booking._id.toString(),
        status: 'CANCELLED',
        message: 'User has cancelled the booking'
      });

      // Send real-time notification
      let io = null;
    try {
      io = getIO();
    } catch {
      io = null;
    }
      await sendNotification({
        recipient: booking.vendor._id,
        recipientModel: 'Vendor',
        type: 'BOOKING_CANCELLED',
        title: 'Booking Cancelled',
        message: `Booking #${booking._id.toString().slice(-6)} has been cancelled by user`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        },
        metadata: {
          bookingId: booking._id.toString(),
          cancellationReason: cancellationReason || 'Cancelled by user'
        }
      }, io);

      // Dispatch WhatsApp cancellation notification to user
      const User = require('../../models/User');
      const currentUser = await User.findById(userId);
      if (currentUser) {
        const { dispatchBookingCancelled } = require('../../services/multiChannelNotificationService');
        dispatchBookingCancelled({
          user: currentUser,
          booking,
          reason: cancellationReason || 'Cancelled by user',
          io
        }).catch(err => console.error('Error dispatching WhatsApp cancellation:', err));
      }
    } catch (emailError) {
      console.error('Cancellation notification error:', emailError);
    }

    res.json({
      success: true,
      message: 'Booking cancelled successfully',
      data: {
        booking: {
          id: booking._id,
          status: booking.status
        }
      }
    });
  } catch (error) {
    console.error('Cancel booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel booking',
      error: error.message
    });
  }
};

/**
 * Calculate booking charges (for preview before booking)
 */
const calculateBookingCharges = async (req, res) => {
  try {
    const { serviceId, vendorId, userLat, userLng, address, zoneId } = req.body;

    if (!vendorId) {
      return res.status(400).json({
        success: false,
        message: 'vendorId is required'
      });
    }

    // Find vendor (support ObjectId or string)
    let vendor = null;
    if (mongoose.Types.ObjectId.isValid(vendorId)) {
      vendor = await Vendor.findById(vendorId);
    } else {
      vendor = await Vendor.findOne({ _id: vendorId });
    }

    if (!vendor) {
      console.warn(`Vendor not found for calculation: ${vendorId}`);
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Find service with multiple fallback strategies
    let service = null;
    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
      service = await Service.findById(serviceId);
    }

    // If service not found by direct ID, check vendor's populated/referenced services
    if (!service && vendor.services && vendor.services.length > 0) {
      const firstService = vendor.services[0];
      if (mongoose.Types.ObjectId.isValid(firstService)) {
        service = await Service.findById(firstService);
      } else if (firstService && typeof firstService === 'object') {
        service = firstService;
      }
    }

    // If still not found, find any active Service in the database
    if (!service) {
      service = await Service.findOne({ status: 'ACTIVE', isActive: { $ne: false } }) || await Service.findOne();
    }

    // Dynamic base price: prioritize vendor's configured servicePrice
    const baseServiceFee = (typeof vendor.servicePrice === 'number' && vendor.servicePrice > 0)
      ? vendor.servicePrice
      : (service && typeof service.price === 'number' && service.price > 0 ? service.price : 3500);

    // Get settings with bulletproof defaults
    let settings = {};
    try {
      settings = await getSettings([
        'TRAVEL_CHARGE_PER_KM',
        'BASE_RADIUS_KM',
        'GST_PERCENTAGE',
        'ADVANCE_PAYMENT_PERCENTAGE',
        'REMAINING_PAYMENT_PERCENTAGE',
        'TRAVEL_CHARGE_SLABS',
        'TRAVEL_CHARGE_DEFINITION',
        'OVERNIGHT_ACCOMMODATION_POLICY'
      ]) || {};
    } catch (sErr) {
      console.warn('Could not fetch settings for booking calculation, using safe defaults', sErr);
    }

    const adminTravelChargePerKm = Number(settings.TRAVEL_CHARGE_PER_KM) || 10;
    const adminBaseRadius = Number(settings.BASE_RADIUS_KM) || 30;
    const gstPercentage = Number(settings.GST_PERCENTAGE) || 18;
    const advancePercentage = Number(settings.ADVANCE_PAYMENT_PERCENTAGE) || 40;
    const remainingPercentage = Number(settings.REMAINING_PAYMENT_PERCENTAGE) || 60;

    // Resolve effective base radius & travel rate (vendor custom settings take priority, admin acts as platform default)
    let baseRadius = adminBaseRadius;
    if (CITY_ZONE_MATCHING_ENABLED && vendor.serviceRadius) {
      const parsedRadius = parseInt(vendor.serviceRadius, 10);
      if (!isNaN(parsedRadius) && parsedRadius > 0) {
        baseRadius = parsedRadius;
      }
    }

    // Standard platform travel charge set by Admin under Settings > Pricing
    const travelChargePerKm = adminTravelChargePerKm;

    // Extract vendor coordinates safely (handles both object and GeoJSON array)
    let vendorLat = vendor.address?.coordinates?.lat;
    let vendorLng = vendor.address?.coordinates?.lng;
    if (vendorLat === undefined && Array.isArray(vendor.address?.coordinates?.coordinates)) {
      vendorLng = vendor.address.coordinates.coordinates[0];
      vendorLat = vendor.address.coordinates.coordinates[1];
    }

    let distance = null;
    let travelCharges = 0;
    let travelSlab = null;

    const parsedUserLat = parseFloat(userLat);
    const parsedUserLng = parseFloat(userLng);

    // Zone serviceability & operational eligibility validation
    const Zone = require('../../models/Zone');
    const {
      detectZoneForPoint,
      isPointInZone,
      isVendorInZone,
      getZoneEnforcementStatus,
      getEffectiveActiveZoneById,
      checkAreaAvailability
    } = require('../../services/zoneService');

    // Explicit State/City disabled block (applies in both Strict and Open modes)
    const bookingAreaCheck = await checkAreaAvailability({
      state: address?.state || req.body?.state || '',
      city: address?.city || address?.district || req.body?.city || '',
      lat: !isNaN(parsedUserLat) ? parsedUserLat : null,
      lng: !isNaN(parsedUserLng) ? parsedUserLng : null,
      customer: true
    });
    if (bookingAreaCheck.blocked) {
      return res.status(400).json({
        success: false,
        serviceStatus: 'OUT_OF_SERVICE',
        areaDisabled: true,
        disabledScope: bookingAreaCheck.scope,
        message: bookingAreaCheck.unavailableMessage
      });
    }

    const zoneEnforcement = await getZoneEnforcementStatus();
    let bookingZone = null;

    if (CITY_ZONE_MATCHING_ENABLED && zoneId && mongoose.Types.ObjectId.isValid(zoneId)) {
      bookingZone = await getEffectiveActiveZoneById(zoneId);
      if (!bookingZone) {
        return res.status(400).json({
          success: false,
          message: 'Selected service zone is unavailable or inactive'
        });
      }
      if (!isNaN(parsedUserLat) && !isNaN(parsedUserLng)) {
        const pointCheck = await isPointInZone(parsedUserLat, parsedUserLng, bookingZone);
        if (!pointCheck.inside && zoneEnforcement.strictZoneEnforcement) {
          return res.status(400).json({
            success: false,
            message: `Survey site coordinates fall outside the "${bookingZone.displayName || bookingZone.name}" service zone`
          });
        }
      }
    } else if (!isNaN(parsedUserLat) && !isNaN(parsedUserLng) && zoneEnforcement.hasActiveZones) {
      const detection = await detectZoneForPoint(parsedUserLat, parsedUserLng);
      if (detection.zone) {
        bookingZone = await Zone.findById(detection.zone._id).lean();
      }
    }

    if (zoneEnforcement.strictZoneEnforcement && zoneEnforcement.hasActiveZones) {
      if (!bookingZone) {
        return res.status(400).json({
          success: false,
          serviceStatus: 'OUT_OF_SERVICE',
          message: 'Your survey location is currently outside our active service zones (OUT_OF_SERVICE).'
        });
      }
      if (!isVendorInZone(vendor, bookingZone)) {
        return res.status(400).json({
          success: false,
          message: `Selected expert does not operate in the "${bookingZone.displayName || bookingZone.name}" service zone.`
        });
      }
    }

    let distanceSource = null;
    if (isRadiusMatchingEnabled()) {
      const range = await checkVendorInRange(vendor, { lat: parsedUserLat, lng: parsedUserLng });
      const arranged = !range.inRange && typeof range.distanceKm === 'number' &&
        await findExpertOffer(req.userId, vendor._id, { lat: parsedUserLat, lng: parsedUserLng });
      if (!range.inRange && !arranged) {
        return res.status(400).json({
          success: false,
          serviceStatus: 'OUT_OF_SERVICE',
          message: range.message
        });
      }
      distance = range.distanceKm;
      distanceSource = range.distanceSource;
    } else if (vendorLat != null && vendorLng != null && !isNaN(parsedUserLat) && !isNaN(parsedUserLng)) {
      distance = calculateDistance(Number(vendorLat), Number(vendorLng), parsedUserLat, parsedUserLng);
      distanceSource = 'ESTIMATE';
    }

    if (typeof distance === 'number' && !isNaN(distance)) {
      const { getTravelSlab } = require('../../utils/distanceCalculator');
      const slabInfo = getTravelSlab(distance, settings.TRAVEL_CHARGE_SLABS);
      travelCharges = slabInfo.charge;
      travelSlab = slabInfo.slab;
    }

    const gst = calculateGST(baseServiceFee, gstPercentage);
    const subtotal = baseServiceFee + gst;
    const totalAmount = subtotal + travelCharges;
    const advanceAmount = totalAmount * (advancePercentage / 100);
    const remainingAmount = totalAmount - advanceAmount;

    let detectedZoneInfo = null;
    let serviceStatus = 'IN_SERVICE';
    if (userLat !== undefined && userLng !== undefined && userLat !== null && userLng !== null) {
      const { detectZoneForPoint, getZoneEnforcementStatus } = require('../../services/zoneService');
      const [detection, enforcement] = await Promise.all([
        detectZoneForPoint(userLat, userLng),
        getZoneEnforcementStatus()
      ]);
      detectedZoneInfo = detection.zone;
      if (!detectedZoneInfo && enforcement.hasActiveZones) {
        serviceStatus = 'OUT_OF_SERVICE';
      }
    }

    return res.json({
      success: true,
      message: 'Charges calculated successfully',
      data: {
        zone: detectedZoneInfo,
        serviceStatus,
        baseServiceFee: parseFloat(baseServiceFee.toFixed(2)),
        distance: (distance !== null && !isNaN(distance)) ? parseFloat(distance.toFixed(2)) : null,
        travelCharges: parseFloat(travelCharges.toFixed(2)),
        travelSlab,
        distanceSource,
        travelChargeDefinition: settings.TRAVEL_CHARGE_DEFINITION || "The applicable slab is determined by the one-way road distance between the expert's starting location and the survey site. The corresponding Travel Charge covers two-way travel and applicable toll charges.",
        overnightAccommodationPolicy: settings.OVERNIGHT_ACCOMMODATION_POLICY || "Overnight accommodation is not included in the Travel Charge and will not be provided by Jaladhaara.",
        subtotal: parseFloat(subtotal.toFixed(2)),
        gst: parseFloat(gst.toFixed(2)),
        totalAmount: parseFloat(totalAmount.toFixed(2)),
        advanceAmount: parseFloat(advanceAmount.toFixed(2)),
        remainingAmount: parseFloat(remainingAmount.toFixed(2)),
        baseRadius,
        travelChargePerKm,
        gstPercentage,
        advancePercentage,
        remainingPercentage
      }
    });
  } catch (error) {
    console.error('Calculate booking charges error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to calculate charges'
    });
  }
};

/**
 * Submit feedback for the survey report
 */
const submitReportFeedback = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { isUseful } = req.body;
    const userId = req.userId;

    const booking = await Booking.findOne({ _id: bookingId, user: userId });
    
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or unauthorized'
      });
    }

    if (!booking.report) {
      return res.status(400).json({
        success: false,
        message: 'Report has not been uploaded yet'
      });
    }

    booking.report.feedback = {
      isUseful,
      submittedAt: new Date()
    };
    
    booking.markModified('report');
    await booking.save();

    res.json({
      success: true,
      message: 'Feedback submitted successfully',
      data: {
        feedback: booking.report.feedback
      }
    });
  } catch (error) {
    console.error('Submit report feedback error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to submit feedback',
      error: error.message
    });
  }
};

/**
 * Get available replacement experts for an expert-cancelled booking
 */
const getAvailableReplacementVendors = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    }).populate('service');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.status !== BOOKING_STATUS.EXPERT_CANCELLED && booking.cancellationDetails?.cancelledBy !== 'VENDOR') {
      return res.status(400).json({
        success: false,
        message: 'This booking is not pending replacement reassignment.'
      });
    }

    // Exclude previously assigned / rejected vendors
    const excludedVendors = [...(booking.rejectedVendors || [])];
    const hasVendorId = (list, target) => {
      if (!target) return false;
      const t = (target._id || target).toString();
      return list.some((id) => id && (id._id || id).toString() === t);
    };
    if (booking.vendor && !hasVendorId(excludedVendors, booking.vendor)) {
      excludedVendors.push(booking.vendor);
    }
    if (booking.cancellationDetails?.cancellingVendor && !hasVendorId(excludedVendors, booking.cancellationDetails.cancellingVendor)) {
      excludedVendors.push(booking.cancellationDetails.cancellingVendor);
    }

    // Query active and approved vendors (excluding test accounts)
    const Vendor = require('../../models/Vendor');
    const Zone = require('../../models/Zone');
    const { buildVendorZoneFilter, isVendorInZone, getEffectiveActiveZoneById } = require('../../services/zoneService');

    const baseFilter = {
      _id: { $nin: excludedVendors },
      isApproved: true,
      isActive: true,
      ...waitlistFilter(),
      name: { $not: /^test\b/i },
      email: { $not: /@example\.com$/i }
    };

    let vendorsList = [];
    const sitePoint = isRadiusMatchingEnabled() ? extractLatLng(booking.address?.coordinates) : null;
    if (sitePoint) {
      const candidates = await Vendor.find(baseFilter)
        .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert isOnline pausedUntil pauseReason serviceRadius');
      vendorsList = (await findVendorsInRange(candidates, sitePoint))
        .slice(0, 10)
        .map((r) => ({ ...r.vendor.toObject(), distance: r.distanceKm }));
    }

    if (!sitePoint && booking.zoneId) {
      const bookingZone = await getEffectiveActiveZoneById(booking.zoneId);
      if (bookingZone) {
        const zoneCandidates = await Vendor.find({
          ...baseFilter,
          ...buildVendorZoneFilter(bookingZone)
        })
          .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert isOnline pausedUntil pauseReason cityId coverAllCityZones coverageStatus zoneId additionalZoneIds')
          .sort({ 'rating.averageRating': -1, surveysCompleted: -1 })
          .limit(20);
        vendorsList = zoneCandidates.filter((v) => isVendorInZone(v, bookingZone)).slice(0, 10);
      }
    }

    // Legacy district fallback if booking has no zoneId (or strict mode disabled)
    if (!sitePoint && vendorsList.length === 0) {
      const { getZoneEnforcementStatus } = require('../../services/zoneService');
      const enforcement = await getZoneEnforcementStatus();
      const allowDistrictFallback = !booking.zoneId || !enforcement.strictZoneEnforcement;

      if (allowDistrictFallback) {
        const query = { ...baseFilter };
        if (booking.district || booking.address?.district) {
          const targetDistrict = booking.district || booking.address?.district;
          query.$or = [
            { district: new RegExp(`^${targetDistrict}$`, 'i') },
            { serviceDistricts: new RegExp(`^${targetDistrict}$`, 'i') },
            { 'address.district': new RegExp(`^${targetDistrict}$`, 'i') }
          ];
        }

        vendorsList = await Vendor.find(query)
          .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert isOnline pausedUntil pauseReason zoneId')
          .sort({ 'rating.averageRating': -1, surveysCompleted: -1 })
          .limit(10);

        if (vendorsList.length === 0 && !booking.zoneId) {
          vendorsList = await Vendor.find(baseFilter)
            .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert isOnline pausedUntil pauseReason zoneId')
            .sort({ 'rating.averageRating': -1, surveysCompleted: -1 })
            .limit(10);
        }
      }
    }

    res.json({
      success: true,
      data: {
        bookingId: booking._id,
        currentScheduledDate: booking.scheduledDate,
        purpose: booking.purpose || booking.surveyCategory,
        replacementVendors: vendorsList
      }
    });

  } catch (error) {
    console.error('getAvailableReplacementVendors error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch replacement experts',
      error: error.message
    });
  }
};

/**
 * Reprice travel allowance for a replacement or switched expert without changing
 * what the customer already paid; the platform covers any excess distance.
 */
const applyReplacementTravel = async (booking, newVendor, precomputedRange = null) => {
  let newDistance = precomputedRange?.distanceKm ?? null;
  let newDistanceSource = precomputedRange?.distanceSource ?? null;
  const site = extractLatLng(booking.address?.coordinates);
  const origin = extractLatLng(newVendor?.address?.coordinates);
  if (typeof newDistance !== 'number' && site && origin) {
    const [road] = await getRoadDistances([origin], site);
    newDistance = road?.km ?? null;
    newDistanceSource = road?.source ?? null;
  }
  if (typeof newDistance === 'number' && !isNaN(newDistance)) {
    const { getTravelSlab } = require('../../utils/distanceCalculator');
    const { TRAVEL_CHARGE_SLABS } = await getSettings(['TRAVEL_CHARGE_SLABS']);
    const slabInfo = getTravelSlab(newDistance, TRAVEL_CHARGE_SLABS);
    const customerPaid = booking.payment?.travelCharges || 0;
    booking.payment.replacementTravel = {
      distance: parseFloat(newDistance.toFixed(2)),
      distanceSource: newDistanceSource,
      travelSlab: slabInfo.slab,
      allowance: slabInfo.charge,
      platformCover: Math.max(0, slabInfo.charge - customerPaid)
    };
  } else {
    // Expert location unknown: pay what the customer paid, as before
    booking.payment.replacementTravel = undefined;
  }
};

/**
 * Reassign booking to a replacement expert chosen by the customer (₹0 Extra Fee)
 */
const reassignReplacementVendor = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { vendorId, scheduledDate, scheduledTime } = req.body;
    const userId = req.userId;

    if (!vendorId || !scheduledDate) {
      return res.status(400).json({
        success: false,
        message: 'Vendor ID and scheduled date are required'
      });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    }).populate('service user');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.status !== BOOKING_STATUS.EXPERT_CANCELLED && booking.cancellationDetails?.cancelledBy !== 'VENDOR') {
      return res.status(400).json({
        success: false,
        message: 'This booking is not eligible for replacement reassignment.'
      });
    }

    const Vendor = require('../../models/Vendor');
    const newVendor = await Vendor.findOne({
      _id: vendorId,
      isApproved: true,
      isActive: true,
      ...waitlistFilter()
    });

    if (!newVendor) {
      return res.status(404).json({
        success: false,
        message: 'Selected replacement expert is not active or available'
      });
    }

    let replacementRange = null;
    if (isRadiusMatchingEnabled() && extractLatLng(booking.address?.coordinates)) {
      replacementRange = await checkVendorInRange(newVendor, booking.address.coordinates);
      if (!replacementRange.inRange) {
        return res.status(400).json({ success: false, message: replacementRange.message });
      }
    }

    if (booking.zoneId) {
      const { getZoneEnforcementStatus, isVendorInZone, getEffectiveActiveZoneById } = require('../../services/zoneService');
      const [bookingZone, enforcement] = await Promise.all([
        getEffectiveActiveZoneById(booking.zoneId),
        getZoneEnforcementStatus()
      ]);
      if (bookingZone && enforcement.strictZoneEnforcement && !isVendorInZone(newVendor, bookingZone)) {
        return res.status(400).json({
          success: false,
          message: `Selected replacement expert does not operate in the "${bookingZone.displayName || bookingZone.name}" service zone.`
        });
      }
    }

    // The customer pays nothing extra, but the new expert is paid travel for their own
    // distance. The platform covers the gap when they live farther than the first expert.
    await applyReplacementTravel(booking, newVendor, replacementRange);

    // Keep the previous vendor in rejectedVendors
    if (!booking.rejectedVendors) {
      booking.rejectedVendors = [];
    }
    if (
      booking.vendor &&
      !booking.rejectedVendors.some((id) => id && id.toString() === booking.vendor.toString())
    ) {
      booking.rejectedVendors.push(booking.vendor);
    }

    // Reassign to new vendor with ₹0 extra fee
    booking.vendor = newVendor._id;
    booking.scheduledDate = new Date(scheduledDate);
    booking.scheduledTime = scheduledTime || 'TBD';

    // Reset status to ACCEPTED
    booking.status = BOOKING_STATUS.ACCEPTED;
    booking.userStatus = BOOKING_STATUS.ACCEPTED;
    booking.vendorStatus = BOOKING_STATUS.ASSIGNED;
    booking.acceptedAt = new Date();
    booking.assignedAt = new Date();

    // Generate fresh Start / End survey OTPs
    const startOtpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const endOtpCode = Math.floor(100000 + Math.random() * 900000).toString();
    booking.otp = {
      startSurvey: {
        code: startOtpCode,
        generatedAt: new Date(),
        verified: false,
        verifiedAt: null
      },
      endSurvey: {
        code: endOtpCode,
        generatedAt: new Date(),
        verified: false,
        verifiedAt: null
      }
    };

    // Update cancellation resolution metadata
    booking.cancellationDetails = {
      ...booking.cancellationDetails,
      userResolution: {
        status: 'REASSIGNED',
        resolvedAt: new Date(),
        replacementVendor: newVendor._id,
        refundAmount: 0,
        notes: `Reassigned by customer to ${newVendor.name} at ₹0 extra fee`
      }
    };

    await booking.save();

    // The booking skips the expert's "accept" step, which is where travel is normally
    // credited, so credit the new expert here.
    try {
      if (booking.payment?.advancePaid) {
        const { creditTravelAllowance } = require('../../services/walletService');
        await creditTravelAllowance(newVendor._id, booking, {
          description: `Travel charges for replacement booking #${booking._id.toString().slice(-6).toUpperCase()}`
        });
      }
    } catch (walletErr) {
      console.error('[reassignReplacementVendor] Error crediting travel charges:', walletErr);
    }

    // Send notifications to the new vendor and user
    let io = null;
    try {
      io = getIO();
    } catch {
      io = null;
    }
    const shortBookingId = booking._id.toString().slice(-4).toUpperCase();

    // Notify New Expert
    try {
      await sendNotification({
        recipient: newVendor._id,
        recipientModel: 'Vendor',
        type: 'BOOKING_ASSIGNED',
        title: 'Priority Job Assigned',
        message: `You have been assigned as a priority expert for booking #JALA${shortBookingId} scheduled on ${new Date(scheduledDate).toLocaleDateString("en-IN")}.`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        }
      }, io);
    } catch (notifErr) {
      console.error('Error notifying replacement expert:', notifErr.message);
    }

    // Dispatch WhatsApp assignment alert to newly assigned expert
    try {
      const { dispatchExpertAssignment } = require('../../services/multiChannelNotificationService');
      dispatchExpertAssignment({
        vendor: newVendor,
        booking,
        io
      }).catch(waErr => console.error('Error dispatching WhatsApp expert assignment on user reassign:', waErr));
    } catch (waErr) {
      console.error('Error calling dispatchExpertAssignment:', waErr);
    }

    // Notify User
    try {
      await sendNotification({
        recipient: userId,
        recipientModel: 'User',
        type: 'BOOKING_REASSIGNED',
        title: 'Expert Reassigned Successfully',
        message: `Your groundwater survey (#JALA${shortBookingId}) has been successfully reassigned to ${newVendor.name} for ${new Date(scheduledDate).toLocaleDateString("en-IN")} at ₹0 extra cost.`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        }
      }, io);
    } catch (notifErr) {
      console.error('Error notifying user on replacement reassignment:', notifErr.message);
    }

    res.json({
      success: true,
      message: 'Survey successfully rescheduled with new expert at ₹0 extra cost.',
      data: {
        bookingId: booking._id,
        status: booking.status,
        vendor: {
          id: newVendor._id,
          name: newVendor.name,
          phone: newVendor.phone
        },
        scheduledDate: booking.scheduledDate,
        scheduledTime: booking.scheduledTime
      }
    });

  } catch (error) {
    console.error('reassignReplacementVendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reassign replacement expert',
      error: error.message
    });
  }
};

/**
 * Claim 100% Full Refund when Expert Cancels (Advance + Travel + GST)
 */
const claimFullRefundForExpertCancellation = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const userId = req.userId;

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    }).populate('user');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.status !== BOOKING_STATUS.EXPERT_CANCELLED && booking.cancellationDetails?.cancelledBy !== 'VENDOR') {
      return res.status(400).json({
        success: false,
        message: 'This booking is not pending cancellation resolution.'
      });
    }

    const Payment = require('../../models/Payment');
    const { creditToUserWallet } = require('../../services/userWalletService');

    // Calculate 100% full refund of all amounts paid
    const isAdvancePaidOnBooking = booking.payment?.advancePaid && (booking.payment?.advanceAmount > 0);
    const completedAdvancePayment = await Payment.findOne({
      booking: booking._id,
      paymentType: 'ADVANCE',
      status: { $in: [PAYMENT_STATUS.SUCCESS, 'SUCCESS', 'COMPLETED'] }
    });

    let refundAmount = 0;
    if (isAdvancePaidOnBooking) {
      refundAmount = booking.payment.advanceAmount || 0;
    } else if (completedAdvancePayment) {
      refundAmount = completedAdvancePayment.amount;
    } else if (booking.payment?.totalAmount && booking.payment?.advancePaid) {
      refundAmount = booking.payment.totalAmount * 0.4;
    }

    // Credit 100% full refund to User Wallet
    if (refundAmount > 0) {
      await creditToUserWallet(
        userId,
        refundAmount,
        booking._id,
        `100% Full Refund for expert-cancelled booking #JALA${booking._id.toString().slice(-4).toUpperCase()}`
      );

      await Payment.create({
        booking: booking._id,
        user: userId,
        vendor: booking.vendor?._id || booking.vendor,
        paymentType: 'REFUND',
        amount: refundAmount,
        status: PAYMENT_STATUS.SUCCESS,
        paidAt: new Date(),
        refundedAt: new Date(),
        description: `100% Full Refund credited to wallet for expert-cancelled booking #JALA${booking._id.toString().slice(-4).toUpperCase()}`
      });
    }

    // Set terminal status to CANCELLED
    booking.status = BOOKING_STATUS.CANCELLED;
    booking.userStatus = BOOKING_STATUS.CANCELLED;
    booking.vendorStatus = BOOKING_STATUS.CANCELLED;
    booking.cancelledBy = 'VENDOR';
    booking.cancelledAt = new Date();

    if (booking.payment) {
      booking.payment.refundStatus = 'COMPLETED';
    }

    booking.cancellationDetails = {
      ...booking.cancellationDetails,
      userResolution: {
        status: 'REFUNDED',
        resolvedAt: new Date(),
        replacementVendor: null,
        refundAmount: refundAmount,
        notes: `100% Full refund of ₹${refundAmount} credited to user wallet`
      }
    };

    await booking.save();

    // Send notifications
    let io = null;
    try {
      io = getIO();
    } catch {
      io = null;
    }
    const shortBookingId = booking._id.toString().slice(-4).toUpperCase();

    await sendNotification({
      recipient: userId,
      recipientModel: 'User',
      type: 'REFUND_PROCESSED',
      title: '100% Full Refund Credited',
      message: `A 100% full refund of ₹${refundAmount.toLocaleString("en-IN")} has been credited to your Jaladhaara Wallet for booking #JALA${shortBookingId}.`,
      relatedEntity: {
        entityType: 'Booking',
        entityId: booking._id
      }
    }, io);

    // Dispatch WhatsApp cancellation alert to customer
    try {
      const User = require('../../models/User');
      const cancelledUser = await User.findById(userId);
      if (cancelledUser) {
        const { dispatchBookingCancelled } = require('../../services/multiChannelNotificationService');
        dispatchBookingCancelled({
          user: cancelledUser,
          booking,
          reason: `Cancelled by expert / Full refund of ₹${refundAmount} credited to wallet`,
          io
        }).catch(err => console.error('Error dispatching WhatsApp cancellation:', err));
      }
    } catch (waErr) {
      console.error('Error in cancellation WhatsApp dispatch:', waErr);
    }

    res.json({
      success: true,
      message: `100% full refund of ₹${refundAmount.toLocaleString("en-IN")} successfully credited to your wallet.`,
      data: {
        bookingId: booking._id,
        status: booking.status,
        refundAmount: refundAmount
      }
    });

  } catch (error) {
    console.error('claimFullRefundForExpertCancellation error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to process 100% full refund',
      error: error.message
    });
  }
};

/**
 * Helper to check vendor availability for a day
 */
const checkVendorDayAvailability = (workingDays, dayName) => {
  if (!workingDays) return true;
  let activeDays = [];
  if (Array.isArray(workingDays)) {
    activeDays = workingDays;
  } else if (typeof workingDays === 'object') {
    activeDays = Object.entries(workingDays)
      .filter(([, active]) => Boolean(active))
      .map(([d]) => d);
  } else if (typeof workingDays === 'string') {
    const trimmed = workingDays.trim().toLowerCase();
    if (['all days', 'everyday', 'all', 'monday - sunday', 'monday to sunday'].includes(trimmed)) {
      return true;
    }
    if (['weekdays', 'monday - friday', 'monday to friday'].includes(trimmed)) {
      activeDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    } else if (['weekends', 'weekends only', 'saturday & sunday', 'saturday - sunday'].includes(trimmed)) {
      activeDays = ['Saturday', 'Sunday'];
    } else if (['monday - saturday', 'monday to saturday'].includes(trimmed)) {
      activeDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    } else if (workingDays.includes(',')) {
      activeDays = workingDays.split(',').map(d => d.trim());
    }
  }
  return activeDays.length === 0 || activeDays.some(d => d.toLowerCase() === dayName.toLowerCase());
};

/**
 * Get available experts for voluntary customer rescheduling on a specific date
 */
const getAvailableRescheduleExperts = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { date } = req.query;
    const userId = req.userId;

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    }).populate('vendor service');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const targetDate = date ? new Date(date) : new Date(booking.scheduledDate);
    const dayOfWeek = isNaN(targetDate.getTime())
      ? new Date().toLocaleDateString('en-US', { weekday: 'long' })
      : targetDate.toLocaleDateString('en-US', { weekday: 'long' });

    const currentVendor = booking.vendor ? {
      _id: booking.vendor._id,
      name: booking.vendor.name,
      expertId: booking.vendor.expertId,
      designation: booking.vendor.designation,
      rating: booking.vendor.rating,
      profilePicture: booking.vendor.profilePicture,
      experience: booking.vendor.experience,
      workingDays: booking.vendor.workingDays,
      machineType: booking.vendor.machineType,
      isAvailableOnDate: checkVendorDayAvailability(booking.vendor.workingDays, dayOfWeek)
    } : null;

    // Find other available verified experts (zone-first when booking.zoneId exists)
    const Vendor = require('../../models/Vendor');
    const Zone = require('../../models/Zone');
    const { buildVendorZoneFilter, isVendorInZone } = require('../../services/zoneService');
    const currentVendorId = booking.vendor ? (booking.vendor._id || booking.vendor) : null;
    const excludedVendors = [currentVendorId].filter(Boolean);

    const baseFilter = {
      _id: { $nin: excludedVendors },
      isApproved: true,
      isActive: true,
      ...waitlistFilter(),
      name: { $not: /^test\b/i },
      email: { $not: /@example\.com$/i }
    };

    let candidateVendors = [];
    const sitePoint = isRadiusMatchingEnabled() ? extractLatLng(booking.address?.coordinates) : null;
    if (sitePoint) {
      const candidates = await Vendor.find(baseFilter)
        .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert serviceRadius');
      candidateVendors = (await findVendorsInRange(candidates, sitePoint))
        .map((r) => ({ ...r.vendor.toObject(), distance: r.distanceKm }));
    }

    if (!sitePoint && booking.zoneId) {
      const bookingZone = await Zone.findById(booking.zoneId).lean();
      if (bookingZone) {
        const zoneMatches = await Vendor.find({
          ...baseFilter,
          ...buildVendorZoneFilter(bookingZone)
        })
          .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert cityId coverAllCityZones coverageStatus zoneId additionalZoneIds')
          .sort({ 'rating.averageRating': -1, surveysCompleted: -1 })
          .limit(30);
        candidateVendors = zoneMatches.filter((v) => isVendorInZone(v, bookingZone)).slice(0, 20);
      }
    }

    if (!sitePoint && candidateVendors.length === 0) {
      const { getZoneEnforcementStatus } = require('../../services/zoneService');
      const enforcement = await getZoneEnforcementStatus();
      const allowDistrictFallback = !booking.zoneId || !enforcement.strictZoneEnforcement;

      if (allowDistrictFallback) {
        const query = { ...baseFilter };
        const targetDistrict = booking.district || booking.address?.district;
        if (targetDistrict) {
          query.$or = [
            { district: new RegExp(`^${targetDistrict}$`, 'i') },
            { serviceDistricts: new RegExp(`^${targetDistrict}$`, 'i') },
            { 'address.district': new RegExp(`^${targetDistrict}$`, 'i') }
          ];
        }

        candidateVendors = await Vendor.find(query)
          .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert zoneId')
          .sort({ 'rating.averageRating': -1, surveysCompleted: -1 })
          .limit(20);

        if (candidateVendors.length === 0 && !booking.zoneId) {
          candidateVendors = await Vendor.find(baseFilter)
            .select('name expertId designation email phone rating profilePicture experience workingDays workingHours specialization address machineType aboutExpert zoneId')
            .sort({ 'rating.averageRating': -1, surveysCompleted: -1 })
            .limit(20);
        }
      }
    }

    // Filter candidates by availability on the target day
    const availableVendors = candidateVendors
      .map(v => {
        const vObj = v.toObject ? v.toObject() : { ...v };
        vObj.isAvailableOnDate = checkVendorDayAvailability(v.workingDays, dayOfWeek);
        return vObj;
      })
      .filter(v => v.isAvailableOnDate);

    res.json({
      success: true,
      data: {
        bookingId: booking._id,
        targetDate: targetDate.toISOString(),
        dayOfWeek,
        currentVendor,
        availableVendors
      }
    });

  } catch (error) {
    console.error('getAvailableRescheduleExperts error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch available reschedule experts',
      error: error.message
    });
  }
};

/**
 * Reschedule booking by Customer (Voluntary date/time change + optional Expert change)
 * Guardrails: Max 2 reschedules, allowed in PENDING, ASSIGNED, ACCEPTED, AWAITING_ADVANCE
 */
const rescheduleBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { scheduledDate, scheduledTime, reason, newVendorId } = req.body;
    const userId = req.userId;

    if (!scheduledDate) {
      return res.status(400).json({
        success: false,
        message: 'New scheduled date is required'
      });
    }

    const requestedDate = new Date(scheduledDate);
    if (isNaN(requestedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid scheduled date format'
      });
    }

    // Fetch dynamic reschedule policy settings
    const rescheduleSettings = await getSettings([
      'ALLOW_CUSTOMER_RESCHEDULE',
      'MAX_FREE_RESCHEDULES',
      'RESCHEDULE_NOTICE_HOURS',
      'RESCHEDULE_WINDOW_DAYS'
    ]);

    const allowReschedule = rescheduleSettings.ALLOW_CUSTOMER_RESCHEDULE !== false && rescheduleSettings.ALLOW_CUSTOMER_RESCHEDULE !== 'false';
    const maxReschedules = typeof rescheduleSettings.MAX_FREE_RESCHEDULES === 'number'
      ? rescheduleSettings.MAX_FREE_RESCHEDULES
      : (parseInt(rescheduleSettings.MAX_FREE_RESCHEDULES, 10) >= 0 ? parseInt(rescheduleSettings.MAX_FREE_RESCHEDULES, 10) : 1);
    const minNoticeHours = typeof rescheduleSettings.RESCHEDULE_NOTICE_HOURS === 'number'
      ? rescheduleSettings.RESCHEDULE_NOTICE_HOURS
      : (parseInt(rescheduleSettings.RESCHEDULE_NOTICE_HOURS, 10) || 24);
    const windowDays = typeof rescheduleSettings.RESCHEDULE_WINDOW_DAYS === 'number'
      ? rescheduleSettings.RESCHEDULE_WINDOW_DAYS
      : (parseInt(rescheduleSettings.RESCHEDULE_WINDOW_DAYS, 10) || 30);

    if (!allowReschedule) {
      return res.status(403).json({
        success: false,
        message: 'Voluntary rescheduling is currently disabled by platform policy. Please contact customer support for assistance.'
      });
    }

    // Check date is not in the past
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const checkDate = new Date(requestedDate);
    checkDate.setHours(0, 0, 0, 0);

    if (checkDate < today) {
      return res.status(400).json({
        success: false,
        message: 'Rescheduled date cannot be in the past'
      });
    }

    // Dynamic days into the future check
    const maxFutureDate = new Date();
    maxFutureDate.setDate(maxFutureDate.getDate() + windowDays);
    if (checkDate > maxFutureDate) {
      return res.status(400).json({
        success: false,
        message: `Rescheduled date must be within the next ${windowDays} days`
      });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      user: userId
    }).populate('vendor user service');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Status check
    const allowedStatuses = [
      BOOKING_STATUS.AWAITING_ADVANCE,
      BOOKING_STATUS.PENDING,
      BOOKING_STATUS.ASSIGNED,
      BOOKING_STATUS.ACCEPTED
    ];

    if (!allowedStatuses.includes(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `Booking cannot be rescheduled in status: ${booking.status}. Once the expert is en route or survey has begun, rescheduling is locked.`
      });
    }

    // Check minimum advance notice cutoff (Hours in advance)
    if (booking.scheduledDate) {
      try {
        const dateStr = booking.scheduledDate instanceof Date
          ? booking.scheduledDate.toISOString().split('T')[0]
          : String(booking.scheduledDate).split('T')[0];
        let timeStr = '09:00:00';
        if (booking.scheduledTime) {
          const match = String(booking.scheduledTime).match(/(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?/);
          if (match) {
            let h = parseInt(match[1], 10);
            const m = match[2];
            const ampm = match[3]?.toUpperCase();
            if (ampm === 'PM' && h < 12) h += 12;
            if (ampm === 'AM' && h === 12) h = 0;
            timeStr = `${String(h).padStart(2, '0')}:${m}:00`;
          }
        }
        const surveyDateTime = new Date(`${dateStr}T${timeStr}`);
        if (!isNaN(surveyDateTime.getTime())) {
          const diffHours = (surveyDateTime.getTime() - Date.now()) / (1000 * 60 * 60);
          if (diffHours < minNoticeHours) {
            return res.status(400).json({
              success: false,
              message: `Voluntary rescheduling requires at least ${minNoticeHours} hours advance notice before the scheduled survey time. Please contact customer support for urgent assistance.`
            });
          }
        }
      } catch (dateErr) {
        console.warn('Error verifying reschedule notice cutoff:', dateErr);
      }
    }

    // Check max reschedules limit dynamically
    const currentCount = booking.rescheduleCount || 0;
    if (currentCount >= maxReschedules) {
      return res.status(400).json({
        success: false,
        message: `Maximum limit of ${maxReschedules} reschedule${maxReschedules === 1 ? '' : 's'} has been reached for this booking. Please contact customer support for further assistance.`
      });
    }

    const previousVendorId = booking.vendor ? (booking.vendor._id || booking.vendor) : null;
    let newVendor = null;
    let isReassigned = false;

    // Check if customer chose to switch to another expert
    if (newVendorId && previousVendorId && newVendorId.toString() !== previousVendorId.toString()) {
      const Vendor = require('../../models/Vendor');
      newVendor = await Vendor.findOne({
        _id: newVendorId,
        isApproved: true,
        isActive: true,
        ...waitlistFilter()
      });

      if (!newVendor) {
        return res.status(404).json({
          success: false,
          message: 'Selected replacement expert is not active or available'
        });
      }

      let rescheduleRange = null;
      if (isRadiusMatchingEnabled() && extractLatLng(booking.address?.coordinates)) {
        rescheduleRange = await checkVendorInRange(newVendor, booking.address.coordinates);
        if (!rescheduleRange.inRange) {
          return res.status(400).json({ success: false, message: rescheduleRange.message });
        }
      }

      if (booking.zoneId) {
        const { getZoneEnforcementStatus, isVendorInZone, getEffectiveActiveZoneById } = require('../../services/zoneService');
        const [bookingZone, enforcement] = await Promise.all([
          getEffectiveActiveZoneById(booking.zoneId),
          getZoneEnforcementStatus()
        ]);
        if (bookingZone && enforcement.strictZoneEnforcement && !isVendorInZone(newVendor, bookingZone)) {
          return res.status(400).json({
            success: false,
            message: `Selected expert does not operate in the "${bookingZone.displayName || bookingZone.name}" service zone.`
          });
        }
      }

      // Check working days availability of new vendor
      const dayOfWeek = checkDate.toLocaleDateString('en-US', { weekday: 'long' });
      if (!checkVendorDayAvailability(newVendor.workingDays, dayOfWeek)) {
        return res.status(400).json({
          success: false,
          message: `${newVendor.name} is not available on ${dayOfWeek}s. Please select an available working day.`
        });
      }

      await applyReplacementTravel(booking, newVendor, rescheduleRange);
      booking.vendor = newVendor._id;
      isReassigned = true;

      // Keep previous vendor in rejectedVendors
      if (!booking.rejectedVendors) {
        booking.rejectedVendors = [];
      }
      if (!booking.rejectedVendors.some((id) => id && id.toString() === previousVendorId.toString())) {
        booking.rejectedVendors.push(previousVendorId);
      }

      // Generate fresh Start / End survey OTPs for security with new expert
      const startOtpCode = Math.floor(100000 + Math.random() * 900000).toString();
      const endOtpCode = Math.floor(100000 + Math.random() * 900000).toString();
      booking.otp = {
        startSurvey: { code: startOtpCode, generatedAt: new Date(), verified: false, verifiedAt: null },
        endSurvey: { code: endOtpCode, generatedAt: new Date(), verified: false, verifiedAt: null }
      };
    } else {
      // Validate current vendor working day availability
      if (booking.vendor && booking.vendor.workingDays) {
        const dayOfWeek = checkDate.toLocaleDateString('en-US', { weekday: 'long' });
        if (!checkVendorDayAvailability(booking.vendor.workingDays, dayOfWeek)) {
          return res.status(400).json({
            success: false,
            message: `The assigned expert is not available on ${dayOfWeek}s. Please select an available working day or switch to an available expert.`
          });
        }
      }
    }

    // Record previous schedule in history
    const previousDate = booking.scheduledDate;
    const previousTime = booking.scheduledTime;

    booking.scheduledDate = requestedDate;
    // Reschedule defaults to expert time confirmation (TBD)
    const newFormattedTime = "Time TBD by Expert";
    booking.scheduledTime = newFormattedTime;
    booking.rescheduleCount = currentCount + 1;
    booking.isRescheduled = true;

    // Set vendor as ObjectId for clean save
    booking.vendor = isReassigned ? newVendor._id : previousVendorId;

    if (isReassigned) {
      booking.status = BOOKING_STATUS.ASSIGNED;
      booking.vendorStatus = BOOKING_STATUS.ASSIGNED;
      booking.userStatus = BOOKING_STATUS.ASSIGNED;
      booking.assignedAt = new Date();
      booking.acceptedAt = null;
    }

    if (!booking.rescheduleHistory) {
      booking.rescheduleHistory = [];
    }

    booking.rescheduleHistory.push({
      requestedBy: 'USER',
      requesterId: userId,
      requesterModel: 'User',
      previousDate: previousDate,
      previousTime: previousTime,
      previousVendor: previousVendorId,
      newDate: requestedDate,
      newTime: newFormattedTime,
      newVendor: booking.vendor,
      vendorReassigned: isReassigned,
      reason: reason ? reason.trim() : (isReassigned ? `Rescheduled and reassigned to ${newVendor?.name || 'new expert'}` : 'Customer voluntary date reschedule'),
      status: 'APPLIED',
      createdAt: new Date()
    });

    await booking.save();

    if (isReassigned && previousVendorId) {
      try {
        const { reverseTravelAllowance } = require('../../services/walletService');
        await reverseTravelAllowance(
          previousVendorId,
          booking._id,
          `Travel allowance reversed due to reschedule reassignment of booking #${booking._id.toString().slice(-6).toUpperCase()}`
        );
      } catch (revErr) {
        console.error('[rescheduleBooking] Error reversing previous vendor travel allowance:', revErr);
      }
    }

    // Send notifications to Vendor and User
    const shortBookingId = booking._id.toString().slice(-4).toUpperCase();
    const formattedNewDate = requestedDate.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });

    let io = null;
    try {
      io = getIO();
    } catch {
      io = null;
    }

    // Real-time socket broadcast for booking update
    if (io) {
      const bookingPayload = {
        bookingId: booking._id.toString(),
        scheduledDate: booking.scheduledDate,
        scheduledTime: booking.scheduledTime,
        rescheduleCount: booking.rescheduleCount,
        reschedulesRemaining: Math.max(0, maxReschedules - booking.rescheduleCount),
        maxReschedules: maxReschedules,
        rescheduleHistory: booking.rescheduleHistory,
        status: booking.status,
        vendorStatus: booking.vendorStatus,
        userStatus: booking.userStatus,
        vendor: booking.vendor,
        booking: {
          _id: booking._id,
          bookingId: booking.bookingId || booking._id,
          scheduledDate: booking.scheduledDate,
          scheduledTime: booking.scheduledTime,
          rescheduleCount: booking.rescheduleCount,
          rescheduleHistory: booking.rescheduleHistory,
          status: booking.status,
          vendorStatus: booking.vendorStatus,
          userStatus: booking.userStatus,
          vendor: booking.vendor
        }
      };
      const userIdStr = userId.toString();
      io.to(`booking_${booking._id}`).emit('booking_updated', bookingPayload);
      io.to(`booking_${booking._id}`).emit('BOOKING_RESCHEDULED', bookingPayload);
      io.to(`user:${userIdStr}`).to(`User_${userIdStr}`).to(userIdStr).emit('booking_updated', bookingPayload);
      io.to(`user:${userIdStr}`).to(`User_${userIdStr}`).to(userIdStr).emit('BOOKING_RESCHEDULED', bookingPayload);

      // If reassigned to a new expert
      if (isReassigned && previousVendorId) {
        const prevVendorIdStr = previousVendorId.toString();
        const prevRooms = [`vendor:${prevVendorIdStr}`, `Vendor_${prevVendorIdStr}`, `vendor_${prevVendorIdStr}`, prevVendorIdStr];
        prevRooms.forEach(room => {
          io.to(room).emit('BOOKING_REASSIGNED_AWAY', { bookingId: booking._id.toString() });
          io.to(room).emit('booking_updated', { bookingId: booking._id.toString(), reassignedAway: true });
        });

        const newVendorIdStr = newVendor._id.toString();
        const newRooms = [`vendor:${newVendorIdStr}`, `Vendor_${newVendorIdStr}`, `vendor_${newVendorIdStr}`, newVendorIdStr];
        newRooms.forEach(room => {
          io.to(room).emit('BOOKING_ASSIGNED', bookingPayload);
          io.to(room).emit('new_request', bookingPayload);
          io.to(room).emit('booking_updated', bookingPayload);
          io.to(room).emit('BOOKING_RESCHEDULED', bookingPayload);
        });
      } else if (booking.vendor) {
        const vendorIdStr = (booking.vendor._id || booking.vendor).toString();
        const vendorRooms = [
          `vendor:${vendorIdStr}`,
          `Vendor_${vendorIdStr}`,
          `vendor_${vendorIdStr}`,
          vendorIdStr
        ];
        vendorRooms.forEach(room => {
          io.to(room).emit('booking_updated', bookingPayload);
          io.to(room).emit('booking_status_updated', bookingPayload);
          io.to(room).emit('BOOKING_RESCHEDULED', bookingPayload);
        });
      }
    }

    // Send real-time notifications
    try {
      // Notify Previous Expert if reassigned
      if (isReassigned && previousVendorId) {
        await sendNotification({
          recipient: previousVendorId,
          recipientModel: 'Vendor',
          type: 'BOOKING_REASSIGNED_AWAY',
          title: 'Booking Rescheduled to Another Expert ℹ️',
          message: `Booking #JALA${shortBookingId} was rescheduled by customer to ${formattedNewDate} and reassigned to another available expert. Your calendar slot is now free.`,
          relatedEntity: {
            entityType: 'Booking',
            entityId: booking._id
          },
          metadata: {
            link: '/vendor/bookings',
            bookingId: booking._id.toString()
          }
        }, io);

        // Notify New Expert (New Request in Requests Tab)
        await sendNotification({
          recipient: newVendor._id,
          recipientModel: 'Vendor',
          type: 'BOOKING_ASSIGNED',
          title: 'New Rescheduled Survey Request 📋',
          message: `New survey request #JALA${shortBookingId} for ${formattedNewDate} (Advance Paid). Please open your Requests tab to review and accept.`,
          relatedEntity: {
            entityType: 'Booking',
            entityId: booking._id
          },
          metadata: {
            link: '/vendor/requests?tab=new',
            bookingId: booking._id.toString(),
            newDate: requestedDate,
            newTime: newFormattedTime
          }
        }, io);
      } else if (booking.vendor) {
        // Notify same expert
        await sendNotification({
          recipient: booking.vendor,
          recipientModel: 'Vendor',
          type: 'BOOKING_RESCHEDULED',
          title: 'Survey Appointment Rescheduled 🗓️',
          message: `Customer rescheduled booking #JALA${shortBookingId} to ${formattedNewDate}. Please set your visit arrival time slot. Reason: ${reason ? reason.trim() : 'Customer requested date change'}`,
          relatedEntity: {
            entityType: 'Booking',
            entityId: booking._id
          },
          metadata: {
            link: '/vendor/bookings',
            bookingId: booking._id.toString(),
            newDate: requestedDate,
            newTime: newFormattedTime
          }
        }, io);
      }

      // Notify User
      await sendNotification({
        recipient: userId,
        recipientModel: 'User',
        type: 'BOOKING_RESCHEDULED',
        title: 'Survey Rescheduled Successfully ✅',
        message: `Your groundwater survey (#JALA${shortBookingId}) has been successfully moved to ${formattedNewDate}${isReassigned ? ` and assigned to expert ${newVendor?.name}. Waiting for expert arrival time confirmation.` : ' (Time TBD by expert).'}. (Reschedule ${currentCount + 1} of ${maxReschedules} used)`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        },
        metadata: {
          link: `/user/booking/${booking._id}`,
          bookingId: booking._id.toString(),
          newDate: requestedDate,
          newTime: newFormattedTime,
          vendorId: booking.vendor?.toString()
        }
      }, io);
    } catch (notifErr) {
      console.error('[rescheduleSurveyAppointment] Notification delivery error:', notifErr);
    }

    res.json({
      success: true,
      message: `Survey appointment rescheduled to ${formattedNewDate} successfully.${isReassigned ? ` Reassigned to ${newVendor?.name}.` : ''} (${Math.max(0, maxReschedules - (currentCount + 1))} reschedules remaining)`,
      data: {
        bookingId: booking._id,
        scheduledDate: booking.scheduledDate,
        scheduledTime: booking.scheduledTime,
        rescheduleCount: booking.rescheduleCount,
        reschedulesRemaining: Math.max(0, maxReschedules - booking.rescheduleCount),
        maxReschedules: maxReschedules,
        vendor: booking.vendor,
        rescheduleHistory: booking.rescheduleHistory
      }
    });

  } catch (error) {
    console.error('rescheduleBooking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reschedule booking',
      error: error.message
    });
  }
};

module.exports = {
  getAllServices,
  getAvailableVendors,
  getNearbyVendors,
  getVendorProfile,
  createBooking,
  getUserBookings,
  getBookingDetails,
  cancelBooking,
  rescheduleBooking,
  getAvailableRescheduleExperts,
  getAvailableReplacementVendors,
  reassignReplacementVendor,
  claimFullRefundForExpertCancellation,
  initiateRemainingPayment,
  uploadBorewellResult,
  downloadInvoice,
  getDashboardStats,
  calculateBookingCharges,
  submitReportFeedback
};


