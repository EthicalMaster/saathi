import { useEffect, useRef } from 'react';
import type { ZypApi } from '@shared/ipc';

/**
 * Convert raw bytes to base64 in 8KB chunks (avoids stack limits on long buffers).
 */
function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let bin = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...slice);
  }
  return btoa(bin);
}

function base64ToInt16(base64: string): Int16Array {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function downsampleToInt16Base64(
  input: Float32Array,
  inputRate: number,
  targetRate = 16000,
): string {
  let out: Int16Array;
  if (inputRate === targetRate) {
    out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
  } else {
    const ratio = inputRate / targetRate;
    const newLen = Math.max(1, Math.round(input.length / ratio));
    out = new Int16Array(newLen);
    let outIdx = 0;
    let inIdx = 0;
    while (outIdx < newLen) {
      const nextIn = Math.min(input.length, Math.round((outIdx + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let i = inIdx; i < nextIn; i++) {
        sum += input[i] ?? 0;
        count += 1;
      }
      const s = count > 0 ? Math.max(-1, Math.min(1, sum / count)) : 0;
      out[outIdx] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
      outIdx += 1;
      inIdx = nextIn;
    }
  }
  return uint8ToBase64(new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
}

/**
 * Hidden single audio host window (`#audio-host`).
 * Primary path: Gemini Live bidirectional PCM streaming (16 kHz Int16 LE mic in,
 * gapless 24 kHz Int16 LE playback out, instant barge-in / interrupt flush).
 * Quiet fallback: MediaRecorder -> Whisper STT + WAV TTS when Live is unavailable.
 */
export function AudioHost({ api }: { api: ZypApi }): JSX.Element {
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const partialTimerRef = useRef<number | null>(null);
  const legacySpeakingRef = useRef(false);
  const liveModeRef = useRef(false);
  const liveSpeechActiveRef = useRef(false);
  const liveEndSentRef = useRef(false);
  const peakRmsRef = useRef(0);
  const captureStartRef = useRef(0);
  const noiseFloorRef = useRef(0.006);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const liveSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const liveNextPlayTimeRef = useRef(0);
  const sessionIdRef = useRef(0);
  const discardSessionRef = useRef<number | null>(null);
  const speechSeenRef = useRef(false);
  const partialInFlightRef = useRef(false);
  const lastPartialBytesRef = useRef(0);
  const partialCountRef = useRef(0);

  useEffect(() => {
    const flushLivePlayback = () => {
      for (const src of liveSourcesRef.current) {
        try {
          src.onended = null;
          src.stop();
          src.disconnect();
        } catch {
          // Ignore already stopped nodes
        }
      }
      liveSourcesRef.current.clear();
      liveNextPlayTimeRef.current = 0;
      api.emitAudioLevel(0, 'tts');
    };

    const stopCaptureInternal = (discard = false) => {
      if (discard) {
        discardSessionRef.current = sessionIdRef.current;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (partialTimerRef.current !== null) {
        window.clearInterval(partialTimerRef.current);
        partialTimerRef.current = null;
      }
      if (liveModeRef.current && !discard && !liveEndSentRef.current && liveSpeechActiveRef.current) {
        liveEndSentRef.current = true;
        api.sendLiveSpeechEnd();
      }
      if (!discard && !liveModeRef.current) {
        api.notifyVoiceProcessing();
      }
      if (processorRef.current) {
        processorRef.current.onaudioprocess = null;
        try {
          processorRef.current.disconnect();
        } catch {
          // ignore
        }
        processorRef.current = null;
      }
      if (silentGainRef.current) {
        try {
          silentGainRef.current.disconnect();
        } catch {
          // ignore
        }
        silentGainRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      recorderRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      void audioCtxRef.current?.close();
      audioCtxRef.current = null;
      liveModeRef.current = false;
      liveSpeechActiveRef.current = false;
      liveEndSentRef.current = false;
      api.emitAudioLevel(0, 'mic');
    };

    const playSoftChime = async () => {
      if (typeof AudioContext === 'undefined') return;
      try {
        const ctx = playbackCtxRef.current ?? new AudioContext();
        playbackCtxRef.current = ctx;
        if (ctx.state === 'suspended') await ctx.resume();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.055, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      } catch {
        // Ignore chime errors in headless environments
      }
    };

    const resolvePreferredMicId = async (configuredId?: string): Promise<string | undefined> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
        return configuredId;
      }
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        const inputs = list.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications');
        if (configuredId && inputs.some((d) => d.deviceId === configuredId)) return configuredId;
        const external = inputs.find((d) =>
          /\b(headphone|headset|airpods|earbuds|buds|bluetooth|wireless|usb|external|jabra|sony|bose|logitech)\b/i.test(
            d.label,
          ),
        );
        return external?.deviceId;
      } catch {
        return configuredId;
      }
    };

    const onDeviceChange = () => {
      api.debugRecordEvent('audioHost:deviceChange');
    };
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
    }

    const startLivePcmCapture = async (
      stream: MediaStream,
      mySessionId: number,
      speechThresh: number,
    ) => {
      liveModeRef.current = true;
      liveSpeechActiveRef.current = false;
      liveEndSentRef.current = false;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      processorRef.current = processor;
      silentGainRef.current = silentGain;

      let lastSpeechAt = 0;
      let attackStartAt: number | null = null;
      let levelTick = 0;

      processor.onaudioprocess = (ev) => {
        if (!streamRef.current || mySessionId !== sessionIdRef.current || !liveModeRef.current) return;
        const input = ev.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < input.length; i++) {
          const v = input[i] ?? 0;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / Math.max(1, input.length));
        if (rms > peakRmsRef.current) peakRmsRef.current = rms;
        const now = Date.now();
        const speechLike = rms >= speechThresh;

        if (speechLike) {
          if (!liveSpeechActiveRef.current) {
            if (attackStartAt === null) attackStartAt = now;
            if (now - attackStartAt >= 90) {
              liveSpeechActiveRef.current = true;
              liveEndSentRef.current = false;
              lastSpeechAt = now;
            }
          } else {
            lastSpeechAt = now;
          }
        } else {
          attackStartAt = null;
          if (liveSpeechActiveRef.current && !liveEndSentRef.current && now - lastSpeechAt >= 500) {
            liveEndSentRef.current = true;
            liveSpeechActiveRef.current = false;
            api.sendLiveSpeechEnd();
          }
        }

        levelTick += 1;
        if (levelTick % 2 === 0) {
          api.emitAudioLevel(speechLike ? Math.min(1, rms * 10) : Math.min(0.16, rms * 3), 'mic');
        }

        // Stream 16 kHz Int16 LE PCM directly to Gemini Live (continuous, barge-in ready)
        const b64 = downsampleToInt16Base64(input, ctx.sampleRate, 16000);
        api.sendLiveAudioChunk(b64);
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      api.debugRecordEvent('audioHost:liveStreamStarted', {
        sampleRate: ctx.sampleRate,
        sessionId: mySessionId,
      });
    };

    const startLegacyFallbackCapture = async (
      stream: MediaStream,
      mySessionId: number,
      cfg: { voice: { vadThreshold?: number } },
    ) => {
      liveModeRef.current = false;
      if (typeof AudioContext !== 'undefined') {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') await ctx.resume();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const speechThresh = Math.max(
          0.009,
          Math.min(0.04, Math.max(noiseFloorRef.current * 1.8, (cfg.voice.vadThreshold ?? 0.015) * 0.7)),
        );
        let lastSpeechAt = Date.now();
        let attackStartAt: number | null = null;
        const startedAt = Date.now();
        const tick = () => {
          if (!streamRef.current || mySessionId !== sessionIdRef.current) return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          let crossings = 0;
          let prev = (buf[0]! - 128) / 128;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i]! - 128) / 128;
            sum += v * v;
            if (i > 0 && ((prev >= 0 && v < 0) || (prev < 0 && v >= 0))) crossings += 1;
            prev = v;
          }
          const rms = Math.sqrt(sum / buf.length);
          const zcr = crossings / Math.max(1, buf.length - 1);
          if (rms > peakRmsRef.current) peakRmsRef.current = rms;
          const now = Date.now();
          const speechLike =
            rms >= speechThresh && zcr <= 0.42 && !(rms < speechThresh * 1.8 && zcr < 0.012);
          if (speechLike) {
            if (!speechSeenRef.current) {
              if (attackStartAt === null) attackStartAt = now;
              if (now - attackStartAt >= 120) {
                speechSeenRef.current = true;
                lastSpeechAt = now;
              }
            } else {
              lastSpeechAt = now;
            }
          } else {
            attackStartAt = null;
          }
          api.emitAudioLevel(speechLike ? Math.min(1, rms * 10) : Math.min(0.18, rms * 3), 'mic');
          if (
            (speechSeenRef.current && now - lastSpeechAt >= 1100 && now - startedAt >= 700) ||
            (!speechSeenRef.current && now - startedAt >= 7000) ||
            now - startedAt >= 12000
          ) {
            stopCaptureInternal(false);
            return;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        if (discardSessionRef.current === mySessionId) {
          discardSessionRef.current = null;
          return;
        }
        void (async () => {
          const durationMs = Math.max(0, Date.now() - captureStartRef.current);
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const arr = new Uint8Array(await blob.arrayBuffer());
          await api.submitAudioSegment({
            audioBase64: uint8ToBase64(arr),
            mimeType: blob.type || 'audio/webm',
            durationMs,
            rmsLevel: Number(peakRmsRef.current.toFixed(4)),
            noiseFloor: noiseFloorRef.current,
            sessionId: mySessionId,
          });
        })();
      };
      recorder.start(600);

      partialTimerRef.current = window.setInterval(() => {
        if (
          mySessionId !== sessionIdRef.current ||
          !recorderRef.current ||
          recorderRef.current.state !== 'recording'
        ) {
          if (partialTimerRef.current !== null) {
            window.clearInterval(partialTimerRef.current);
            partialTimerRef.current = null;
          }
          return;
        }
        if (
          !speechSeenRef.current ||
          partialInFlightRef.current ||
          partialCountRef.current >= 10 ||
          chunks.length === 0
        ) {
          return;
        }
        const totalBytes = chunks.reduce((acc, c) => acc + c.size, 0);
        if (totalBytes <= lastPartialBytesRef.current + 800) return;
        lastPartialBytesRef.current = totalBytes;
        partialCountRef.current += 1;
        partialInFlightRef.current = true;
        const mimeType = recorder.mimeType || 'audio/webm';
        const snapshot = new Blob(chunks, { type: mimeType });
        void (async () => {
          try {
            const arr = new Uint8Array(await snapshot.arrayBuffer());
            if (mySessionId !== sessionIdRef.current) return;
            await api.transcribePartialAudio({
              audioBase64: uint8ToBase64(arr),
              mimeType,
              sessionId: mySessionId,
            });
          } catch {
            // Silent on partial errors
          } finally {
            if (mySessionId === sessionIdRef.current) {
              partialInFlightRef.current = false;
            }
          }
        })();
      }, 750);
    };

    const startCapture = async () => {
      if (legacySpeakingRef.current) return; // Legacy WAV echo gate only; Live allows barge-in!
      stopCaptureInternal(true);
      const mySessionId = sessionIdRef.current + 1;
      sessionIdRef.current = mySessionId;
      speechSeenRef.current = false;
      partialInFlightRef.current = false;
      lastPartialBytesRef.current = 0;
      partialCountRef.current = 0;

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        api.recordAudioSegmentDiagnostic({
          durationMs: 0,
          rmsLevel: 0,
          noiseFloor: noiseFloorRef.current,
          speechDetected: false,
          sttText: '',
          filteredReason: 'Microphone unavailable (check Windows Privacy -> Microphone)',
        });
        return;
      }
      try {
        const cfg = await api.getConfig();
        if (mySessionId !== sessionIdRef.current) return;
        if (cfg.voice.muted) {
          api.recordAudioSegmentDiagnostic({
            durationMs: 0,
            rmsLevel: 0,
            noiseFloor: noiseFloorRef.current,
            speechDetected: false,
            sttText: '',
            filteredReason: 'Microphone is muted',
          });
          return;
        }
        noiseFloorRef.current = cfg.voice.noiseFloor ?? 0.006;

        const liveAttempt = await api.startLiveSession();
        if (mySessionId !== sessionIdRef.current) return;

        const preferredMic = await resolvePreferredMicId(cfg.voice.micDeviceId);
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(preferredMic ? { deviceId: { exact: preferredMic } } : {}),
        };
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        }
        if (mySessionId !== sessionIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        peakRmsRef.current = 0;
        captureStartRef.current = Date.now();

        if (liveAttempt.mode === 'live' && typeof AudioContext !== 'undefined') {
          const speechThresh = Math.max(
            0.009,
            Math.min(0.04, Math.max(noiseFloorRef.current * 1.8, (cfg.voice.vadThreshold ?? 0.015) * 0.7)),
          );
          await startLivePcmCapture(stream, mySessionId, speechThresh);
        } else {
          await startLegacyFallbackCapture(stream, mySessionId, cfg);
          api.debugRecordEvent('audioHost:captureStarted', { muted: false, sessionId: mySessionId });
        }
      } catch (err) {
        api.recordAudioSegmentDiagnostic({
          durationMs: 0,
          rmsLevel: 0,
          noiseFloor: noiseFloorRef.current,
          speechDetected: false,
          sttText: '',
          filteredReason: `Mic blocked: ${err instanceof Error ? err.message.slice(0, 80) : 'permission denied'}`,
        });
      }
    };

    const runCalibration = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const samples: number[] = [];
        const endAt = Date.now() + 3000;
        while (Date.now() < endAt) {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i]! - 128) / 128;
            sum += v * v;
          }
          samples.push(Math.sqrt(sum / buf.length));
          await new Promise((r) => setTimeout(r, 80));
        }
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        const avg = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
        noiseFloorRef.current = Math.max(0.002, Math.min(0.15, avg * 1.4));
        const cfg = await api.getConfig();
        await api.updateConfig({
          voice: {
            ...cfg.voice,
            noiseFloor: Number(noiseFloorRef.current.toFixed(4)),
            vadThreshold: Number(Math.max(0.012, noiseFloorRef.current * 2.2).toFixed(4)),
          },
        });
      } catch {
        // Ignore calibration failures cleanly
      }
    };

    const unsubCapture = api.onCaptureControl((action) => {
      if (action === 'start') void startCapture();
      else if (action === 'stop') stopCaptureInternal(false);
      else if (action === 'cancel') {
        flushLivePlayback();
        stopCaptureInternal(true);
      } else if (action === 'calibrate') void runCalibration();
      else if (action === 'chime') void playSoftChime();
    });

    const unsubLiveAudio = api.onLiveAudioOut((base64Pcm24k) => {
      if (typeof AudioContext === 'undefined') return;
      void (async () => {
        try {
          const int16 = base64ToInt16(base64Pcm24k);
          if (int16.length === 0) return;
          const ctx = playbackCtxRef.current ?? new AudioContext();
          playbackCtxRef.current = ctx;
          if (ctx.state === 'suspended') await ctx.resume();

          const buf = ctx.createBuffer(1, int16.length, 24000);
          const channel = buf.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < int16.length; i++) {
            const v = (int16[i] ?? 0) / 32768;
            channel[i] = v;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / int16.length);
          api.emitAudioLevel(Math.min(1, rms * 4.5), 'tts');

          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          liveSourcesRef.current.add(src);
          const startAt = Math.max(ctx.currentTime + 0.01, liveNextPlayTimeRef.current);
          liveNextPlayTimeRef.current = startAt + buf.duration;
          src.onended = () => {
            liveSourcesRef.current.delete(src);
            if (liveSourcesRef.current.size === 0) {
              liveNextPlayTimeRef.current = 0;
              api.emitAudioLevel(0, 'tts');
            }
          };
          src.start(startAt);
        } catch {
          // Ignore playback decode errors cleanly
        }
      })();
    });

    const unsubLiveInterrupt = api.onLiveInterrupt(() => {
      flushLivePlayback();
      api.debugRecordEvent('audioHost:liveInterrupted');
    });

    const unsubPlay = api.onPlayAudio(({ requestId, wavBase64 }) => {
      void (async () => {
        legacySpeakingRef.current = true;
        let maxRms = 0;
        try {
          const bin = atob(wavBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

          const ctx = playbackCtxRef.current ?? new AudioContext();
          playbackCtxRef.current = ctx;
          if (ctx.state === 'suspended') await ctx.resume();

          const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
          const source = ctx.createBufferSource();
          source.buffer = decoded;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          analyser.connect(ctx.destination);

          const data = new Uint8Array(analyser.frequencyBinCount);
          const meter = window.setInterval(() => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i]! - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            if (rms > maxRms) maxRms = rms;
            api.emitAudioLevel(Math.min(1, rms * 5), 'tts');
          }, 50);

          await new Promise<void>((resolve) => {
            source.onended = () => resolve();
            source.start(0);
          });
          window.clearInterval(meter);
          api.emitAudioLevel(0, 'tts');
        } catch {
          // Leave maxRms = 0 if audio playback unavailable
        } finally {
          legacySpeakingRef.current = false;
          api.reportAudioPlaybackDone(requestId, Number(maxRms.toFixed(4)));
        }
      })();
    });

    return () => {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
      }
      unsubCapture();
      unsubLiveAudio();
      unsubLiveInterrupt();
      unsubPlay();
      flushLivePlayback();
      stopCaptureInternal(true);
    };
  }, [api]);

  return <div aria-hidden="true" data-audio-host="ready" />;
}
