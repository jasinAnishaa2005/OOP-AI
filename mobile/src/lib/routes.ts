import type { ExamSummary } from '@/api/types';

/** Where an exam card leads: its result once submitted, the exam while running, otherwise its overview. */
export function examRoute(exam: Pick<ExamSummary, 'id' | 'sitting_status'>) {
  if (exam.sitting_status === 'submitted') return `/exam/${exam.id}/result` as const;
  if (exam.sitting_status === 'in_progress') return `/exam/${exam.id}/take` as const;
  return `/exam/${exam.id}` as const;
}
