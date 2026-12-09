import type { Difficulty, ExamDifficulty, ExamStatus, MarkingStatus, QuestionType, RunStatus } from '@/api/types';

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  mcq: 'Multiple choice',
  theory: 'Theory',
  code_analysis: 'Code analysis',
  code_writing: 'Code writing',
};
export const QUESTION_TYPE_SHORT: Record<QuestionType, string> = {
  mcq: 'MCQ',
  theory: 'Theory',
  code_analysis: 'Analysis',
  code_writing: 'Coding',
};
export const QUESTION_TYPES: QuestionType[] = ['mcq', 'theory', 'code_analysis', 'code_writing'];
/** Mirrors the backend limits in app/schemas/exams.py. */
export const MAX_PER_TYPE: Record<QuestionType, number> = { mcq: 50, theory: 10, code_analysis: 6, code_writing: 4 };
export const MIN_MINUTES_PER_QUESTION: Record<QuestionType, number> = { mcq: 1, theory: 4, code_analysis: 5, code_writing: 10 };
export const MAX_QUESTIONS = 60;
export const MAX_TOTAL_MARKS = 200;
export const MAX_EXAM_TOPICS = 60;
export const DEFAULT_MIX = { easy: 30, medium: 50, hard: 20 };

export const DIFFICULTY_LABEL: Record<ExamDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  mixed: 'Mixed',
};
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = {
  pending: 'Queued',
  generating: 'Generating',
  ready: 'Ready',
  failed: 'Failed',
};
export const MARKING_STATUS_LABEL: Record<MarkingStatus, string> = {
  pending: 'Awaiting marking',
  marking: 'Marking',
  marked: 'Marked',
  failed: 'Marking failed',
};
export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  ok: 'Ran successfully',
  compile_error: 'Compilation error',
  runtime_error: 'Runtime error',
  timeout: 'Time limit exceeded',
  output_limit: 'Output limit exceeded',
  unavailable: 'Code runner unavailable',
};

export function examTypeLabel(type: string): string {
  return type in QUESTION_TYPE_LABEL ? QUESTION_TYPE_LABEL[type as QuestionType] : 'Mixed format';
}

export function pct(value: number | null | undefined, digits = 0): string {
  return value === null || value === undefined ? '—' : `${value.toFixed(digits)}%`;
}

export function marks(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${shortDate(iso)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function relativeTime(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return plural(Math.floor(seconds / 3600), 'hour') + ' ago';
  if (seconds < 7 * 86400) return plural(Math.floor(seconds / 86400), 'day') + ' ago';
  return shortDate(iso);
}

export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

export function minutes(n: number): string {
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function grade(percentage: number | null | undefined): string {
  if (percentage === null || percentage === undefined) return '';
  if (percentage >= 85) return 'Excellent';
  if (percentage >= 70) return 'Strong';
  if (percentage >= 50) return 'Developing';
  return 'Needs practice';
}

/** A random RFC 4122 v4 id for idempotency keys. */
export function uuid(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
