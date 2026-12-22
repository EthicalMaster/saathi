import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ExecutionPlanSchema, type ExecutionPlan } from './executor';

/**
 * Safe recursive-descent arithmetic evaluator (zero eval / new Function).
 * Supports +, -, *, /, %, ^, parentheses, and unary minus.
 */
export function calculateExpression(expr: string): number {
  const tokens = expr.replace(/\s+/g, '').match(/(\d+(?:\.\d+)?|[+\-*/%^()])/g);
  if (!tokens || tokens.join('') !== expr.replace(/\s+/g, '')) {
    throw new Error(`Invalid math expression: "${expr}"`);
  }
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const parsePrimary = (): number => {
    const tok = peek();
    if (tok === '(') {
      next();
      const val = parseAddSub();
      if (next() !== ')') throw new Error('Unmatched parenthesis');
      return val;
    }
    if (tok === '-') {
      next();
      return -parsePrimary();
    }
    if (tok === '+') {
      next();
      return parsePrimary();
    }
    if (tok === undefined || !/^\d/.test(tok)) {
      throw new Error(`Unexpected token: ${tok ?? 'EOF'}`);
    }
    next();
    return Number(tok);
  };

  const parsePow = (): number => {
    let left = parsePrimary();
    while (peek() === '^') {
      next();
      left = Math.pow(left, parsePrimary());
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parsePow();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next();
      const right = parsePow();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        left %= right;
      }
    }
    return left;
  };

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (peek() === '+' || peek() === '-') {
      const op = next();
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const result = parseAddSub();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected trailing token: ${tokens[pos]}`);
  }
  return result;
}

export const RoutineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  triggerPhrase: z.string().min(1),
  plan: ExecutionPlanSchema,
  createdAt: z.string(),
});

export type Routine = z.infer<typeof RoutineSchema>;

export class RoutineStore {
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'routines.json');
  }

  list(): Routine[] {
    if (!fs.existsSync(this.filePath)) return [];
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown[];
      return raw
        .map((r) => RoutineSchema.safeParse(r))
        .filter((res) => res.success)
        .map((res) => res.data);
    } catch {
      return [];
    }
  }

  save(name: string, triggerPhrase: string, plan: ExecutionPlan): Routine {
    const validatedPlan = ExecutionPlanSchema.parse(plan);
    const list = this.list();
    const routine: Routine = {
      id: `rtn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      triggerPhrase: triggerPhrase.trim().toLowerCase(),
      plan: validatedPlan,
      createdAt: new Date().toISOString(),
    };
    const next = [...list.filter((r) => r.triggerPhrase !== routine.triggerPhrase), routine];
    this.persist(next);
    return routine;
  }

  remove(id: string): boolean {
    const list = this.list();
    const next = list.filter((r) => r.id !== id);
    if (next.length === list.length) return false;
    this.persist(next);
    return true;
  }

  findByPhrase(command: string): Routine | undefined {
    const needle = command.trim().toLowerCase();
    return this.list().find((r) => needle === r.triggerPhrase || needle.includes(r.triggerPhrase));
  }

  private persist(list: Routine[]): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }
}
