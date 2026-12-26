/**
 * Convert Float32 PCM audio samples (-1..1) from any sample rate to 16 kHz Int16 LE mono bytes.
 */
export function downsampleFloat32ToInt16Pcm(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000,
): Int16Array {
  if (input.length === 0) return new Int16Array(0);
  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i] ?? 0;
      count += 1;
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0;
    out[offsetResult] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

/**
 * Check whether an utterance is an immediate stop/interrupt phrase (English/Hindi/Hinglish).
 */
export function isLiveInterruptPhrase(text: string): boolean {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '');
  if (!norm) return false;
  return /^(ruko|ruk\s*jao|ruk|stop|bas|bas\s*karo|chup|cancel|abort|band\s*karo|रोको|रुक\s*जाओ|रुको|बस\s*करो|बंद\s*करो)$/i.test(
    norm,
  );
}
