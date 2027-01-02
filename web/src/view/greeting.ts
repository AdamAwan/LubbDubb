import { plural } from './plural.js';

// → docs/spec/needs-you.md#the-greeter

export interface Greeting {
  mood: 'lost' | 'asleep' | 'busy' | 'look' | 'calm';
  title: string;
  said: string;
  urgent: boolean;
}

interface Facts {
  now: number;
  connected: boolean;
  paused: boolean;
  asks: number;
  urgent: number;
  agents: number;
  /** Whether Home's attention list has a line that is not an ask. */
  other: boolean;
}

function partOfDay(now: number): string {
  const hour = new Date(now).getHours();
  return hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
}

const waiting = (asks: number): string =>
  asks === 0 ? 'Nothing waits on you' : `${plural(asks, 'ask')} still ${asks === 1 ? 'waits' : 'wait'} on you`;

function urgency(asks: number, urgent: number): string {
  if (urgent === 0) return 'Nothing urgent';
  if (urgent < asks) return `${String(urgent)} of them ${urgent === 1 ? 'is' : 'are'} urgent`;
  return asks === 1 ? 'It is urgent' : 'All of them are urgent';
}

/** What the mascot on Home says and how it looks: a lost link first, then a paused fleet, then the queue. */
export function greeting({ now, connected, paused, asks, urgent, agents, other }: Facts): Greeting {
  const out = agents === 0 ? 'No agent is out' : `${plural(agents, 'agent')} working`;
  if (!connected)
    return { mood: 'lost', title: 'I’ve lost the harness.', said: 'What you see may be old', urgent: false };
  if (paused)
    return {
      mood: 'asleep',
      title: 'The fleet is paused.',
      said: `${waiting(asks)}. Resume it from the top bar`,
      urgent: false,
    };
  if (asks > 0)
    return {
      mood: 'busy',
      title: `You have ${plural(asks, 'thing')} to answer.`,
      said: urgency(asks, urgent),
      urgent: urgent > 0,
    };
  const hello = `${partOfDay(now)}!`;
  if (other)
    return { mood: 'look', title: `${hello} Nothing to answer.`, said: 'But have a look below', urgent: false };
  return { mood: 'calm', title: `${hello} All calm.`, said: `${out}, nothing needs you`, urgent: false };
}
