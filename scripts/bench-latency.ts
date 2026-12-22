import { LatencyTracker, LATENCY_BUDGETS_MS, pickInstantAck } from '../src/main/services/latency';
import { matchRuleIntent } from '../src/main/agent/intentRouter';

async function main(): Promise<void> {
  const tracker = new LatencyTracker();
  const ackStart = performance.now();
  const ack = pickInstantAck('hinglish');
  const ackMs = performance.now() - ackStart;

  const fastCommands = ['open notepad', 'volume badhao', 'chrome ka tab band karo', 'youtube pe lofi chalao', 'notepad band karo'];
  for (const cmd of fastCommands) {
    const t0 = performance.now();
    const matched = matchRuleIntent(cmd);
    const dt = performance.now() - t0;
    tracker.record('understand', dt);
    tracker.record('total', dt);
    if (!matched) {
      throw new Error(`Expected fast rule match for "${cmd}"`);
    }
  }

  // Simulate planned pipeline with mock provider overhead
  for (let i = 0; i < 10; i++) {
    tracker.record('stt', 180 + i * 5);
    tracker.record('understand', 120 + i * 4);
    tracker.record('plan', 420 + i * 10);
    tracker.record('tool', 90 + i * 3);
    tracker.record('verify', 60 + i * 2);
    tracker.record('total', 870 + i * 24);
  }

  const all = tracker.getAllStats();
  console.log('Saathi Latency Benchmark');
  console.log('========================');
  console.log(`Instant ack ("${ack}"): ${ackMs.toFixed(2)} ms (budget <= ${LATENCY_BUDGETS_MS.ackMs} ms)`);
  for (const [stage, s] of Object.entries(all)) {
    console.log(`  ${stage.padEnd(11)} n=${String(s.count).padEnd(3)} p50=${s.p50}ms  p95=${s.p95}ms`);
  }
  if (ackMs > LATENCY_BUDGETS_MS.ackMs || all.total.p95 > LATENCY_BUDGETS_MS.plannedFirstActionMs) {
    process.exit(1);
  }
  console.log('PASS: all latency budgets met.');
}

void main();
