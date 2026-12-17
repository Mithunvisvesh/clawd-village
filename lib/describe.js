// Turns a tool call into a short thought-bubble phrase. Pure, no model calls.
const MAX = 28;

function base(p) {
  if (!p || typeof p !== 'string') return '';
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function clip(s, max = MAX) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function firstWords(cmd) {
  // Drop "cd X &&" / "Set-Location X;" prefixes so the bubble shows the real command.
  let c = String(cmd ?? '').trim();
  c = c.replace(/^(cd|Set-Location)\s+\S+\s*(&&|;)\s*/i, '');
  return c;
}

export function describeTool(name, input = {}) {
  input = input && typeof input === 'object' ? input : {};
  const n = String(name || '');
  switch (n) {
    case 'Read': return clip(`Reading ${base(input.file_path)}`);
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit': return clip(`Editing ${base(input.file_path || input.notebook_path)}`);
    case 'Write': return clip(`Writing ${base(input.file_path)}`);
    case 'Bash':
    case 'PowerShell': return clip(`Running ${firstWords(input.command)}`);
    case 'Grep': return clip(`Searching '${input.pattern ?? ''}'`);
    case 'Glob': return clip(`Finding ${input.pattern ?? 'files'}`);
    case 'WebSearch':
    case 'WebFetch': return 'Browsing the web';
    case 'Agent':
    case 'Task': return clip(`Briefing ${input.subagent_type || 'a helper'}`);
    case 'AskUserQuestion': return 'Asking you something';
    case 'ExitPlanMode': return 'Plan ready for you';
    case 'EnterPlanMode': return 'Planning';
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate': return 'Updating the to-do list';
    case 'Skill': return clip(`Using skill ${input.skill ?? ''}`);
    case 'ToolSearch': return 'Fetching tools';
  }
  if (n.startsWith('mcp__')) {
    const parts = n.split('__');
    const server = parts[1] || 'a tool';
    const tool = parts.slice(2).join('_');
    if (/update_plan$/.test(n)) return 'Updating the plan';
    if (/wrap_up$/.test(n)) return 'Wrapping up';
    if (/Browser|chrome/i.test(server)) return 'Using the browser';
    if (/terminal/i.test(server)) return 'Using the terminal';
    return clip(`Using ${/^[0-9a-f-]{20,}$/i.test(server) ? tool : server}`);
  }
  return clip(`Using ${n || 'a tool'}`);
}

// Phrase for a content block of an assistant message.
export function describeBlock(block) {
  if (!block || typeof block !== 'object') return null;
  if (block.type === 'tool_use') return describeTool(block.name, block.input);
  if (block.type === 'thinking') return 'Thinking…';
  if (block.type === 'text') return 'Writing a reply';
  return null;
}
