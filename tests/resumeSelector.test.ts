/**
 * Resume selection (spec §7). Choose an existing file; never edit one.
 */
import { describe, it, expect } from 'vitest';
import { selectResume, scoreResume } from '@/core/intelligence/resumeSelector';
import type { Resume } from '@/core/schemas/resume';

const r = (id: string, category: Resume['category'], tags: string[] = [], targetTitles: string[] = []): Resume => ({
  id,
  name: id,
  category,
  tags,
  targetTitles,
  activeVersionId: `${id}-v1`,
  path: `/tmp/${id}.pdf`,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

const library = [
  r('ai', 'ai', ['llm', 'rag', 'agents'], ['AI Engineer', 'LLM Engineer']),
  r('software', 'software', ['react', 'typescript'], ['Software Engineer', 'Full Stack Engineer']),
  r('client', 'client', ['solutions', 'presales'], ['Solutions Engineer', 'Forward Deployed Engineer']),
  r('support', 'support', ['helpdesk', 'troubleshooting'], ['Technical Support Engineer']),
  r('general', 'general', [], []),
];

const job = (title: string, description = '', skills: string[] = []) => ({ title, description, requiredSkills: skills });

describe('selectResume', () => {
  it('picks the AI resume for an AI Engineer role', () => {
    expect(selectResume(job('AI Engineer'), library)?.resumeId).toBe('ai');
  });

  it('picks the AI resume for LLM and agent titles', () => {
    expect(selectResume(job('LLM Engineer'), library)?.resumeId).toBe('ai');
    expect(selectResume(job('Agentic AI Engineer'), library)?.resumeId).toBe('ai');
  });

  it('picks the client resume for solutions and forward-deployed roles', () => {
    expect(selectResume(job('Solutions Engineer'), library)?.resumeId).toBe('client');
    expect(selectResume(job('Forward Deployed Engineer'), library)?.resumeId).toBe('client');
  });

  it('picks the support resume for support roles', () => {
    expect(selectResume(job('Technical Support Engineer'), library)?.resumeId).toBe('support');
  });

  it('picks the software resume for a plain engineer role', () => {
    expect(selectResume(job('Software Engineer'), library)?.resumeId).toBe('software');
  });

  it('falls back to a general or software resume for an unknown title', () => {
    const picked = selectResume(job('Office Manager'), library);
    expect(picked).not.toBeNull();
    expect(['general', 'software']).toContain(picked!.resumeId);
  });

  it('returns null when the library is empty rather than inventing a file', () => {
    expect(selectResume(job('AI Engineer'), [])).toBeNull();
  });

  it('uses the description when the title is ambiguous', () => {
    const picked = selectResume(
      job('Engineer', 'You will build LLM agents and RAG pipelines with LangGraph.'),
      library,
    );
    expect(picked?.resumeId).toBe('ai');
  });

  it('explains its choice and records a score', () => {
    const picked = selectResume(job('AI Engineer'), library);
    expect(picked!.score).toBeGreaterThan(0);
    expect(picked!.reasons.length).toBeGreaterThan(0);
  });

  it('is deterministic when two resumes tie', () => {
    const a = selectResume(job('Engineer'), library);
    const b = selectResume(job('Engineer'), library);
    expect(a?.resumeId).toBe(b?.resumeId);
  });

  it('ignores resumes with no active version, because they cannot be uploaded', () => {
    const broken = { ...r('ai', 'ai'), activeVersionId: null, path: '' };
    const picked = selectResume(job('AI Engineer'), [broken, r('software', 'software')]);
    expect(picked?.resumeId).toBe('software');
  });
});

describe('scoreResume', () => {
  it('gives category matches more weight than tag matches', () => {
    const categoryHit = scoreResume(job('AI Engineer'), r('x', 'ai'));
    const tagHit = scoreResume(job('AI Engineer'), r('y', 'general', ['ai']));
    expect(categoryHit.score).toBeGreaterThan(tagHit.score);
  });

  it('never returns a negative score', () => {
    expect(scoreResume(job('Nurse'), r('z', 'support')).score).toBeGreaterThanOrEqual(0);
  });
});
