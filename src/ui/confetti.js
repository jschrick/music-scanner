/**
 * Lightweight confetti burst on a canvas. No dependencies; the animation
 * loop only runs while pieces are visible, and it is skipped entirely when
 * the user prefers reduced motion.
 *
 * @module ui/confetti
 */

const COLORS = ['#f2c46d', '#ffe3a3', '#ff8fab', '#c9a7ff', '#6ee7d8', '#ffffff'];
const GRAVITY = 0.12;
const DRAG = 0.992;

/**
 * @typedef {object} Piece
 * @property {number} x
 * @property {number} y
 * @property {number} vx
 * @property {number} vy
 * @property {number} size
 * @property {number} rotation
 * @property {number} spin
 * @property {string} color
 * @property {boolean} round
 */

export class Confetti {
  #canvas;
  #context;
  /** @type {Piece[]} */
  #pieces = [];
  #frame = 0;
  #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /** @param {HTMLCanvasElement} canvas Should cover the area the confetti falls through. */
  constructor(canvas) {
    this.#canvas = canvas;
    this.#context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  }

  /**
   * Fires a burst from the top centre of the canvas.
   *
   * @param {number} [count]
   */
  burst(count = 140) {
    if (this.#reducedMotion.matches) return;
    this.#resize();
    const { width } = this.#canvas;
    const scale = devicePixelRatio;
    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      const speed = (6 + Math.random() * 9) * scale;
      this.#pieces.push({
        x: width / 2 + (Math.random() - 0.5) * width * 0.3,
        y: this.#canvas.height * 0.45,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: (6 + Math.random() * 8) * scale,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.3,
        color: COLORS[i % COLORS.length],
        round: Math.random() < 0.3,
      });
    }
    if (!this.#frame) this.#frame = requestAnimationFrame(() => this.#tick());
  }

  /** Removes all pieces immediately. */
  clear() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#pieces = [];
    this.#context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }

  #resize() {
    const { clientWidth, clientHeight } = this.#canvas;
    this.#canvas.width = Math.round(clientWidth * devicePixelRatio);
    this.#canvas.height = Math.round(clientHeight * devicePixelRatio);
  }

  #tick() {
    const ctx = this.#context;
    const { width, height } = this.#canvas;
    ctx.clearRect(0, 0, width, height);

    for (const piece of this.#pieces) {
      piece.vx *= DRAG;
      piece.vy = piece.vy * DRAG + GRAVITY * devicePixelRatio;
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.rotation += piece.spin;

      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.rotation);
      ctx.fillStyle = piece.color;
      if (piece.round) {
        ctx.beginPath();
        ctx.arc(0, 0, piece.size / 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      }
      ctx.restore();
    }

    this.#pieces = this.#pieces.filter((piece) => piece.y < height + piece.size);
    this.#frame = this.#pieces.length ? requestAnimationFrame(() => this.#tick()) : 0;
  }
}
