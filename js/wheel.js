// Dynamic Aguinaldo Wheel logic and HiDPI Canvas renderer.
// The Grand Prize slice shrinks proportionally with the quiz score percentage,
// grows when follow-up bonus questions are answered right, shrinks further when
// someone has already won ₱1,000, displays the winner's name small but visible
// on the wheel, and always performs a full multi-turn spin.

const FULL_CIRCLE = Math.PI * 2;
const POINTER_ANGLE = -Math.PI / 2; // Top of the wheel (12 o'clock)
const GRAND_HARD_CAP = 27; // Max possible % even with 100% quiz + full bonus

/**
 * Computes normalized slice probabilities and angular spans summing to 100% / 2*PI.
 * @param {Array} prizeTiers
 * @param {number} scorePercent 0 to 100
 * @param {number} bonusWeight extra % from follow-up bonus questions
 * @param {string[]} grandWinners names of godchildren who already won ₱1,000
 * @param {number} claimedFactor multiplier applied per prior grand prize winner
 * @param {number} minAfterClaim floor % so the grand prize sliver remains visible
 */
export function computeSlices(
  prizeTiers,
  scorePercent,
  bonusWeight = 0,
  grandWinners = [],
  claimedFactor = 0.35,
  minAfterClaim = 0.5
) {
  const clampedScore = Math.max(0, Math.min(100, Number(scorePercent) || 0));
  const safeBonus = Math.max(0, Math.min(15, Number(bonusWeight) || 0));
  const winnerCount = Array.isArray(grandWinners) ? grandWinners.length : 0;
  const factor = Number(claimedFactor) > 0 && Number(claimedFactor) <= 1 ? Number(claimedFactor) : 0.35;
  const floor = Math.max(0.2, Number(minAfterClaim) || 0.5);

  const grandTier = prizeTiers.find((t) => t.isGrandPrize);
  const regularTiers = prizeTiers.filter((t) => !t.isGrandPrize);

  let grandWeight = 0;
  if (grandTier) {
    const minW = Number(grandTier.minWeight ?? 1);
    const maxW = Number(grandTier.maxWeight ?? 12);
    const baseGrand = minW + (maxW - minW) * (clampedScore / 100);
    grandWeight = Math.min(GRAND_HARD_CAP, baseGrand + safeBonus);
    if (winnerCount > 0) {
      grandWeight = Math.max(floor, grandWeight * Math.pow(factor, winnerCount));
    }
  }

  const remaining = Math.max(0, 100 - grandWeight);
  const totalBase = regularTiers.reduce((sum, t) => sum + Number(t.baseWeight || 1), 0);

  let cursor = 0;
  const slices = prizeTiers.map((tier) => {
    const weight = tier.isGrandPrize
      ? grandWeight
      : remaining * (Number(tier.baseWeight || 1) / (totalBase || 1));
    const sweep = (weight / 100) * FULL_CIRCLE;
    const startAngle = cursor;
    const endAngle = cursor + sweep;
    cursor = endAngle;

    return {
      ...tier,
      weight,
      startAngle,
      endAngle,
      midAngle: startAngle + sweep / 2
    };
  });

  if (slices.length > 0) {
    slices[slices.length - 1].endAngle = FULL_CIRCLE;
  }

  return slices;
}

function normalizeAngle(rad) {
  const mod = rad % FULL_CIRCLE;
  return mod < 0 ? mod + FULL_CIRCLE : mod;
}

function sliceAtPointer(slices, rotation) {
  const wheelLocalAngle = normalizeAngle(POINTER_ANGLE - rotation);
  for (const slice of slices) {
    if (wheelLocalAngle >= slice.startAngle && wheelLocalAngle < slice.endAngle) {
      return slice;
    }
  }
  return slices[slices.length - 1];
}

function formatWinnerBadge(winners) {
  if (!Array.isArray(winners) || winners.length === 0) return "";
  const first = String(winners[0] || "").trim();
  const shortName = first.length > 12 ? `${first.slice(0, 11)}.` : first;
  if (winners.length === 1) return `★ ${shortName}`;
  return `★ ${shortName} +${winners.length - 1}`;
}

export class AguinaldoWheel {
  constructor(canvas, prizeTiers, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.prizeTiers = prizeTiers;
    this.claimedFactor = options.claimedFactor ?? 0.35;
    this.minAfterClaim = options.minAfterClaim ?? 0.5;
    this.grandWinners = [];
    this.slices = computeSlices(prizeTiers, 0, 0, [], this.claimedFactor, this.minAfterClaim);
    this.rotation = 0;
    this.isSpinning = false;
    this.size = 340;

    this.resize();
  }

  setScore(scorePercent, bonusWeight = 0, grandWinners = []) {
    this.grandWinners = Array.isArray(grandWinners) ? grandWinners : [];
    this.slices = computeSlices(
      this.prizeTiers,
      scorePercent,
      bonusWeight,
      this.grandWinners,
      this.claimedFactor,
      this.minAfterClaim
    );
    this.draw();
    return this.slices;
  }

  resize() {
    const parentWidth = this.canvas.parentElement
      ? this.canvas.parentElement.clientWidth
      : 340;
    const cssSize = Math.max(240, Math.min(340, parentWidth || 340));
    const dpr = window.devicePixelRatio || 1;
    this.size = cssSize;
    this.canvas.width = Math.round(cssSize * dpr);
    this.canvas.height = Math.round(cssSize * dpr);
    this.canvas.style.width = `${cssSize}px`;
    this.canvas.style.height = `${cssSize}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  draw() {
    const ctx = this.ctx;
    const s = this.size;
    const cx = s / 2;
    const cy = s / 2;
    const outerRadius = s / 2 - 4;
    const rimThickness = 11;
    const wheelRadius = outerRadius - rimThickness;
    const winnerBadge = formatWinnerBadge(this.grandWinners);
    let drawWinnerOnRim = Boolean(winnerBadge);

    ctx.clearRect(0, 0, s, s);

    // Outer brass rim
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, FULL_CIRCLE);
    ctx.fillStyle = "#c58b2a";
    ctx.fill();

    // Inner dark ring shadow
    ctx.beginPath();
    ctx.arc(cx, cy, wheelRadius + 2, 0, FULL_CIRCLE);
    ctx.fillStyle = "#0d2b20";
    ctx.fill();

    // Draw slices rotated around center
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.rotation);

    for (const slice of this.slices) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, wheelRadius, slice.startAngle, slice.endAngle);
      ctx.closePath();
      ctx.fillStyle = slice.color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#fdf6e9";
      ctx.stroke();

      const sweep = slice.endAngle - slice.startAngle;
      ctx.save();
      ctx.rotate(slice.midAngle);
      ctx.fillStyle = slice.textColor || "#fdf6e9";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";

      const isTiny = sweep < 0.16;
      const isNarrow = sweep < 0.35;
      const fontSize = isTiny ? 10 : isNarrow ? 12 : Math.max(13, Math.round(s * 0.052));
      ctx.font = `800 ${fontSize}px Fraunces, Georgia, serif`;

      if (slice.isGrandPrize && winnerBadge && sweep >= 0.24) {
        // Slice is wide enough: draw amount and small winner name inside the golden slice
        ctx.fillText(slice.label, wheelRadius - 14, -7);
        ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = "#0d2b20";
        ctx.fillText(winnerBadge, wheelRadius - 14, 9);
        drawWinnerOnRim = false;
      } else if (isTiny) {
        ctx.fillText(slice.label, wheelRadius - 8, 0);
      } else {
        ctx.fillText(slice.label, wheelRadius - 14, 0);
      }
      ctx.restore();
    }

    // Perimeter pegs at slice boundaries
    for (const slice of this.slices) {
      const px = Math.cos(slice.startAngle) * (wheelRadius + rimThickness * 0.45);
      const py = Math.sin(slice.startAngle) * (wheelRadius + rimThickness * 0.45);
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, FULL_CIRCLE);
      ctx.fillStyle = "#fdf6e9";
      ctx.fill();
    }

    ctx.restore();

    // Center hub emblem
    const hubR = Math.round(s * 0.11);
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, FULL_CIRCLE);
    ctx.fillStyle = "#fdf6e9";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#c58b2a";
    ctx.stroke();

    // 8-point miniature parol star inside hub
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#b91c1c";
    ctx.beginPath();
    const spikes = 8;
    const rOuter = hubR * 0.56;
    const rInner = hubR * 0.24;
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 === 0 ? rOuter : rInner;
      const angle = (i * Math.PI) / spikes - Math.PI / 2;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Fallback when the ₱1,000 slice is too tiny to hold text cleanly:
    // render a small, crisp winner pill tucked at the bottom of the wheel.
    if (drawWinnerOnRim && winnerBadge) {
      const pillText = `₱1,000: ${winnerBadge}`;
      ctx.save();
      ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
      const textW = ctx.measureText(pillText).width;
      const pillW = Math.min(s - 40, textW + 16);
      const pillH = 18;
      const pillX = cx - pillW / 2;
      const pillY = s - pillH - 12;

      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(pillX, pillY, pillW, pillH, 9);
      } else {
        ctx.rect(pillX, pillY, pillW, pillH);
      }
      ctx.fillStyle = "#0d2b20";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#e0a93e";
      ctx.stroke();

      ctx.fillStyle = "#fdf6e9";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pillText, cx, pillY + pillH / 2 + 0.5);
      ctx.restore();
    }
  }

  pickWeightedSlice() {
    const rand = Math.random() * 100;
    let acc = 0;
    for (const slice of this.slices) {
      acc += slice.weight;
      if (rand <= acc) {
        return slice;
      }
    }
    return this.slices[this.slices.length - 1];
  }

  /**
   * Always performs a real multi-turn spin (6 to 8 full rotations over 5.2s)
   * with smooth easeOutQuint deceleration, then returns the exact slice sitting
   * under the top pointer.
   */
  spin({ onTick, onComplete }) {
    if (this.isSpinning) return;
    this.isSpinning = true;

    const chosen = this.pickWeightedSlice();
    const sweep = chosen.endAngle - chosen.startAngle;
    const margin = Math.min(sweep * 0.2, 0.08);
    const usableSweep = Math.max(0.002, sweep - margin * 2);
    const targetLocalAngle = chosen.startAngle + margin + Math.random() * usableSweep;

    const desiredMod = normalizeAngle(POINTER_ANGLE - targetLocalAngle);
    const currentMod = normalizeAngle(this.rotation);
    let deltaToTarget = desiredMod - currentMod;
    if (deltaToTarget < 0) deltaToTarget += FULL_CIRCLE;

    const fullTurns = 6 + Math.floor(Math.random() * 3); // 6, 7, or 8 full turns
    const extraSpins = fullTurns * FULL_CIRCLE;
    const startRotation = this.rotation;
    const totalDelta = extraSpins + deltaToTarget;
    const durationMs = 5200;
    const startTime = performance.now();

    let lastSliceId = sliceAtPointer(this.slices, this.rotation).id;

    const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);

    const frame = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = easeOutQuint(progress);
      this.rotation = startRotation + totalDelta * eased;
      this.draw();

      const currentSlice = sliceAtPointer(this.slices, this.rotation);
      if (currentSlice.id !== lastSliceId) {
        lastSliceId = currentSlice.id;
        if (typeof onTick === "function") onTick();
      }

      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        this.isSpinning = false;
        const landed = sliceAtPointer(this.slices, this.rotation);
        if (typeof onComplete === "function") onComplete(landed);
      }
    };

    requestAnimationFrame(frame);
  }
}
