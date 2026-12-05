const Vendor = require('../models/Vendor');
const Admin = require('../models/Admin');
const WalletTransaction = require('../models/WalletTransaction');
const VendorWithdrawalRequest = require('../models/VendorWithdrawalRequest');
const { sendNotification } = require('./notificationService');
const mongoose = require('mongoose');

/**
 * Calculate vendor payment breakdown
 *
 * Statutory & Marketplace Settlement Formula:
 *
 *   baseServiceFee          = service price (excl. GST)
 *   customerGST             = 18% of baseServiceFee (remitted directly to Govt by Platform)
 *   travelCharges           = 100% pass-through reimbursement to Expert (0% commission, 0% GST)
 *   grossCustomerPayment    = baseServiceFee + customerGST + travelCharges
 *
 * Platform Deductions (from Base Service Fee only):
 *   platformCommission      = commissionRatePercent% of baseServiceFee (default 15%, configurable by Admin)
 *   gstOnCommission         = 18% of platformCommission (B2B output GST charged by Platform)
 *   tds                     = 1% of baseServiceFee (Sec 194O, deposited for Expert PAN)
 *   platformFee             = platformCommission + gstOnCommission + tds
 *
 * Expert Payout Breakdown:
 *   netServiceFee           = baseServiceFee - platformFee
 *   siteVisitAmount         = 50% of netServiceFee (credited upon site visit OTP verification)
 *   reportUploadAmount      = 50% of netServiceFee (credited upon report approval)
 *   travelCharges           = credited 100% upon booking acceptance
 *   totalVendorPayment      = netServiceFee + travelCharges
 *
 * Example (₹3,500 base, ₹500 travel, 15% platform fee):
 *   grossCustomerPayment   = ₹3,500 + ₹630 (GST) + ₹500 (Travel) = ₹4,630.00
 *   commission (15%)       = ₹525.00
 *   gstOnCommission (18%)  = ₹94.50
 *   tds (1% Sec 194O)      = ₹35.00
 *   totalPlatformDeductions= ₹654.50
 *   netServiceFee          = ₹3,500 - ₹654.50 = ₹2,845.50
 *   siteVisitPayment (50%) = ₹1,422.75
 *   reportUploadPayment(50%)= ₹1,422.75
 *   travelReimbursement    = ₹500.00 (credited on accept)
 *   totalVendorPayment     = ₹2,845.50 + ₹500.00 = ₹3,345.50
 *   Reconciliation: ₹3,345.50 (vendor) + ₹654.50 (platform) + ₹630.00 (customer GST) = ₹4,630.00 (₹0 diff)
 */
const calculateVendorPayment = (baseServiceFee, travelCharges = 0, commissionRatePercent = 15) => {
  const commissionRateNum  = typeof commissionRatePercent === 'number' && !isNaN(commissionRatePercent)
    ? commissionRatePercent
    : (parseFloat(commissionRatePercent) || 15);
  const COMMISSION_RATE    = commissionRateNum / 100;
  const GST_ON_COMMISSION  = 0.18;  // 18% GST on platform commission
  const TDS_RATE           = 0.01;  // 1% TDS under Sec 194O on base fee
  const CUSTOMER_GST_RATE  = 0.18;  // 18% GST charged to customer on base fee

  const travelChargesNum   = typeof travelCharges === 'number' && !isNaN(travelCharges)
    ? travelCharges
    : (parseFloat(travelCharges) || 0);

  const customerGST        = parseFloat((baseServiceFee * CUSTOMER_GST_RATE).toFixed(2));
  const gross              = parseFloat((baseServiceFee + customerGST + travelChargesNum).toFixed(2));

  const platformCommission = parseFloat((baseServiceFee * COMMISSION_RATE).toFixed(2));
  const gstOnCommission    = parseFloat((platformCommission * GST_ON_COMMISSION).toFixed(2));
  const tds                = parseFloat((baseServiceFee * TDS_RATE).toFixed(2));
  const platformFee        = parseFloat((platformCommission + gstOnCommission + tds).toFixed(2));

  // Net Service Fee earnings after platform commission, GST on commission, and TDS
  const netServiceFee      = parseFloat((baseServiceFee - platformFee).toFixed(2));

  // Milestone payments split the net service fee (50% each)
  const siteVisitAmount    = parseFloat((netServiceFee * 0.5).toFixed(2));
  const reportUploadAmount = parseFloat((netServiceFee - siteVisitAmount).toFixed(2));

  // Total vendor payment = net service fee + pass-through travel charges
  const totalVendorPayment = parseFloat((netServiceFee + travelChargesNum).toFixed(2));

  return {
    base: baseServiceFee,
    customerGST,
    gross,
    commissionRate: commissionRateNum,
    platformCommission,
    gstOnCommission,
    tds,
    platformFee,
    netServiceFee,
    siteVisitAmount,
    reportUploadAmount,
    travelCharges: travelChargesNum,
    totalVendorPayment
  };
};

/**
 * Credit amount to vendor wallet
 * @param {String} vendorId - Vendor ID
 * @param {Number} amount - Amount to credit
 * @param {String} type - Transaction type (SITE_VISIT, REPORT_UPLOAD)
 * @param {String} bookingId - Booking ID (optional)
 * @param {Object} metadata - Additional metadata
 * @returns {Object} - Transaction result
 */
const creditToVendorWallet = async (vendorId, amount, type, bookingId = null, metadata = {}) => {
  const session = await Vendor.startSession();
  session.startTransaction();

  try {
    const vendor = await Vendor.findById(vendorId).session(session);
    if (!vendor) {
      throw new Error('Vendor not found');
    }

    const balanceBefore = vendor.paymentCollection.walletBalance || 0;
    const balanceAfter = balanceBefore + amount;

    // Update vendor wallet
    vendor.paymentCollection.walletBalance = balanceAfter;
    vendor.paymentCollection.totalCredited = (vendor.paymentCollection.totalCredited || 0) + amount;
    await vendor.save({ session, validateModifiedOnly: true });

    // Create transaction record
    const transaction = await WalletTransaction.create([{
      vendor: vendorId,
      booking: bookingId,
      type,
      amount,
      balanceBefore,
      balanceAfter,
      status: 'SUCCESS',
      description: metadata.description || metadata.bookingId ? `Payment for booking #${(metadata.bookingId || bookingId?.toString() || '').slice(-6)}` : '',
      metadata
    }], { session });

    await session.commitTransaction();

    return {
      success: true,
      transaction: transaction[0],
      balanceBefore,
      balanceAfter
    };
  } catch (error) {
    await session.abortTransaction();
    console.error('Credit to vendor wallet error:', error);

    // Create failed transaction record for retry
    try {
      const vendor = await Vendor.findById(vendorId);
      if (vendor) {
        const balanceBefore = vendor.paymentCollection.walletBalance || 0;
        await WalletTransaction.create({
          vendor: vendorId,
          booking: bookingId,
          type,
          amount,
          balanceBefore,
          balanceAfter: balanceBefore,
          status: 'FAILED',
          errorMessage: error.message,
          metadata
        });
      }
    } catch (recordError) {
      console.error('Failed to record failed transaction:', recordError);
    }

    return {
      success: false,
      error: error.message
    };
  } finally {
    session.endSession();
  }
};

/**
 * Deduct platform fee from vendor wallet
 * @param {String} vendorId - Vendor ID
 * @param {Number} amount - Amount to deduct
 * @param {String} bookingId - Booking ID (optional)
 * @param {String} description - Transaction description
 * @returns {Object} - Deduction result
 */
const deductPlatformFee = async (vendorId, amount, bookingId = null, description = '') => {
  const session = await Vendor.startSession();
  session.startTransaction();

  try {
    const vendor = await Vendor.findById(vendorId).session(session);
    if (!vendor) {
      throw new Error('Vendor not found');
    }

    const balanceBefore = vendor.paymentCollection.walletBalance || 0;
    if (balanceBefore < amount) {
      throw new Error('Insufficient wallet balance for platform fee deduction');
    }

    const balanceAfter = balanceBefore - amount;

    // Update vendor wallet
    vendor.paymentCollection.walletBalance = balanceAfter;
    await vendor.save({ session, validateModifiedOnly: true });

    // Create transaction record
    const transaction = await WalletTransaction.create([{
      vendor: vendorId,
      booking: bookingId,
      type: 'PLATFORM_FEE_DEDUCTION',
      amount: -amount, // Negative for deduction
      balanceBefore,
      balanceAfter,
      status: 'SUCCESS',
      description: description || `Platform fee deduction${bookingId ? ` for booking #${bookingId.toString().slice(-6)}` : ''}`,
      metadata: {
        bookingId: bookingId?.toString()
      }
    }], { session });

    await session.commitTransaction();

    return {
      success: true,
      transaction: transaction[0],
      balanceBefore,
      balanceAfter
    };
  } catch (error) {
    await session.abortTransaction();
    console.error('Deduct platform fee error:', error);
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Debit amount from vendor wallet (for penalties, deductions, etc.)
 * @param {String} vendorId - Vendor ID
 * @param {Number} amount - Amount to debit
 * @param {String} type - Transaction type (e.g., 'FINAL_SETTLEMENT_PENALTY')
 * @param {String} bookingId - Booking ID (optional)
 * @param {Object} metadata - Additional metadata
 * @returns {Object} - Transaction result
 */
const debitFromVendorWallet = async (vendorId, amount, type, bookingId = null, metadata = {}) => {
  // Defensive normalization in case caller passes (vendorId, amount, bookingId, description)
  let resolvedType = type;
  let resolvedBookingId = bookingId;
  let resolvedMetadata = typeof metadata === 'object' && metadata !== null ? { ...metadata } : {};

  if (typeof bookingId === 'string' && mongoose.Types.ObjectId.isValid(type) && !mongoose.Types.ObjectId.isValid(bookingId)) {
    resolvedBookingId = type;
    resolvedType = 'TRAVEL_CHARGES_REVERSAL';
    resolvedMetadata.description = bookingId;
  }

  const session = await Vendor.startSession();
  session.startTransaction();

  try {
    const vendor = await Vendor.findById(vendorId).session(session);
    if (!vendor) {
      throw new Error('Vendor not found');
    }

    const balanceBefore = vendor.paymentCollection.walletBalance || 0;
    const balanceAfter = Math.max(0, balanceBefore - amount); // Ensure balance doesn't go negative

    // Update vendor wallet
    vendor.paymentCollection.walletBalance = balanceAfter;
    vendor.paymentCollection.totalDeducted = (vendor.paymentCollection.totalDeducted || 0) + amount;
    await vendor.save({ session, validateModifiedOnly: true });

    // Create transaction record
    const transaction = await WalletTransaction.create([{
      vendor: vendorId,
      booking: resolvedBookingId,
      type: resolvedType,
      amount: -amount, // Negative for debit
      balanceBefore,
      balanceAfter,
      status: 'SUCCESS',
      description: resolvedMetadata.description || `Deduction for booking #${(resolvedMetadata.bookingId || resolvedBookingId?.toString() || '').slice(-6)}`,
      metadata: resolvedMetadata
    }], { session });

    await session.commitTransaction();

    return {
      success: true,
      transaction: transaction[0],
      balanceBefore,
      balanceAfter
    };
  } catch (error) {
    await session.abortTransaction();
    console.error('Debit from vendor wallet error:', error);

    // Create failed transaction record
    try {
      const vendor = await Vendor.findById(vendorId);
      if (vendor) {
        const balanceBefore = vendor.paymentCollection.walletBalance || 0;
        await WalletTransaction.create({
          vendor: vendorId,
          booking: resolvedBookingId,
          type: resolvedType,
          amount: -amount,
          balanceBefore,
          balanceAfter: balanceBefore,
          status: 'FAILED',
          errorMessage: error.message,
          metadata: resolvedMetadata
        });
      }
    } catch (recordError) {
      console.error('Failed to record failed transaction:', recordError);
    }

    return {
      success: false,
      error: error.message
    };
  } finally {
    session.endSession();
  }
};

/**
 * Travel allowance owed to the booking's current expert. It differs from what the
 * customer paid only after a replacement expert who lives farther away.
 */
const getExpertTravelAllowance = (booking) => {
  const allowance = booking?.payment?.replacementTravel?.allowance;
  return typeof allowance === 'number' ? allowance : (booking?.payment?.travelCharges || 0);
};

/** Travel allowance this expert holds for the booking: credited minus reversed */
const getTravelHeld = async (vendorId, bookingId) => {
  const vendorObjectId = new mongoose.Types.ObjectId((vendorId._id || vendorId).toString());
  const bookingObjectId = new mongoose.Types.ObjectId((bookingId._id || bookingId).toString());
  const [totals] = await WalletTransaction.aggregate([
    {
      $match: {
        vendor: vendorObjectId,
        booking: bookingObjectId,
        type: { $in: ['TRAVEL_CHARGES', 'TRAVEL_CHARGES_REVERSAL'] },
        status: 'SUCCESS'
      }
    },
    { $group: { _id: null, net: { $sum: '$amount' } } }
  ]);
  return parseFloat((totals?.net || 0).toFixed(2));
};

/**
 * Pay the booking's current expert whatever travel allowance they are still owed.
 * Safe to call more than once; an expert whose earlier credit was reversed is paid again.
 */
const creditTravelAllowance = async (vendorId, booking, metadata = {}) => {
  const owed = parseFloat((getExpertTravelAllowance(booking) - await getTravelHeld(vendorId, booking._id)).toFixed(2));
  if (owed <= 0) return { success: true, amount: 0 };
  const result = await creditToVendorWallet(vendorId, owed, 'TRAVEL_CHARGES', booking._id, {
    bookingId: booking._id.toString(),
    distance: booking.payment?.replacementTravel?.distance ?? booking.payment?.distance ?? null,
    ...metadata
  });
  return { ...result, amount: owed };
};

/**
 * Take back the travel allowance this expert still holds for the booking: what was
 * credited minus what was already reversed. Never debits an expert who was not paid.
 */
const reverseTravelAllowance = async (vendorId, bookingId, description) => {
  const held = await getTravelHeld(vendorId, bookingId);
  if (held <= 0) return { success: true, amount: 0 };
  const result = await debitFromVendorWallet(vendorId, held, 'TRAVEL_CHARGES_REVERSAL', bookingId, { description });
  return { ...result, amount: held };
};

/**
 * Retry failed wallet credits
 * @param {String} transactionId - Failed transaction ID
 * @returns {Object} - Retry result
 */
const retryFailedCredit = async (transactionId) => {
  try {
    const failedTransaction = await WalletTransaction.findById(transactionId);
    if (!failedTransaction || failedTransaction.status !== 'FAILED') {
      return {
        success: false,
        message: 'Transaction not found or not failed'
      };
    }

    // Check retry count (max 3 retries)
    if (failedTransaction.retryCount >= 3) {
      return {
        success: false,
        message: 'Max retry attempts reached'
      };
    }

    // Retry the credit
    const result = await creditToVendorWallet(
      failedTransaction.vendor,
      failedTransaction.amount,
      failedTransaction.type,
      failedTransaction.booking,
      failedTransaction.metadata
    );

    if (result.success) {
      // Update failed transaction
      failedTransaction.retryCount += 1;
      await failedTransaction.save();
    }

    return result;
  } catch (error) {
    console.error('Retry failed credit error:', error);
    return {
      success: false,
      error: error.message
    };
  }
};

/**
 * Get vendor wallet balance
 * @param {String} vendorId - Vendor ID
 * @returns {Object} - Wallet balance info
 */
const getVendorWalletBalance = async (vendorId) => {
  try {
    const vendor = await Vendor.findById(vendorId).select('paymentCollection');
    if (!vendor) {
      throw new Error('Vendor not found');
    }

    const creditTypes = ['TRAVEL_CHARGES', 'SITE_VISIT', 'REPORT_UPLOAD', 'FINAL_SETTLEMENT_REWARD', 'ADMIN_CREDIT'];
    const debitTypes = ['TRAVEL_CHARGES_REVERSAL', 'PLATFORM_FEE_DEDUCTION', 'WITHDRAWAL_PROCESSED', 'FINAL_SETTLEMENT_PENALTY', 'ADMIN_DEBIT'];

    // Calculate total credited from all credit transactions
    const totalCreditedResult = await WalletTransaction.aggregate([
      {
        $match: {
          vendor: vendor._id,
          type: { $in: creditTypes },
          status: 'SUCCESS',
          amount: { $gt: 0 }
        }
      },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    // Calculate total deducted from all debit transactions
    const totalDeductedResult = await WalletTransaction.aggregate([
      {
        $match: {
          vendor: vendor._id,
          type: { $in: debitTypes },
          status: 'SUCCESS'
        }
      },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    // Calculate this month earnings (credits only) BEFORE discrepancy check to avoid TDZ ReferenceError
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const VendorBankDetails = require('../models/VendorBankDetails');
    const [thisMonthEarnings, withdrawalRequests, bankDetails] = await Promise.all([
      WalletTransaction.aggregate([
        {
          $match: {
            vendor: vendor._id,
            type: { $in: creditTypes },
            status: 'SUCCESS',
            amount: { $gt: 0 },
            createdAt: { $gte: startOfMonth }
          }
        },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      VendorWithdrawalRequest.find({ vendor: vendorId })
        .sort({ requestedAt: -1 })
        .lean(),
      VendorBankDetails.findOne({ vendor: vendorId, isActive: { $ne: false } }).lean()
    ]);

    // Use vendor's walletBalance field directly (most accurate)
    // This is updated in real-time when transactions occur
    let walletBalance = vendor.paymentCollection.walletBalance || 0;

    // Calculate totals from transactions for display purposes
    const credits = totalCreditedResult.length > 0 ? totalCreditedResult[0].total : 0;
    const debits = totalDeductedResult.length > 0 ? Math.abs(totalDeductedResult[0].total) : 0;

    // Ensure vendor's walletBalance is in sync with transactions
    const calculatedBalance = credits - debits;
    if (Math.abs(walletBalance - calculatedBalance) > 0.01) {
      vendor.paymentCollection.walletBalance = Math.max(0, calculatedBalance);
      await vendor.save();
      walletBalance = vendor.paymentCollection.walletBalance;
    }

    return {
      walletBalance,
      totalCredited: credits,
      totalDeducted: debits,
      thisMonthEarnings: thisMonthEarnings.length > 0 ? thisMonthEarnings[0].total : 0,
      withdrawalRequests,
      bankDetails: bankDetails || null
    };
  } catch (error) {
    console.error('Get vendor wallet balance error:', error);
    throw error;
  }
};

/**
 * Create withdrawal request
 * @param {String} vendorId - Vendor ID
 * @param {Number} amount - Withdrawal amount
 * @returns {Object} - Request result
 */
const createWithdrawalRequest = async (vendorId, amount) => {
  try {
    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      throw new Error('Vendor not found');
    }

    const walletBalance = vendor.paymentCollection.walletBalance || 0;
    if (amount > walletBalance) {
      throw new Error('Insufficient wallet balance');
    }

    if (amount < 1000) {
      throw new Error('Minimum withdrawal amount is ₹1,000');
    }

    // Auto-assign to available Finance Admin using Least-Active-Load engine
    const { autoAssignRequest } = require('./workloadDistributionService');
    const assignment = await autoAssignRequest({
      department: 'FINANCE',
      statusAtAssignment: 'PENDING',
      notes: 'Auto-assigned vendor wallet withdrawal request'
    });

    // Create withdrawal request in separate collection
    const withdrawalRequest = await VendorWithdrawalRequest.create({
      vendor: vendorId,
      amount,
      status: 'PENDING',
      requestedAt: new Date(),
      assignedTo: assignment.assignedTo || null,
      assignmentHistory: assignment.auditRecord ? [assignment.auditRecord] : []
    });

    // Create transaction record
    await WalletTransaction.create({
      vendor: vendorId,
      type: 'WITHDRAWAL_REQUEST',
      amount: -amount, // Negative for withdrawal
      balanceBefore: walletBalance,
      balanceAfter: walletBalance, // Balance doesn't change until approved
      status: 'PENDING',
      description: `Withdrawal request of ₹${amount}`,
      metadata: {
        withdrawalRequestId: withdrawalRequest._id
      }
    });

    // Notify active Finance Admins and Super Admins
    try {
      const admins = await Admin.find({
        isActive: true,
        $or: [
          { role: 'SUPER_ADMIN' },
          { role: 'ADMIN' },
          { role: 'FINANCE_ADMIN' },
          { permissions: { $in: ['finance', 'payments', 'all'] } }
        ]
      }).select('_id');

      const vendorName = vendor.name || vendor.businessName || 'Expert Partner';
      for (const admin of admins) {
        await sendNotification({
          recipient: admin._id,
          recipientModel: 'Admin',
          type: 'WITHDRAWAL_REQUEST',
          title: 'New Expert Withdrawal Request',
          message: `Expert ${vendorName} has requested a wallet withdrawal of ₹${Number(amount || 0).toLocaleString('en-IN')}`,
          relatedEntity: {
            entityType: 'VendorWithdrawalRequest',
            entityId: withdrawalRequest._id
          },
          actionUrl: '/admin/withdrawals',
          metadata: {
            link: '/admin/withdrawals',
            amount,
            vendorId: vendor._id.toString(),
            withdrawalRequestId: withdrawalRequest._id.toString()
          }
        });
      }
    } catch (notifErr) {
      console.error('Error sending vendor withdrawal notification to admins:', notifErr);
    }

    return {
      success: true,
      withdrawalRequest
    };
  } catch (error) {
    console.error('Create withdrawal request error:', error);
    throw error;
  }
};

/**
 * Process withdrawal request (approve/reject/process)
 * @param {String} vendorId - Vendor ID
 * @param {String} requestId - Withdrawal request ID
 * @param {String} action - Action: 'APPROVE', 'REJECT', 'PROCESS'
 * @param {String} adminId - Admin ID
 * @param {Object} data - Additional data (razorpayPayoutId, notes, rejectionReason)
 * @returns {Object} - Process result
 */
const processWithdrawalRequest = async (vendorId, requestId, action, adminId, data = {}) => {
  const session = await Vendor.startSession();
  session.startTransaction();

  try {
    const vendor = await Vendor.findById(vendorId).session(session);
    if (!vendor) {
      throw new Error('Vendor not found');
    }

    // Find withdrawal request in separate collection
    const withdrawalRequest = await VendorWithdrawalRequest.findOne({
      _id: requestId,
      vendor: vendorId
    }).session(session);

    if (!withdrawalRequest) {
      throw new Error('Withdrawal request not found');
    }

    if (action === 'APPROVE') {
      if (withdrawalRequest.status !== 'PENDING') {
        throw new Error('Only pending requests can be approved');
      }
      withdrawalRequest.status = 'APPROVED';
      withdrawalRequest.processedBy = adminId;
      withdrawalRequest.notes = data.notes || '';
      await withdrawalRequest.save({ session });
    } else if (action === 'REJECT') {
      if (withdrawalRequest.status !== 'PENDING' && withdrawalRequest.status !== 'APPROVED') {
        throw new Error('Request cannot be rejected');
      }
      withdrawalRequest.status = 'REJECTED';
      withdrawalRequest.processedBy = adminId;
      withdrawalRequest.rejectionReason = data.rejectionReason || 'No reason provided';
      withdrawalRequest.processedAt = new Date();
      await withdrawalRequest.save({ session });

      // Update pending withdrawal transaction to FAILED
      await WalletTransaction.updateMany(
        {
          vendor: vendorId,
          'metadata.withdrawalRequestId': withdrawalRequest._id,
          status: 'PENDING'
        },
        {
          $set: {
            status: 'FAILED',
            errorMessage: data.rejectionReason || 'Withdrawal request rejected by admin'
          }
        },
        { session }
      );
    } else if (action === 'PROCESS') {
      if (withdrawalRequest.status !== 'APPROVED') {
        throw new Error('Only approved requests can be processed');
      }
      const walletBalance = vendor.paymentCollection.walletBalance || 0;
      if (withdrawalRequest.amount > walletBalance) {
        throw new Error('Insufficient wallet balance');
      }

      // Deduct from wallet
      vendor.paymentCollection.walletBalance = walletBalance - withdrawalRequest.amount;
      
      // Update withdrawal request
      withdrawalRequest.status = 'PROCESSED';
      withdrawalRequest.processedBy = adminId;
      withdrawalRequest.transactionId = data.transactionId || data.razorpayPayoutId || '';
      withdrawalRequest.razorpayPayoutId = data.razorpayPayoutId || data.transactionId || ''; // Keep for backward compatibility
      withdrawalRequest.paymentMethod = data.paymentMethod || null;
      withdrawalRequest.paymentDate = data.paymentDate || new Date();
      withdrawalRequest.notes = data.notes || '';
      withdrawalRequest.processedAt = new Date();
      await withdrawalRequest.save({ session });

      // Create transaction record
      const paymentMethodLabel = data.paymentMethod || 'Razorpay';
      await WalletTransaction.create([{
        vendor: vendorId,
        type: 'WITHDRAWAL_PROCESSED',
        amount: -withdrawalRequest.amount,
        balanceBefore: walletBalance,
        balanceAfter: walletBalance - withdrawalRequest.amount,
        status: 'SUCCESS',
        description: `Withdrawal processed via ${paymentMethodLabel}${data.transactionId ? ` (Transaction ID: ${data.transactionId})` : ''}`,
        metadata: {
          withdrawalRequestId: requestId,
          transactionId: data.transactionId || data.razorpayPayoutId,
          paymentMethod: data.paymentMethod,
          paymentDate: data.paymentDate
        }
      }], { session });
    }

    await vendor.save({ session });
    await session.commitTransaction();

    // Decrement assigned Finance Admin active workload
    if (['REJECT', 'PROCESS'].includes(action) && withdrawalRequest.assignedTo) {
      const { decrementActiveWorkload } = require('./workloadDistributionService');
      await decrementActiveWorkload(withdrawalRequest.assignedTo);
    }

    // Send notifications and emit real-time socket events to vendor
    try {
      const { sendNotification } = require('./notificationService');
      const { getIO } = require('../sockets');
      const formattedAmount = (withdrawalRequest.amount || 0).toLocaleString('en-IN');
      const strVendorId = vendorId.toString();

      let notifType = null;
      let notifTitle = '';
      let notifMessage = '';

      if (action === 'REJECT') {
        notifType = 'WITHDRAWAL_REJECTED';
        notifTitle = 'Withdrawal Request Rejected';
        notifMessage = `Your withdrawal request of ₹${formattedAmount} was rejected. Reason: ${withdrawalRequest.rejectionReason || 'No reason provided'}`;
      } else if (action === 'APPROVE') {
        notifType = 'WITHDRAWAL_APPROVED';
        notifTitle = 'Withdrawal Request Approved';
        notifMessage = `Your withdrawal request of ₹${formattedAmount} has been approved and is queued for payout disbursal.`;
      } else if (action === 'PROCESS') {
        notifType = 'WITHDRAWAL_PROCESSED';
        notifTitle = 'Withdrawal Payout Processed';
        const method = withdrawalRequest.paymentMethod || 'bank transfer';
        const refStr = withdrawalRequest.transactionId ? ` (Ref: ${withdrawalRequest.transactionId})` : '';
        notifMessage = `Your withdrawal request of ₹${formattedAmount} has been settled via ${method}${refStr}.`;
      }

      if (notifType) {
        await sendNotification({
          recipient: vendorId,
          recipientModel: 'Vendor',
          type: notifType,
          title: notifTitle,
          message: notifMessage,
          relatedEntity: {
            entityType: 'VendorWithdrawalRequest',
            entityId: withdrawalRequest._id
          },
          metadata: {
            link: '/vendor/wallet',
            amount: withdrawalRequest.amount,
            status: withdrawalRequest.status,
            rejectionReason: withdrawalRequest.rejectionReason,
            transactionId: withdrawalRequest.transactionId,
            requestId: withdrawalRequest._id.toString()
          }
        });
      }

      // Direct socket emit for real-time wallet UI refresh without manual reload
      const io = typeof getIO === 'function' ? getIO() : null;
      if (io) {
        const updatePayload = {
          type: notifType || `WITHDRAWAL_${action}`,
          status: withdrawalRequest.status,
          requestId: withdrawalRequest._id.toString(),
          amount: withdrawalRequest.amount,
          rejectionReason: withdrawalRequest.rejectionReason,
          transactionId: withdrawalRequest.transactionId,
          timestamp: new Date().toISOString()
        };
        io.to(`vendor:${strVendorId}`).emit('wallet_updated', updatePayload);
        io.to(strVendorId).emit('wallet_updated', updatePayload);
        io.to(`vendor:${strVendorId}`).emit('withdrawal_updated', updatePayload);
        io.to(strVendorId).emit('withdrawal_updated', updatePayload);
      }
    } catch (notifErr) {
      console.error('Failed to dispatch vendor withdrawal notification/socket:', notifErr);
    }

    return {
      success: true,
      withdrawalRequest
    };
  } catch (error) {
    await session.abortTransaction();
    console.error('Process withdrawal request error:', error);
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Admin manual wallet adjustment — credit or debit a vendor wallet.
 * Requires a predefined reason code and mandatory notes for full audit trail.
 *
 * @param {String}  vendorId  - Target vendor ID
 * @param {String}  adminId   - Admin performing the action
 * @param {'CREDIT'|'DEBIT'} action - Direction of the adjustment
 * @param {Number}  amount    - Positive amount (always)
 * @param {String}  reason    - Predefined reason code
 * @param {String}  notes     - Mandatory human-readable explanation
 * @returns {Object} - { success, transaction, balanceBefore, balanceAfter }
 */
const adminAdjustVendorWallet = async (vendorId, adminId, action, amount, reason, notes) => {
  const ALLOWED_REASONS = [
    'DISPUTE_REFUND',
    'FRAUD_PENALTY',
    'CORRECTION',
    'GOODWILL_CREDIT',
    'BOREWELL_PENALTY',
    'BOREWELL_REWARD',
    'OTHER'
  ];

  if (!['CREDIT', 'DEBIT'].includes(action)) {
    return { success: false, error: 'Invalid action. Must be CREDIT or DEBIT.' };
  }
  if (!amount || amount <= 0) {
    return { success: false, error: 'Amount must be a positive number.' };
  }
  if (!ALLOWED_REASONS.includes(reason)) {
    return { success: false, error: `Invalid reason. Allowed: ${ALLOWED_REASONS.join(', ')}` };
  }
  if (!notes || notes.trim().length < 10) {
    return { success: false, error: 'Notes are required and must be at least 10 characters.' };
  }

  const session = await Vendor.startSession();
  session.startTransaction();

  try {
    const vendor = await Vendor.findById(vendorId).session(session);
    if (!vendor) throw new Error('Vendor not found');

    const balanceBefore = vendor.paymentCollection.walletBalance || 0;

    if (action === 'DEBIT' && balanceBefore < amount) {
      await session.abortTransaction();
      session.endSession();
      return { success: false, error: `Insufficient wallet balance. Current: ₹${balanceBefore.toFixed(2)}` };
    }

    const balanceAfter = action === 'CREDIT' ? balanceBefore + amount : balanceBefore - amount;

    vendor.paymentCollection.walletBalance = balanceAfter;
    if (action === 'CREDIT') {
      vendor.paymentCollection.totalCredited = (vendor.paymentCollection.totalCredited || 0) + amount;
    }
    await vendor.save({ session, validateModifiedOnly: true });

    const txType = action === 'CREDIT' ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT';
    const transaction = await WalletTransaction.create([{
      vendor: vendorId,
      booking: null,
      type: txType,
      amount: action === 'CREDIT' ? amount : -amount,
      balanceBefore,
      balanceAfter,
      status: 'SUCCESS',
      description: `[Admin ${action}] ${reason} — ${notes.trim()}`,
      metadata: { adminId: adminId?.toString(), action, reason, notes: notes.trim() }
    }], { session });

    await session.commitTransaction();

    // Notify vendor
    try {
      const { sendNotification } = require('./notificationService');
      const { getIO } = require('../sockets');
      let io = null;
      try { io = getIO(); } catch (_) {}

      const reasonLabel = {
        DISPUTE_REFUND: 'Dispute Refund', FRAUD_PENALTY: 'Fraud Penalty',
        CORRECTION: 'Account Correction', GOODWILL_CREDIT: 'Goodwill Credit',
        BOREWELL_PENALTY: 'Borewell Penalty', BOREWELL_REWARD: 'Borewell Reward', OTHER: 'Admin Adjustment'
      }[reason] || reason;

      await sendNotification({
        recipient: vendorId,
        recipientModel: 'Vendor',
        type: action === 'CREDIT' ? 'WALLET_CREDITED' : 'WALLET_DEBITED',
        title: action === 'CREDIT' ? 'Wallet Credited 💰' : 'Wallet Adjusted',
        message: `${action === 'CREDIT' ? '+' : '-'}₹${amount.toFixed(2)} ${action === 'CREDIT' ? 'credited to' : 'debited from'} your wallet. Reason: ${reasonLabel}. Note: ${notes.trim()}`,
        relatedEntity: { entityType: 'WalletTransaction', entityId: transaction[0]._id },
        metadata: { amount, action, reason, balanceBefore, balanceAfter }
      }, io);
    } catch (notifErr) {
      console.error('[adminAdjustVendorWallet] Notification error:', notifErr);
    }

    return { success: true, transaction: transaction[0], balanceBefore, balanceAfter };
  } catch (error) {
    await session.abortTransaction();
    console.error('[adminAdjustVendorWallet] Error:', error);
    return { success: false, error: error.message };
  } finally {
    session.endSession();
  }
};

module.exports = {
  calculateVendorPayment,
  creditToVendorWallet,
  deductPlatformFee,
  debitFromVendorWallet,
  getExpertTravelAllowance,
  getTravelHeld,
  creditTravelAllowance,
  reverseTravelAllowance,
  retryFailedCredit,
  getVendorWalletBalance,
  createWithdrawalRequest,
  processWithdrawalRequest,
  adminAdjustVendorWallet
};

