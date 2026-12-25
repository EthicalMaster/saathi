export interface VadConfig {
  /** RMS amplitude threshold (0..1) above which audio counts as candidate speech */
  threshold: number;
  /** Consecutive milliseconds of silence after speech to trigger end-of-speech */
  silenceMs: number;
  /** Minimum speech duration before accepting end-of-speech */
  minSpeechMs: number;
  /** Minimum sustained voice-like attack duration (ms) to reject short keyboard clacks */
  minAttackMs?: number;
  /** Maximum zero-crossing rate (0..1) allowed for voiced speech (high ZCR = click/hiss) */
  maxSpeechZcr?: number;
  /** Minimum zero-crossing rate (0..1) allowed when energy is borderline (low ZCR = thump/hum) */
  minSpeechZcr?: number;
}

export interface VadEvent {
  type: 'speech_start' | 'speech_end' | 'barge_in' | 'silence';
  rms: number;
  zcr: number;
  speechDurationMs: number;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Zero-crossing rate in [0, 1]. Voiced speech typically sits around ~0.02..0.32;
 * broadband keyboard clacks/clicks and hiss spike above ~0.42.
 */
export function computeZeroCrossingRate(samples: Float32Array): number {
  if (samples.length < 2) return 0;
  let crossings = 0;
  let prev = samples[0] ?? 0;
  for (let i = 1; i < samples.length; i++) {
    const cur = samples[i] ?? 0;
    if ((prev >= 0 && cur < 0) || (prev < 0 && cur >= 0)) crossings += 1;
    prev = cur;
  }
  return crossings / (samples.length - 1);
}

export function isSpeechLikeFrame(
  rms: number,
  zcr: number,
  threshold: number,
  maxSpeechZcr = 0.42,
  minSpeechZcr = 0.012,
): boolean {
  if (rms < threshold) return false;
  if (zcr > maxSpeechZcr) return false; // Reject high-frequency click/clack/hiss transients
  if (rms < threshold * 1.8 && zcr < minSpeechZcr) return false; // Reject low-freq desk thump/hum
  return true;
}

/**
 * Transient-rejecting VAD combining RMS energy, zero-crossing rate, sustained attack gating,
 * end-of-speech hang time, and barge-in signaling.
 */
export class EnergyVad {
  private speaking = false;
  private attackMs = 0;
  private speechMs = 0;
  private silenceMs = 0;

  constructor(private readonly config: VadConfig) {}

  processFrame(samples: Float32Array, frameDurationMs: number, assistantSpeaking = false): VadEvent {
    const rms = computeRms(samples);
    const zcr = computeZeroCrossingRate(samples);
    const speechLike = isSpeechLikeFrame(
      rms,
      zcr,
      this.config.threshold,
      this.config.maxSpeechZcr ?? 0.42,
      this.config.minSpeechZcr ?? 0.012,
    );
    const minAttack = this.config.minAttackMs ?? 120;

    if (speechLike) {
      this.silenceMs = 0;
      if (!this.speaking) {
        this.attackMs += frameDurationMs;
        if (this.attackMs >= minAttack) {
          this.speaking = true;
          this.speechMs = this.attackMs;
          this.attackMs = 0;
          return {
            type: assistantSpeaking ? 'barge_in' : 'speech_start',
            rms,
            zcr,
            speechDurationMs: this.speechMs,
          };
        }
        return { type: 'silence', rms, zcr, speechDurationMs: 0 };
      }
      this.speechMs += frameDurationMs;
      return { type: 'speech_start', rms, zcr, speechDurationMs: this.speechMs };
    }

    // Decay transient attack quickly when a single click stops
    this.attackMs = 0;
    if (this.speaking) {
      this.silenceMs += frameDurationMs;
      this.speechMs += frameDurationMs;
      if (this.silenceMs >= this.config.silenceMs && this.speechMs >= this.config.minSpeechMs) {
        const total = this.speechMs;
        this.reset();
        return { type: 'speech_end', rms, zcr, speechDurationMs: total };
      }
    }

    return { type: 'silence', rms, zcr, speechDurationMs: this.speechMs };
  }

  reset(): void {
    this.speaking = false;
    this.attackMs = 0;
    this.speechMs = 0;
    this.silenceMs = 0;
  }
}
