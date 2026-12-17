import test from 'node:test';
import assert from 'node:assert/strict';
import { saysAway, ownWords, promptText } from '../lib/away.js';

const AWAY = [
  'i am planning to go to sleep, will you be able to run and build everything, if i keep the laptop in sleep mode?',
  "I'm going to sleep. Finish the tests and the README.",
  "ok i'm off to bed",
  "Going to bed now. I won't be around, so carry on without me.",
  "I'll be away for a couple of hours, keep going",
  'Good night! Ship it if the tests pass.',
  'Fix the build. I am logging off now.',
  'i’m heading out',
  'im going to sleep',
  "I'm away for the night, finish the docs",
  "I'll be offline until tomorrow",
  'ok goodnight',
];

const HERE = [
  // the idea described, not said
  "is it possible to give the human like character a persona based on the prompt the user gave. for example, let's say the user says i won't be there to approve you work autonomously then the human like character should go to the town hall and not appear until the user gives a prompt (which indicates the user is back).",
  'proceed, but rather than having false triggers we can just skip the feature, if possible handle it properly otherwise drop the feature.',
  "I'm not going to sleep yet, keep going",
  "I don't think I'll be away",
  'Should I go to bed?',
  'the agents should work autonomously',
  'add a sleep mode to the laptop script',
  'make the villager go to sleep on the bench',
  'If I go to sleep, what happens to the server?',
  'When I am away the alert should chime',
  'Rename "I\'m going to sleep" to something else',
  'Check `i am away` in the regex',
  '<pasted_content id="x">I am going to sleep</pasted_content> what does this mean',
  '> i\'m off to bed\nwhat do you think of that message',
  'The tests are asleep on the job, fix them',
  'sleep 5 && npm test',
  'I will be outlining the plan below',
  'go ahead and fix',
  '',
  // found by the reviewer: autonomy is not absence
  'proceed without me having to approve each step',
  'fix it, you can continue without me reviewing',
  'go ahead and do it on your own',
  'Proceed and work on your own branch',
  'continue without me approving each file',
  'work on your own copy of the config',
  'You can work autonomously on the rest.',
  // being somewhere else, or a short break, is not leaving
  "I can't be there for the standup, draft notes",
  "I won't be around to answer questions about the API design, document it",
  "I'm away from my main PC so use the cloud DB",
  "I'll be away from the keyboard, but explain the function",
  "I'm away",
  "I'll be back in a sec, checking logs",
  "I'll be back in the codebase tomorrow to review",
  "I'm going to sleep on it",
  'good night mode for the dark theme',
  "I'll be out of options",
  "I'm asleep at the wheel here, why is this bug",
  'I will be offline-first in design',
  'I need to go to sleep mode handling',
  'brb',
  "I won't be there to approve anything",
  'afk',
  'afk detection',
  'bedrock',
  'add a sleep before retry',
];

test('says away', () => {
  for (const t of AWAY) assert.equal(saysAway(t), true, t);
});

test('does not say away', () => {
  for (const t of HERE) assert.equal(saysAway(t), false, t);
});

test('own words drop pasted, quoted and code text', () => {
  assert.equal(ownWords('a <x>b</x> c `d` "e"').replace(/\s+/g, ' ').trim(), 'a c');
  assert.equal(promptText([{ type: 'text', text: 'hi' }, { type: 'image' }, { type: 'text', text: 'there' }]), 'hi\nthere');
  assert.equal(promptText('plain'), 'plain');
  assert.equal(promptText(null), '');
});
