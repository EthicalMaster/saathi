import { useEffect, useRef } from 'react';
import type { ZypApi } from '@shared/ipc';

/**
 * Convert raw bytes to base64 in 8KB chunks (avoids stack limits on long recordings).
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

/**
 * Hidden single audio host window (`#audio-host`, Phase 5 Stage 2.1 & 3.2).
 * Owns microphone capture, VAD/level metering, rolling partial STT snapshots
 * for live word-by-word typing, 3s noise-floor calibration, final STT upload,
 * and Web Audio TTS playback with real AnalyserNode RMS reporting.
 * Floating widget and Dashboard are thin IPC controllers.
 */
export function AudioHost({ api }: { api: ZypApi }): JSX.Element {
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const partialTimerRef = useRef<number | null>(null);
  const speakingRef = useRef(false);
  const peakRmsRef = useRef(0);
  const captureStartRef = useRef(0);
  const noiseFloorRef = useRef(0.006);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const sessionIdRef = useRef(0);
  const discardSessionRef = useRef<number | null>(null);
  const speechSeenRef = useRef(false);
  const partialInFlightRef = useRef(false);
  const lastPartialBytesRef = useRef(0);
  const partialCountRef = useRef(0);

  useEffect(() => {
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
      if (!discard) {
        api.notifyVoiceProcessing();
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      void audioCtxRef.current?.close();
      audioCtxRef.current = null;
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

    const startCapture = async () => {
      if (speakingRef.current) return; // Echo gate while TTS is playing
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

        const preferredMic = await resolvePreferredMicId(cfg.voice.micDeviceId);
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: preferredMic ? { deviceId: { exact: preferredMic } } : true,
          });
        } catch {
          // Headphone/external mic may have disconnected — fall back cleanly to system default mic
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        if (mySessionId !== sessionIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        peakRmsRef.current = 0;
        captureStartRef.current = Date.now();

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
            // Reject high-ZCR keyboard clacks/clicks & require >=120ms sustained voiced attack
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
            // Auto-stop cleanly after end-of-speech silence (~1.1s), 7s pure silence, or 12s safety cap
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
        // 600ms timeslice ensures chunk[0] carries the WebM header so rolling snapshots are playable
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
              // Silent on partial errors; final utterance submit handles errors cleanly
            } finally {
              if (mySessionId === sessionIdRef.current) {
                partialInFlightRef.current = false;
              }
            }
          })();
        }, 750);

        api.debugRecordEvent('audioHost:captureStarted', { muted: false, sessionId: mySessionId });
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
      else if (action === 'cancel') stopCaptureInternal(true);
      else if (action === 'calibrate') void runCalibration();
      else if (action === 'chime') void playSoftChime();
    });

    const unsubPlay = api.onPlayAudio(({ requestId, wavBase64 }) => {
      void (async () => {
        speakingRef.current = true;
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
          speakingRef.current = false;
          api.reportAudioPlaybackDone(requestId, Number(maxRms.toFixed(4)));
        }
      })();
    });

    return () => {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
      }
      unsubCapture();
      unsubPlay();
      stopCaptureInternal(true);
    };
  }, [api]);

  return <div aria-hidden="true" data-audio-host="ready" />;
}
