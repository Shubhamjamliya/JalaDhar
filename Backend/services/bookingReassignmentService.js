const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');
const Service = require('../models/Service');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../utils/constants');
const { calculateDistance, calculateTravelCharges, calculateGST } = require('../utils/distanceCalculator');
const { getSettings } = require('./settingsService');
const { isRadiusMatchingEnabled, findVendorsInRange } = require('./serviceRadiusService');
const { CITY_ZONE_MATCHING_ENABLED } = require('../utils/constants');
const { sendNotification } = require('./notificationService');
const { getIO } = require('../sockets');

/**
 * Automatically reassign a booking to the next best available vendor
 * @param {string} bookingId - ID of the booking to reassign
 * @param {string} reason - Reason for reassignment (rejection/cancel reason)
 * @param {string} initiatorRole - Role who initiated reassignment (VENDOR, ADMIN)
 * @returns {Promise<Object>} - Result of reassignment
 */
const autoReassignBooking = async (bookingId, reason, initiatorRole = 'VENDOR') => {
  try {
    const booking = await Booking.findById(bookingId).populate('user');
    if (!booking) {
      throw new Error('Booking not found');
    }

    // Add current vendor to rejected vendors list
    if (booking.vendor) {
      if (!booking.rejectedVendors) {
        booking.rejectedVendors = [];
      }
      if (!booking.rejectedVendors.includes(booking.vendor)) {
        booking.rejectedVendors.push(booking.vendor);
      }
    }

    const originalService = await Service.findById(booking.service);
    if (!originalService) {
      throw new Error('Original service not found');
    }

    const { name, category } = originalService;
    const userLat = booking.address?.coordinates?.lat;
    const userLng = booking.address?.coordinates?.lng;

    if (!userLat || !userLng) {
      throw new Error('User coordinates not found in booking');
    }

    // Find all active and approved services with the same name and category
    let similarServices = await Service.find({
      name,
      category,
      status: 'APPROVED',
      isActive: true,
      vendor: { $nin: booking.rejectedVendors }
    }).populate('vendor');

    // Determine booking zone (stored effective active zoneId or detect from booking coordinates)
    let targetZone = null;
    const { detectZoneForPoint, isVendorInZone, getEffectiveActiveZoneById } = require('./zoneService');
    if (booking.zoneId) {
      targetZone = await getEffectiveActiveZoneById(booking.zoneId);
    } else if (userLat && userLng) {
      const detection = await detectZoneForPoint(userLat, userLng);
      if (detection.zone) {
        targetZone = detection.zone;
      }
    }

    // Filter for active, online, non-paused, non-waitlisted, and zone-eligible vendors
    const now = new Date();
    similarServices = similarServices.filter(s => {
      const v = s.vendor;
      if (!v || v.isActive === false || v.isApproved === false) return false;
      if (['INCOMPLETE', 'APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'VERIFIED_PENDING_AGREEMENT', 'REJECTED'].includes(v.verificationStatus)) return false;
      if (CITY_ZONE_MATCHING_ENABLED && v.coverageStatus === 'WAITLISTED_CITY') return false;
      if (v.isOnline === false) return false;
      if (v.pausedUntil && new Date(v.pausedUntil) > now) return false;
      if (targetZone && !isVendorInZone(v, targetZone)) return false;
      return true;
    });

    let rangeById = null;
    if (isRadiusMatchingEnabled()) {
      const inRange = await findVendorsInRange(similarServices.map(s => s.vendor), { lat: userLat, lng: userLng });
      rangeById = new Map(inRange.map(r => [String(r.vendor._id), r]));
      similarServices = similarServices.filter(s => rangeById.has(String(s.vendor._id)));
    }

    if (similarServices.length === 0) {
      // No other services available
      booking.status = BOOKING_STATUS.REJECTED;
      booking.vendorStatus = BOOKING_STATUS.REJECTED;
      booking.userStatus = BOOKING_STATUS.REJECTED;
      booking.rejectionReason = `No other vendors available. Original reason: ${reason}`;
      await booking.save();

      // Notify user that no vendors are available
      const io = getIO();
      await sendNotification({
        recipient: booking.user._id,
        recipientModel: 'User',
        type: 'BOOKING_FAILED',
        title: 'Booking Assignment Failed',
        message: `We couldn't find another expert for your request. Your booking has been cancelled. Original reason: ${reason}`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        }
      }, io);

      // Notify admins
      const Admin = require('../models/Admin');
      const admins = await Admin.find({ isActive: true });
      for (const admin of admins) {
        await sendNotification({
          recipient: admin._id,
          recipientModel: 'Admin',
          type: 'BOOKING_CANCELLED',
          title: 'Booking Cancelled',
          message: `Booking #${booking._id.toString().slice(-6)} was cancelled by vendor. Reason: ${reason}. System could not find another vendor.`,
          relatedEntity: {
            entityType: 'Booking',
            entityId: booking._id
          }
        }, io);
      }

      return {
        success: false,
        message: 'No other vendors available for reassignment'
      };
    }

    // Calculate distance and sort vendors
    const vendorsWithDistance = similarServices.map(service => {
      const vendor = service.vendor;
      const range = rangeById?.get(String(vendor._id));
      let distance = range ? range.distanceKm : null;
      if (!range && vendor.address?.coordinates?.lat && vendor.address?.coordinates?.lng) {
        distance = calculateDistance(
          vendor.address.coordinates.lat,
          vendor.address.coordinates.lng,
          userLat,
          userLng
        );
      }

      return {
        vendor,
        service,
        distance,
        distanceSource: range ? range.distanceSource : 'ESTIMATE',
        successRatio: vendor.rating?.successRatio || 0,
        averageRating: vendor.rating?.averageRating || 0,
        experience: vendor.experience || 0
      };
    });

    // Sort by: Rating (desc), Success Ratio (desc), Experience (desc), Distance (asc)
    vendorsWithDistance.sort((a, b) => {
      // Radius matching: nearest expert first
      if (rangeById && a.distance !== b.distance) return a.distance - b.distance;
      if (b.averageRating !== a.averageRating) return b.averageRating - a.averageRating;
      if (b.successRatio !== a.successRatio) return b.successRatio - a.successRatio;
      if (b.experience !== a.experience) return b.experience - a.experience;
      if (a.distance !== null && b.distance !== null) return a.distance - b.distance;
      return 0;
    });

    const bestMatch = vendorsWithDistance[0];
    const newVendor = bestMatch.vendor;
    const newService = bestMatch.service;
    const newDistance = bestMatch.distance;

    // Get settings for charge calculation
    const settings = await getSettings(['TRAVEL_CHARGE_PER_KM', 'BASE_RADIUS_KM', 'GST_PERCENTAGE', 'TRAVEL_CHARGE_SLABS', 'ADVANCE_PAYMENT_PERCENTAGE']);
    const travelChargePerKm = settings.TRAVEL_CHARGE_PER_KM || 10;
    const baseRadius = settings.BASE_RADIUS_KM || 30;
    const gstPercentage = settings.GST_PERCENTAGE || 18;

    // Recalculate amounts according to formula with travel slabs:
    const { getTravelSlab } = require('../utils/distanceCalculator');
    const slabInfo = getTravelSlab(newDistance, settings.TRAVEL_CHARGE_SLABS);
    const travelCharges = slabInfo.charge;
    const travelSlab = slabInfo.slab;
    const baseServiceFee = (typeof newVendor.servicePrice === 'number' && newVendor.servicePrice > 0)
      ? newVendor.servicePrice
      : (newService?.price || 3500);
    const gst = calculateGST(baseServiceFee, gstPercentage);
    const subtotal = baseServiceFee + gst;
    const totalAmount = subtotal + travelCharges;

    // Reverse previous vendor's travel charges if they were credited
    const oldVendorId = booking.vendor;
    if (oldVendorId) {
      try {
        const { reverseTravelAllowance } = require('./walletService');
        await reverseTravelAllowance(
          oldVendorId,
          booking._id,
          'Travel charges reversal due to booking rejection/reassignment'
        );
      } catch (revError) {
        console.error('Error reversing old vendor travel charges:', revError);
      }
    }

    // Update booking with new vendor, new service, and recalculated amounts
    booking.vendor = newVendor._id;
    booking.service = newService._id;
    booking.payment.distance = newDistance;
    booking.payment.distanceSource = bestMatch.distanceSource;
    // Travel is re-priced for the new expert, so no replacement top-up applies
    booking.payment.replacementTravel = undefined;
    booking.payment.baseServiceFee = baseServiceFee;
    booking.payment.travelCharges = travelCharges;
    booking.payment.travelSlab = travelSlab;
    booking.payment.subtotal = subtotal;
    booking.payment.gst = gst;
    booking.payment.totalAmount = totalAmount;

    // Adjust remaining amount based on new total
    // Same fallback as booking creation, so a reassigned booking matches a fresh one
    const advancePercentage = Number(settings.ADVANCE_PAYMENT_PERCENTAGE) || 40;
    if (booking.payment.advancePaid) {
      booking.payment.remainingAmount = parseFloat((totalAmount - booking.payment.advanceAmount).toFixed(2));
    } else {
      // If not paid yet, recalculate both using configured percentages
      booking.payment.advanceAmount = parseFloat((totalAmount * (advancePercentage / 100)).toFixed(2));
      booking.payment.remainingAmount = parseFloat((totalAmount - booking.payment.advanceAmount).toFixed(2));
    }

    // Reset status to ASSIGNED for the new vendor
    booking.status = BOOKING_STATUS.ASSIGNED;
    booking.vendorStatus = BOOKING_STATUS.ASSIGNED;
    booking.userStatus = BOOKING_STATUS.ASSIGNED;
    booking.assignedAt = new Date();

    // Recalculate vendor wallet payments for the new vendor
    const { getSetting } = require('./settingsService');
    const { calculateVendorPayment, creditToVendorWallet } = require('./walletService');
    const platformFeePercentage = await getSetting('PLATFORM_FEE_PERCENTAGE', 15);
    const vendorPayment = calculateVendorPayment(baseServiceFee, travelCharges, platformFeePercentage);

    booking.payment.vendorWalletPayments = {
      base: vendorPayment.base,
      customerGST: vendorPayment.customerGST,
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
    };

    await booking.save();

    // Travel charges for the new vendor will be credited upon acceptance in acceptBooking
    // to prevent premature wallet credits if the reassigned vendor rejects the job.

    // Notify the new vendor
    const io = getIO();
    await sendNotification({
      recipient: newVendor._id,
      recipientModel: 'Vendor',
      type: 'BOOKING_ASSIGNED',
      title: 'New Booking Reassigned',
      message: `A booking has been reassigned to you from ${booking.user.name}. Please review and accept.`,
      relatedEntity: {
        entityType: 'Booking',
        entityId: booking._id
      }
    }, io);

    // Dispatch WhatsApp assignment alert to newly assigned expert
    try {
      const { dispatchExpertAssignment } = require('./multiChannelNotificationService');
      dispatchExpertAssignment({
        vendor: newVendor,
        booking,
        io
      }).catch(waErr => console.error('Error dispatching Expert Assignment WhatsApp on auto reassign:', waErr));
    } catch (waErr) {
      console.error('Error calling dispatchExpertAssignment on auto reassign:', waErr);
    }

    // Notify user about reassignment
    await sendNotification({
      recipient: booking.user._id,
      recipientModel: 'User',
      type: 'BOOKING_REASSIGNED',
      title: 'Expert Reassigned',
      message: `Your booking has been reassigned to ${newVendor.name}. Reason from previous expert: ${reason}`,
      relatedEntity: {
        entityType: 'Booking',
        entityId: booking._id
      }
    }, io);

    // Notify admins
    const Admin = require('../models/Admin');
    const admins = await Admin.find({ isActive: true });
    for (const admin of admins) {
      await sendNotification({
        recipient: admin._id,
        recipientModel: 'Admin',
        type: 'BOOKING_REASSIGNED',
        title: 'Booking Reassigned',
        message: `Booking #${booking._id.toString().slice(-6)} was cancelled by previous vendor and reassigned to ${newVendor.name}. Reason: ${reason}`,
        relatedEntity: {
          entityType: 'Booking',
          entityId: booking._id
        }
      }, io);
    }

    return {
      success: true,
      message: `Booking successfully reassigned to ${newVendor.name}`,
      data: {
        vendorId: newVendor._id,
        vendorName: newVendor.name
      }
    };

  } catch (error) {
    console.error('Auto reassignment error:', error);
    throw error;
  }
};

module.exports = {
  autoReassignBooking
};
