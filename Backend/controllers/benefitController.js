const BenefitOffer = require('../models/BenefitOffer');
const BenefitRequest = require('../models/BenefitRequest');
const Booking = require('../models/Booking');

const KIT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const KIT_TARGET_SURVEYS = 10;
const OFFER_FIELDS = ['type', 'title', 'description', 'code', 'amount', 'milestoneSurveys', 'validFrom', 'validTill', 'isActive'];

const fail = (res, error, message) => {
  const invalid = error?.name === 'ValidationError' || error?.name === 'CastError';
  if (!invalid) console.error(`${message}:`, error);
  return res.status(invalid ? 400 : 500).json({ success: false, message: invalid ? error.message : message });
};

// Every status from report upload onwards means the survey was done
const SURVEY_DONE = ['REPORT_UPLOADED', 'AWAITING_PAYMENT', 'PAYMENT_SUCCESS', 'PAID_FIRST', 'COMPLETED', 'BOREWELL_UPLOADED',
  'ADMIN_APPROVED', 'APPROVED', 'FINAL_SETTLEMENT', 'FINAL_SETTLEMENT_COMPLETE', 'SUCCESS', 'FAILED'];
const countCompletedSurveys = (vendorId) => Booking.countDocuments({ vendor: vendorId, status: { $in: SURVEY_DONE } });

// ── Expert ──
const getMyBenefits = async (req, res) => {
  try {
    const now = new Date();
    const [offers, requests, completedSurveys] = await Promise.all([
      BenefitOffer.find({ isActive: true, validFrom: { $lte: now }, validTill: { $gte: now } }).sort({ validTill: 1 }).lean(),
      BenefitRequest.find({ vendor: req.userId }).lean(),
      countCompletedSurveys(req.userId)
    ]);
    res.json({ success: true, data: { offers, requests, completedSurveys, kitTarget: KIT_TARGET_SURVEYS } });
  } catch (error) {
    fail(res, error, 'Failed to load rewards');
  }
};

// An expert claims a live offer. No money moves here: the admin approves and pays it.
const claimOffer = async (req, res) => {
  const now = new Date();
  const offer = await BenefitOffer.findOne({ _id: req.body.offerId, isActive: true, validFrom: { $lte: now }, validTill: { $gte: now } });
  if (!offer) return res.status(404).json({ success: false, message: 'This offer is no longer available' });
  if (offer.type === 'MILESTONE' && await countCompletedSurveys(req.userId) < offer.milestoneSurveys) {
    return res.status(403).json({ success: false, message: `Available after ${offer.milestoneSurveys} successful surveys` });
  }
  const type = `OFFER_${offer._id}`;
  const existing = await BenefitRequest.findOne({ vendor: req.userId, type });
  if (existing && existing.status !== 'REJECTED') {
    return res.status(409).json({ success: false, message: 'You have already claimed this offer' });
  }
  const request = await BenefitRequest.findOneAndUpdate(
    { vendor: req.userId, type },
    { $set: { details: { title: offer.title, amount: offer.amount }, status: 'REQUESTED', adminNote: '' } },
    { new: true, upsert: true, runValidators: true }
  );
  return res.json({ success: true, data: { request } });
};

const submitRequest = async (req, res) => {
  try {
    const type = String(req.body.type || '').toUpperCase();
    if (type === 'OFFER') return await claimOffer(req, res);
    let details;
    if (type === 'KIT') {
      if (!KIT_SIZES.includes(req.body.size)) {
        return res.status(400).json({ success: false, message: 'Please select a T-shirt size' });
      }
      details = { size: req.body.size };
    } else if (type === 'INSURANCE') {
      const nomineeName = String(req.body.nomineeName || '').trim();
      const nomineePhone = String(req.body.nomineePhone || '').replace(/\D/g, '').slice(-10);
      if (!nomineeName || nomineePhone.length !== 10) {
        return res.status(400).json({ success: false, message: 'Nominee name and a 10-digit phone number are required' });
      }
      details = { nomineeName, nomineePhone, nomineeRelation: String(req.body.nomineeRelation || 'Spouse') };
    } else {
      return res.status(400).json({ success: false, message: 'Unknown request type' });
    }

    if (await countCompletedSurveys(req.userId) < KIT_TARGET_SURVEYS) {
      return res.status(403).json({ success: false, message: `Available after ${KIT_TARGET_SURVEYS} successful surveys` });
    }

    const existing = await BenefitRequest.findOne({ vendor: req.userId, type });
    if (existing && ['APPROVED', 'COMPLETED'].includes(existing.status)) {
      return res.status(409).json({ success: false, message: 'This request is already approved and cannot be changed' });
    }
    const request = await BenefitRequest.findOneAndUpdate(
      { vendor: req.userId, type },
      { $set: { details, status: 'REQUESTED' } },
      { new: true, upsert: true, runValidators: true }
    );
    res.json({ success: true, data: { request } });
  } catch (error) {
    fail(res, error, 'Failed to submit request');
  }
};

// ── Admin ──
const listOffers = async (req, res) => {
  try {
    res.json({ success: true, data: { offers: await BenefitOffer.find().sort({ createdAt: -1 }).lean() } });
  } catch (error) {
    fail(res, error, 'Failed to load offers');
  }
};

const saveOffer = async (req, res) => {
  try {
    const offer = req.params.id ? await BenefitOffer.findById(req.params.id) : new BenefitOffer();
    if (!offer) return res.status(404).json({ success: false, message: 'Offer not found' });
    OFFER_FIELDS.forEach((field) => {
      if (req.body[field] !== undefined) offer[field] = req.body[field];
    });
    if (offer.validTill <= offer.validFrom) {
      return res.status(400).json({ success: false, message: 'End date must be after the start date' });
    }
    await offer.save();
    res.json({ success: true, data: { offer } });
  } catch (error) {
    fail(res, error, 'Failed to save offer');
  }
};

const deleteOffer = async (req, res) => {
  try {
    await BenefitOffer.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete offer');
  }
};

const listRequests = async (req, res) => {
  try {
    const requests = await BenefitRequest.find()
      .populate('vendor', 'name phone email expertId address')
      .sort({ updatedAt: -1 })
      .limit(500)
      .lean();
    res.json({ success: true, data: { requests } });
  } catch (error) {
    fail(res, error, 'Failed to load requests');
  }
};

const updateRequest = async (req, res) => {
  try {
    const request = await BenefitRequest.findByIdAndUpdate(
      req.params.id,
      { $set: { status: req.body.status, adminNote: req.body.adminNote || '' } },
      { new: true, runValidators: true }
    );
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });
    res.json({ success: true, data: { request } });
  } catch (error) {
    fail(res, error, 'Failed to update request');
  }
};

module.exports = { getMyBenefits, submitRequest, listOffers, saveOffer, deleteOffer, listRequests, updateRequest };
