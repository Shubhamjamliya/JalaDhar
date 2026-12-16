const mongoose = require('mongoose');

module.exports = mongoose.model('SiteStat', new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 }
}));
