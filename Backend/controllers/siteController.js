const LandingPost = require('../models/LandingPost');
const SiteReview = require('../models/SiteReview');
const SiteStat = require('../models/SiteStat');
const Vendor = require('../models/Vendor');
const { uploadToCloudinary } = require('../services/cloudinaryService');

const VISITORS = 'landing_visitors';
const POST_FIELDS = ['category', 'title', 'body', 'imageUrl', 'linkUrl', 'isActive'];

const fail = (res, error, message) => {
  const invalid = error?.name === 'ValidationError' || error?.name === 'CastError';
  if (!invalid) console.error(`${message}:`, error);
  return res.status(invalid ? 400 : 500).json({ success: false, message: invalid ? error.message : message });
};

// ── Public ──
const getSiteContent = async (req, res) => {
  try {
    const [posts, reviews, stat] = await Promise.all([
      LandingPost.find({ isActive: true }).sort({ createdAt: -1 }).limit(30).lean(),
      SiteReview.find({ isApproved: true }).sort({ createdAt: -1 }).limit(12).select('name role place rating text').lean(),
      SiteStat.findOne({ key: VISITORS }).lean()
    ]);
    res.json({ success: true, data: { posts, reviews, visitors: stat?.count || 0 } });
  } catch (error) {
    fail(res, error, 'Failed to load site content');
  }
};

// The browser calls this once per visitor (it remembers that it was counted)
const countVisit = async (req, res) => {
  try {
    const stat = await SiteStat.findOneAndUpdate({ key: VISITORS }, { $inc: { count: 1 } }, { new: true, upsert: true });
    res.json({ success: true, data: { visitors: stat.count } });
  } catch (error) {
    fail(res, error, 'Failed to count visit');
  }
};

const submitReview = async (req, res) => {
  try {
    const { name, role, place, rating, text } = req.body;
    await SiteReview.create({ name, role, place, rating, text });
    res.status(201).json({ success: true, message: 'Thank you. Your review will appear after approval.' });
  } catch (error) {
    fail(res, error, 'Failed to submit review');
  }
};

// ── Admin ──
const listAll = async (req, res) => {
  try {
    const [posts, reviews] = await Promise.all([
      LandingPost.find().sort({ createdAt: -1 }).lean(),
      SiteReview.find().sort({ createdAt: -1 }).limit(500).lean()
    ]);
    res.json({ success: true, data: { posts, reviews } });
  } catch (error) {
    fail(res, error, 'Failed to load site content');
  }
};

const savePost = async (req, res) => {
  try {
    const post = req.params.id ? await LandingPost.findById(req.params.id) : new LandingPost();
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    POST_FIELDS.forEach((field) => {
      if (req.body[field] !== undefined) post[field] = req.body[field];
    });
    await post.save();
    res.json({ success: true, data: { post } });
  } catch (error) {
    fail(res, error, 'Failed to save post');
  }
};

const deletePost = async (req, res) => {
  try {
    await LandingPost.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete post');
  }
};

const setReviewApproval = async (req, res) => {
  try {
    await SiteReview.findByIdAndUpdate(req.params.id, { $set: { isApproved: req.body.isApproved === true } });
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to update review');
  }
};

// Fills the "Expert welcome" dropdown: only what a public profile already shows
const listExperts = async (req, res) => {
  try {
    const experts = await Vendor.find({ verificationStatus: { $in: ['ACTIVATED', 'APPROVED'] }, isActive: true })
      .sort({ createdAt: -1 }).limit(200).select('name designation address.city profilePicture').lean();
    res.json({ success: true, data: { experts } });
  } catch (error) {
    fail(res, error, 'Failed to load experts');
  }
};

const uploadImage = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Choose a JPG, PNG or WebP image up to 5 MB' });
    const result = await uploadToCloudinary(req.file.buffer, 'landing-news');
    res.json({ success: true, data: { url: result.secure_url } });
  } catch (error) {
    fail(res, error, 'Failed to upload image');
  }
};

const deleteReview = async (req, res) => {
  try {
    await SiteReview.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete review');
  }
};

module.exports = { getSiteContent, countVisit, submitReview, listAll, listExperts, uploadImage, savePost, deletePost, setReviewApproval, deleteReview };
