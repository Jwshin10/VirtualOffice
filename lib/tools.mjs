// The office's own tools, as every agent sees them. Claude stores an agent's opening instructions, tools first,
// and reads them back for a tenth of the price when the next agent's are the same word for word. So everyone
// who works in the code is shown the same list, and agents.mjs refuses what isn't part of someone's work.

import { DEPARTMENTS, ROOMS } from './staff.mjs'

export const LANES = ['fix', 'feature', 'big']
export const SIZES = 'fix: a contained correction. feature: one builder in one go. big: several parts, or server, database or new packages'
/** How agents name whoever they bring in. */
export const NAMING = 'make up a first name nobody here has. Take it from anywhere in the world, and not one of the usual ones.'
export const builds = (dept) => Boolean(DEPARTMENTS[dept]?.builds)

/** `team` is everyone who builds. The list only changes when someone is hired or let go. */
export function toolShapes({ areas, team }) {
  const names = team.map((s) => s.name)
  return {
    tell_owner: {
      about: 'Answer the owner when they have spoken to you. Not for progress: your final note covers that.',
      fields: { message: { type: 'text', max: 1500 } },
    },
    add_lesson: {
      about: 'Write one line in the office notebook that will save the next person time.',
      fields: { area: { type: 'choice', values: areas }, lesson: { type: 'text', max: 200 } },
    },
    message_colleague: {
      about: `Tell or ask a colleague something. They see it while they work, so carry on without waiting; an answer reaches you the same way. If they are not working, you get their last note instead. ${names.join(', ')}.`,
      fields: { who: { type: 'choice', values: names }, message: { type: 'text', max: 600 } },
    },
    pitch_idea: {
      about: 'For planning rounds: put one idea forward.',
      fields: {
        title: { type: 'text', max: 90, about: 'What to do, starting with a verb' },
        why: { type: 'text', max: 240, about: 'What changes for the person using it, in one or two short sentences. The owner decides from this' },
        plan: { type: 'text', max: 1800, about: 'How it works and how to build it, with the files to start from' },
        improves: { type: 'text', max: 60, optional: true, about: 'Needed when the office is improving what already exists: the existing feature this makes better or safer' },
        area: { type: 'choice', values: areas },
        size: { type: 'choice', values: LANES },
        urgent: { type: 'choice', values: ['no', 'yes'], about: 'Yes only for a bug that stops it from working' },
        specialist: { type: 'text', max: 200, optional: true, about: `Leave out unless this needs a skill the builders lack. Then write: Name | role: what they should be good at. For the name, ${NAMING}` },
      },
    },
    sign_off: {
      about: 'For reviews: give your decision on this work.',
      fields: { decision: { type: 'choice', values: ['pass', 'send_back'] }, remark: { type: 'text', max: 1200 } },
    },
    take_on_work: {
      about: 'For talks with the owner: take on a piece of work they asked you for. You start as soon as this talk is over.',
      fields: {
        title: { type: 'text', max: 120 },
        brief: { type: 'text', max: 6000 },
        area: { type: 'choice', values: areas },
        size: { type: 'choice', values: LANES, about: SIZES },
      },
    },
    conference_room: {
      about: 'Call people into the Conference Room, or let them leave it. Only when the owner asks for it; never by yourself. Someone at work finishes that first and then goes there without being asked again.',
      fields: {
        what: { type: 'choice', values: ['come in', 'leave'] },
        who: { type: 'text', max: 300, about: `Names with commas between them, or a group: ${Object.values(ROOMS).map((r) => r.name).join(', ')}` },
      },
    },
    say_in_meeting: {
      about: 'For meetings in the Conference Room: say something as one of the people at the table.',
      fields: { who: { type: 'text', max: 40, about: 'Their name' }, says: { type: 'text', max: 900 } },
    },
    write_proposal: {
      about: 'For meetings in the Conference Room, and only when the owner asks for it: write down the proposal that came out of the meeting. It waits under Ideas for their yes.',
      fields: {
        title: { type: 'text', max: 90, about: 'What to do, starting with a verb' },
        summary: { type: 'text', max: 600, about: 'What it is and what changes for the person using it, in two to four sentences' },
        decided: { type: 'text', max: 2000, about: 'What the meeting settled, one point on each line: exact behaviour, words, numbers, places, limits. Only what was really said or agreed' },
        steps: { type: 'text', max: 3000, about: 'How to build it, step by step, with the files to start from and how to check that it works' },
        left_out: { type: 'text', max: 800, optional: true, about: 'What the meeting said no to or put off, one on each line' },
        open_questions: { type: 'text', max: 800, optional: true, about: 'What nobody settled, one on each line, each with the answer you suggest' },
        area: { type: 'choice', values: areas },
        size: { type: 'choice', values: LANES, about: SIZES },
        specialist: { type: 'text', max: 200, optional: true, about: `Leave out unless this needs a skill the builders lack. Then write: Name | role: what they should be good at. For the name, ${NAMING}` },
        replaces: { type: 'text', max: 20, optional: true, about: 'The id of a proposal of this meeting that this is a new version of' },
        asked_by_owner: { type: 'text', max: 200, optional: true, about: 'The words with which the owner asked for the proposal' },
      },
    },
  }
}
