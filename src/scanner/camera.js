/**
 * Rear camera access via getUserMedia.
 *
 * @module scanner/camera
 */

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
    this.#stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS);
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
