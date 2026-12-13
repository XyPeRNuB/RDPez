'use strict';
// Shared WebRTC settings. STUN only tells each computer its own public address;
// no relay (TURN) is used, so nothing but the two computers ever carries the session.
window.RTC_CONFIG = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
  bundlePolicy: 'max-bundle',
};

// Wait until all of this side's addresses are known, so setup needs only one message each way.
window.gatherDone = (pc, ms = 4000) => new Promise((resolve) => {
  if (pc.iceGatheringState === 'complete') return resolve();
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', check); resolve(); }
  function check() { if (pc.iceGatheringState === 'complete') done(); }
  pc.addEventListener('icegatheringstatechange', check);
});

// The other computer's address on the path that won (for the Allow prompt / connected list).
window.remoteAddress = async (pc) => {
  try {
    const stats = await pc.getStats();
    let pair = null;
    stats.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId); });
    if (!pair) stats.forEach((r) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
    const rc = pair && stats.get(pair.remoteCandidateId);
    return rc ? (rc.address || rc.ip || '') : '';
  } catch { return ''; }
};

window.QUALITY = {
  sharp:    { maxBitrate: 12_000_000, maxFramerate: 30, scale: 1, hint: 'detail' },
  balanced: { maxBitrate: 5_000_000, maxFramerate: 30, scale: 1, hint: 'detail' },
  fast:     { maxBitrate: 1_500_000, maxFramerate: 24, scale: 1.5, hint: 'motion' },
};
