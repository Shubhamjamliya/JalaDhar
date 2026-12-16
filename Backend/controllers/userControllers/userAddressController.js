const User = require('../../models/User');

const MAX_ADDRESSES = 10;

const getAddresses = async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('savedAddresses').lean();
    res.json({ success: true, data: { addresses: user?.savedAddresses || [] } });
  } catch (error) {
    console.error('Get addresses error:', error);
    res.status(500).json({ success: false, message: 'Failed to load addresses' });
  }
};

// The page sends the whole list, so add, edit, delete and set-default share one route
const saveAddresses = async (req, res) => {
  try {
    const { addresses } = req.body;
    if (!Array.isArray(addresses) || addresses.length > MAX_ADDRESSES) {
      return res.status(400).json({ success: false, message: `You can save up to ${MAX_ADDRESSES} addresses` });
    }
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    // Exactly one default whenever the list is not empty
    const chosen = Math.max(0, addresses.findIndex((a) => a?.isDefault));
    user.savedAddresses = addresses.map((a, i) => ({ ...a, isDefault: i === chosen }));
    await user.save({ validateModifiedOnly: true });
    res.json({ success: true, data: { addresses: user.savedAddresses } });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ success: false, message: 'Village, district, state are required; pincode must be 6 digits' });
    }
    console.error('Save addresses error:', error);
    res.status(500).json({ success: false, message: 'Failed to save address' });
  }
};

module.exports = { getAddresses, saveAddresses };
