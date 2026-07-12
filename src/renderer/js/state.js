import { api } from './api.js';

const progressListeners = new Set();
const thumbnailListeners = new Set();
let bridgeInitialized = false;

export function initProgressBridge() {
  if (bridgeInitialized) return;
  bridgeInitialized = true;
  api.onProgressUpdated((payload) => {
    progressListeners.forEach((cb) => cb(payload));
  });
  api.onThumbnailReady((payload) => {
    thumbnailListeners.forEach((cb) => cb(payload));
  });
}

// Returns an unsubscribe function. Views call this so they can apply a targeted DOM
// patch instead of a full re-render when playback progress changes.
export function subscribeProgress(callback) {
  progressListeners.add(callback);
  return () => progressListeners.delete(callback);
}

// Same idea for background-generated thumbnails popping in after the fact.
export function subscribeThumbnailReady(callback) {
  thumbnailListeners.add(callback);
  return () => thumbnailListeners.delete(callback);
}
