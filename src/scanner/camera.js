/**
 * Rear camera access via getUserMedia.
 *
 * @module scanner/camera
 */

/**
 * Errors that occur when the camera was released a moment ago and the
 * device has not finished closing yet (seen on Android when reopening quickly).
 */
const TRANSIENT_ERRORS = new Set(['NotReadableError', 'NotFoundError', 'AbortError']);
const RETRY_DELAYS_MS = [300, 800];

/** @type {MediaStreamConstraints} */
const CONSTRAINTS = {
  audio: false,
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  },
};

export class Camera {
  #video;
  /** @type {MediaStream | null} */
  #stream = null;

  /** @param {HTMLVideoElement} video Element the camera feed is rendered into. */
  constructor(video) {
    this.#video = video;
  }

  get isRunning() {
    return this.#stream !== null;
  }

  /**
   * Starts the camera; no-op if it is already running.
   *
   * @throws {DOMException} `NotAllowedError` if permission was denied,
   *   `NotFoundError` if there is no camera, `NotReadableError` if it is in use.
   */
  async start() {
    if (this.#stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new DOMException('Camera API unavailable', 'NotSupportedError');
    }
    this.#stream = await openWithRetry();
    this.#video.srcObject = this.#stream;
    await this.#video.play();
  }

  /** Releases the camera so the indicator light turns off. */
  stop() {
    this.#stream?.getTracks().forEach((track) => track.stop());
    this.#stream = null;
    this.#video.srcObject = null;
  }
}

/** @returns {Promise<MediaStream>} */
async function openWithRetry() {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await navigator.mediaDevices.getUserMedia(CONSTRAINTS);
    } catch (error) {
      if (!(error instanceof DOMException && TRANSIENT_ERRORS.has(error.name))) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return navigator.mediaDevices.getUserMedia(CONSTRAINTS);
}
