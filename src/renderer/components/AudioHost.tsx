import { useEffect, useRef } from 'react';
import type { SaathiApi } from '@shared/ipc';

/**
 * Hidden single audio host window (`#audio-host`, Phase 5 Stage 2.1 & 3.2).
 * Owns microphone capture, VAD/level metering, 3s noise-floor calibration,
 * STT upload, and Web Audio TTS playback with real AnalyserNode RMS reporting.
 * Floating widget and Dashboard are thin IPC controllers.
 */
export function AudioHost({ api }: { api: SaathiApi }): JSX.Element {
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const speakingRef = useRef(false);
  const peakRmsRef = useRef(0);
  const captureStartRef = useRef(0);
  const noiseFloorRef = useRef(0.006);
  const playbackCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    const stopCaptureInternal = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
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

    const startCapture = async () => {
      if (speakingRef.current) return; // Echo gate while TTS is playing
      stopCaptureInternal();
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
        if (cfg.voice.muted) return;
        noiseFloorRef.current = cfg.voice.noiseFloor ?? 0.006;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: cfg.voice.micDeviceId ? { deviceId: { exact: cfg.voice.micDeviceId } } : true,
        });
        streamRef.current = stream;
        peakRmsRef.current = 0;
        captureStartRef.current = Date.now();

        if (typeof AudioContext !== 'undefined') {
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          ctx.createMediaStreamSource(stream).connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i]! - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            if (rms > peakRmsRef.current) peakRmsRef.current = rms;
            api.emitAudioLevel(Math.min(1, rms * 6), 'mic');
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }

        const recorder = new MediaRecorder(stream);
        recorderRef.current = recorder;
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = () => {
          void (async () => {
            const durationMs = Math.max(0, Date.now() - captureStartRef.current);
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const arr = new Uint8Array(await blob.arrayBuffer());
            let bin = '';
            for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i] ?? 0);
            await api.submitAudioSegment({
              audioBase64: btoa(bin),
              mimeType: blob.type || 'audio/webm',
              durationMs,
              rmsLevel: Number(peakRmsRef.current.toFixed(4)),
              noiseFloor: noiseFloorRef.current,
            });
          })();
        };
        recorder.start();
        api.debugRecordEvent('audioHost:captureStarted', { muted: false });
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
      else if (action === 'stop') stopCaptureInternal();
      else if (action === 'calibrate') void runCalibration();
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
      unsubCapture();
      unsubPlay();
      stopCaptureInternal();
    };
  }, [api]);

  return <div aria-hidden="true" data-audio-host="ready" />;
}
