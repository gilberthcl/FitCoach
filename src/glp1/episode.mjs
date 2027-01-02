// src/glp1/episode.mjs
// GLP-1 episode model. Hard safety invariants (doc 02 §GLP-1, doc 06):
//  - A *goal* (an aspiration) and an episode *duration* are INDEPENDENT. The model
//    NEVER derives a target date, a deadline, or a required weekly rate from them.
//  - Dose/schedule fields are a TRANSCRIPTION of a clinician's confirmed instruction,
//    never authored, suggested, titrated or "caught up" by the app or the AI.
//  - A missed dose is recorded as a fact and nothing else — no recovery advice.
//  - Nothing here is hardcoded: every medical value comes from user-confirmed input.

import { makeRecord, Kind, Source } from '../domain/records.mjs';

export const EpisodeStatus = Object.freeze({ ACTIVE: 'active', PAUSED: 'paused', CLOSED: 'closed' });

export function buildEpisode({ id, startDate, medicationName = null, confirmedSchedule = null, goal = null, durationWeeks = null, notes = '' } = {}) {
  if (!startDate) throw new Error('buildEpisode: startDate is required');
  return makeRecord(Kind.EPISODE, id || `episode_${startDate}`, {
    startDate,
    status: EpisodeStatus.ACTIVE,
    medicationName: medicationName ? String(medicationName) : null,       // user-confirmed; may be null
    confirmedSchedule: confirmedSchedule ? String(confirmedSchedule) : null, // transcription only
    goal: goal ?? null,                                                   // aspiration, NOT a deadline
    durationWeeks: Number.isFinite(durationWeeks) ? durationWeeks : null, // independent of goal
    notes: String(notes || ''),
  }, { source: Source.MANUAL, date: startDate });
}

/**
 * Descriptive view of an episode. Goal and duration are surfaced as separate,
 * independent facts. derivedDeadline / derivedWeeklyTarget are ALWAYS null by
 * design: the app must never turn a goal into a schedule or a rate.
 */
export function describeEpisode(episode) {
  const d = episode?.data || {};
  return {
    startDate: d.startDate || null,
    status: d.status || null,
    medicationName: d.medicationName ?? null,
    confirmedSchedule: d.confirmedSchedule ?? null,
    goal: d.goal ?? null,
    durationWeeks: d.durationWeeks ?? null,
    derivedDeadline: null,        // invariant: never computed from goal
    derivedWeeklyTarget: null,    // invariant: never computed from goal + duration
  };
}

export function buildDoseEvent({ episodeId, date, taken, doseNote = null } = {}) {
  if (!episodeId || !date) throw new Error('buildDoseEvent: episodeId and date are required');
  return makeRecord(Kind.DOSE, `dose_${episodeId}_${date}`, {
    episodeId,
    date,
    taken: !!taken,               // a missed dose is simply taken:false
    doseNote: doseNote ? String(doseNote) : null,  // transcription of a confirmed instruction only
  }, { source: Source.MANUAL, date });
}

/**
 * The app offers NO automated guidance on a missed/late dose: that is a clinical
 * decision. Always returns null by design (asserted in tests).
 */
export function missedDoseGuidance() { return null; }

/** Record adherence as observed facts; never judged, never used to prescribe. */
export function adherenceSummary(doseEvents) {
  const total = doseEvents.length;
  const taken = doseEvents.filter(e => e.data?.taken).length;
  return { total, taken, missed: total - taken };  // descriptive only
}
