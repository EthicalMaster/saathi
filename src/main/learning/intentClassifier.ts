/**
 * Tiny zero-dependency Multinomial Naive Bayes intent classifier (`tool` | `chat` | `vision`).
 * Only promoted over the rule router when held-out accuracy STRICTLY beats the baseline.
 */
export type RouteLabel = 'tool' | 'chat' | 'vision';

export interface LabeledUtterance {
  text: string;
  label: RouteLabel;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export class LocalIntentClassifier {
  private readonly classCounts: Record<RouteLabel, number> = { tool: 0, chat: 0, vision: 0 };
  private readonly tokenCounts: Record<RouteLabel, Map<string, number>> = {
    tool: new Map(),
    chat: new Map(),
    vision: new Map(),
  };
  private readonly classTotalTokens: Record<RouteLabel, number> = { tool: 0, chat: 0, vision: 0 };
  private readonly vocab = new Set<string>();
  private totalDocs = 0;

  train(samples: LabeledUtterance[]): void {
    for (const s of samples) {
      this.classCounts[s.label] += 1;
      this.totalDocs += 1;
      for (const tok of tokenize(s.text)) {
        this.vocab.add(tok);
        const map = this.tokenCounts[s.label];
        map.set(tok, (map.get(tok) ?? 0) + 1);
        this.classTotalTokens[s.label] += 1;
      }
    }
  }

  predict(text: string): { label: RouteLabel; confidence: number } {
    const tokens = tokenize(text);
    const vocabSize = Math.max(1, this.vocab.size);
    const labels: RouteLabel[] = ['tool', 'chat', 'vision'];
    const logScores: Record<RouteLabel, number> = { tool: -Infinity, chat: -Infinity, vision: -Infinity };

    for (const lbl of labels) {
      const prior = (this.classCounts[lbl] + 1) / (this.totalDocs + labels.length);
      let score = Math.log(prior);
      const denom = this.classTotalTokens[lbl] + vocabSize;
      for (const tok of tokens) {
        const count = this.tokenCounts[lbl].get(tok) ?? 0;
        score += Math.log((count + 1) / denom);
      }
      logScores[lbl] = score;
    }

    const maxLog = Math.max(logScores.tool, logScores.chat, logScores.vision);
    const expSum =
      Math.exp(logScores.tool - maxLog) +
      Math.exp(logScores.chat - maxLog) +
      Math.exp(logScores.vision - maxLog);

    let best: RouteLabel = 'tool';
    for (const lbl of labels) {
      if (logScores[lbl] > logScores[best]) best = lbl;
    }
    return {
      label: best,
      confidence: Number((Math.exp(logScores[best] - maxLog) / expSum).toFixed(3)),
    };
  }
}

export function shouldPromoteClassifier(baselineAccuracy: number, candidateAccuracy: number): boolean {
  return candidateAccuracy > baselineAccuracy;
}
