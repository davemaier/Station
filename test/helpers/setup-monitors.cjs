// Monitors as `hyprctl monitors all -j` reports them, with the fields Station reads.
// The desk: laptop panel, BenQ and LG. The beamer reports no serial.
const monitor = (name, extra = {}) => Object.assign({
  name, description: '', make: '', model: '', serial: '', disabled: false, mirrorOf: 'none',
  width: 1920, height: 1080, refreshRate: 60, x: 0, y: 0, scale: 1, transform: 0,
  availableModes: ['1920x1080@60.00Hz'], currentFormat: 'XRGB8888',
}, extra);
const laptop = (extra = {}) => monitor('eDP-1', Object.assign({ description: 'Lenovo Group Limited 0x40A9',
  make: 'Lenovo Group Limited', model: '0x40A9', refreshRate: 60.01, availableModes: ['1920x1080@60.01Hz'] }, extra));
const benq = (name = 'HDMI-A-1', extra = {}) => monitor(name, Object.assign({ description: 'BNQ BenQ EL2870U V8J01116SL0',
  make: 'BNQ', model: 'BenQ EL2870U', serial: 'V8J01116SL0', width: 3840, height: 2160, scale: 1.25,
  availableModes: ['3840x2160@60.00Hz', '3840x2160@30.00Hz', '1920x1080@60.00Hz'] }, extra));
const lg = (name = 'DP-2', extra = {}) => monitor(name, Object.assign({ description: 'LG Electronics LG HDR 4K 0x00040421',
  make: 'LG Electronics', model: 'LG HDR 4K', serial: '0x00040421', width: 3840, height: 2160, scale: 1.25,
  availableModes: ['3840x2160@60.00Hz', '1920x1080@60.00Hz'] }, extra));
const beamer = (name = 'DP-2', extra = {}) => monitor(name, Object.assign({ description: 'UNK Univ_HDMI_PCM',
  make: 'UNK', model: 'Univ_HDMI_PCM', serial: '', availableModes: ['1920x1080@60.00Hz', '1280x720@60.00Hz'] }, extra));
module.exports = { monitor, laptop, benq, lg, beamer };
