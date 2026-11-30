/**
 * Continuous QR code detection on a video element using the native
 * BarcodeDetector API (available in Chrome on Android).
 *
 * @module scanner/qr-scanner
 */

/**
 * @typedef {object} DetectedBarcode
 * @property {string} rawValue
 */

/**
 * @typedef {object} BarcodeDetectorLike
 * @property {(source: CanvasImageSource) => Promise<DetectedBarcode[]>} detect
 */

/**
 * Checks whether this browser can detect QR codes natively.
 *
 * @returns {Promise<boolean>}
 */
export async function isQrDetectionSupported() {
  const Detector = /** @type {any} */ (globalThis).BarcodeDetector;
  if (!Detector) return false;
  try {
    const formats = await Detector.getSupportedFormats();
    return formats.includes('qr_code');
  } catch {
    return false;
  }
}

export class QrScanner {
  #video;
  #intervalMs;
  /** @type {BarcodeDetectorLike | null} */
  #detector = null;
  /** @type {((payload: string) => void) | null} */
  #onDetect = null;
  #paused = false;
  #frameHandle = 0;
  #lastAttemptAt = 0;
  #detecting = false;

  /**
   * @param {object} options
   * @param {HTMLVideoElement} options.video Source of the frames.
   * @param {number} options.intervalMs Minimum time between two detection runs.
   */
  constructor({ video, intervalMs }) {
    this.#video = video;
    this.#intervalMs = intervalMs;
  }

  /**
   * @throws {DOMException} `NotSupportedError` if QR detection is unavailable.
   */
  async ensureSupported() {
    if (!(await isQrDetectionSupported())) {
      throw new DOMException('BarcodeDetector with qr_code unavailable', 'NotSupportedError');
    }
  }

  /**
   * Starts the detection loop. Call {@link ensureSupported} first.
   *
   * @param {(payload: string) => void} onDetect Called with the raw text of every QR code seen.
   */
  start(onDetect) {
    this.stop();
    const Detector = /** @type {any} */ (globalThis).BarcodeDetector;
    this.#detector ??= new Detector({ formats: ['qr_code'] });
    this.#onDetect = onDetect;
    this.#paused = false;
    this.#scheduleNextFrame();
  }

  stop() {
    cancelAnimationFrame(this.#frameHandle);
    this.#frameHandle = 0;
    this.#onDetect = null;
  }

  /** Temporarily ignore frames, e.g. while a scan is being handled. */
  pause() {
    this.#paused = true;
  }

  resume() {
    this.#paused = false;
  }

  #scheduleNextFrame() {
    this.#frameHandle = requestAnimationFrame((time) => this.#onFrame(time));
  }

  /** @param {number} time */
  async #onFrame(time) {
    if (!this.#onDetect) return;
    this.#scheduleNextFrame();

    const due = time - this.#lastAttemptAt >= this.#intervalMs;
    const videoReady = this.#video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    if (this.#paused || this.#detecting || !due || !videoReady || !this.#detector) return;

    this.#lastAttemptAt = time;
    this.#detecting = true;
    try {
      const codes = await this.#detector.detect(this.#video);
      const payload = codes.find((code) => code.rawValue)?.rawValue;
      if (payload && !this.#paused) this.#onDetect?.(payload);
    } catch {
      // Transient: happens e.g. while the video resizes. The next frame retries.
    } finally {
      this.#detecting = false;
    }
  }
}
