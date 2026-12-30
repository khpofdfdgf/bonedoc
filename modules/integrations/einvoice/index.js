// Danh sách adapter hóa đơn điện tử có sẵn. Nhà cung cấp chưa có ở đây (vd. MISA, custom) dùng luồng HTTP chung ở live.js.
const vnpt = require('./vnpt');
const viettel = require('./viettel');

const ADAPTERS = { vnpt, viettel };
const getAdapter = (provider) => ADAPTERS[provider] || null;
const presets = () => Object.fromEntries(Object.entries(ADAPTERS).map(([k, v]) => [k, v.preset]));

module.exports = { ADAPTERS, getAdapter, presets };
