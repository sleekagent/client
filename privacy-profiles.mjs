// Local hints and a bounded list of possible instruction sources, not a claim
// that each client loads every listed file. No discovery of installed apps.
const project = ['AGENTS.md']
export const profiles = {
  claude: {
    files: ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', '.claude/CLAUDE.local.md', '.claude/rules'],
    env: {
      DISABLE_TELEMETRY: '1',
      DISABLE_ERROR_REPORTING: '1',
      CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
      CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1',
    },
    detail:
      'Skips optional telemetry, error reports, initial Git snapshot and inline file expansion. Review instruction imports, memory and MCP tools.',
  },
  codex: {
    files: [...project, 'AGENTS.override.md'],
    args: [
      '-c',
      'analytics.enabled=false',
      '-c',
      'otel.log_user_prompt=false',
      '-c',
      'history.persistence="none"',
    ],
    detail:
      'Disables built-in analytics, prompt logging in OpenTelemetry and command history for this launch. Review rollouts, /memories and configured exporters separately.',
  },
  gemini: {
    files: ['GEMINI.md'],
    env: { GEMINI_TELEMETRY_ENABLED: 'false', GEMINI_TELEMETRY_LOG_PROMPTS: 'false' },
    detail:
      'Disables OpenTelemetry and prompt logging. Review privacy.usageStatisticsEnabled separately, plus /memory, imports and extensions.',
  },
  opencode: {
    files: [...project, 'CLAUDE.md'],
    detail:
      'Check project and global instructions, sharing, server plugins and trace exports. OpenCode versions use different plugin interfaces.',
  },
  copilot: {
    files: [...project, '.github/copilot-instructions.md', '.github/instructions', 'CLAUDE.md', 'GEMINI.md'],
    args: ['--disable-client-telemetry'],
    detail:
      'Disables first-party CLI telemetry. Review server-side collection, trusted folders, URL permissions and custom telemetry separately.',
  },
  'cursor-agent': {
    files: [...project, '.cursorrules', '.cursor/rules'],
    detail:
      'Review Privacy Mode, rules and tool permissions. Check terminal access independently of editor ignore files.',
  },
  aider: {
    files: ['CONVENTIONS.md', ...project],
    args: ['--no-analytics'],
    detail:
      'Disables session analytics. Review the repository map, files added with /read, chat and input history and Git attribution.',
  },
  goose: {
    files: [...project, '.goosehints'],
    env: { GOOSE_TELEMETRY_ENABLED: 'false', OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'false' },
    detail:
      'Disables usage analytics and message content in traces. Review extensions, session storage and separate trace exporters.',
  },
  qwen: {
    files: ['QWEN.md', ...project],
    env: {
      QWEN_TELEMETRY_ENABLED: 'false',
      QWEN_TELEMETRY_LOG_PROMPTS: 'false',
      QWEN_TELEMETRY_INCLUDE_SENSITIVE_SPAN_ATTRIBUTES: 'false',
    },
    detail:
      'Disables OpenTelemetry, prompt logging and sensitive span fields. Review custom commands, sessions and delegated tasks.',
  },
  agy: {
    files: ['GEMINI.md', '.agents/rules', '.agent/rules'],
    detail:
      'Review the account telemetry switch, permission preset, browser access and global hooks shared with other Antigravity surfaces.',
  },
  hermes: {
    files: [...project, 'SOUL.md', '.cursorrules', 'CLAUDE.md'],
    detail:
      'Check profile memory, scheduled tasks and gateway recipients. Gateway ID redaction is limited to certain channels.',
  },
  openclaw: {
    files: [
      ...project,
      'SOUL.md',
      'USER.md',
      'IDENTITY.md',
      'TOOLS.md',
      'MEMORY.md',
      'HEARTBEAT.md',
      'BOOTSTRAP.md',
    ],
    detail:
      'Review gateway access, memory, raw logs and session archives. Diagnostic redaction leaves stored transcripts and model inputs separate.',
  },
  cline: {
    files: [...project, '.clinerules'],
    env: { CLINE_TELEMETRY_DISABLED: '1' },
    detail:
      'Requests the Cline telemetry opt-out. Review .clineignore, included context, task history, the selected provider and auto-approval settings.',
  },
  kilo: {
    files: [...project, '.kilocoderules', '.kilocode/rules'],
    env: { KILO_TELEMETRY_LEVEL: 'off' },
    detail:
      'Disables product telemetry. Check custom OpenTelemetry exports, sessions and crash reports separately.',
  },
}

export const editorPrivacy = {
  'Claude Desktop': 'Review local MCP extensions, connectors, permissions and attached files.',
  'Codex app':
    'Review local hooks in Settings, shared history, memory and the selected local or cloud environment.',
  'Cursor editor':
    'Review Privacy Mode, indexing exclusions and project rules. Check terminal and MCP access separately.',
  'VS Code · Copilot, Cline, Continue':
    'Check Copilot telemetry content and identity capture, Cline file permissions and Continue telemetry and model providers separately.',
  Windsurf: 'Review .codeiumignore, workspace rules, Cascade memories and tool approvals.',
  'ChatGPT Desktop':
    'Check connected apps, Data Controls and memory. On macOS, review Work with Apps and Accessibility permissions.',
}

export const promptEvents = {
  codex: 'UserPromptSubmit',
  gemini: 'BeforeAgent',
  qwen: 'UserPromptSubmit',
  agy: 'PreInvocation',
}

export function privacyHint(id) {
  const profile = profiles[id]
  if (!profile) return editorPrivacy[id]
  return (
    (profile.env || profile.args ? 'Launch settings · ' : 'Launch checks only. ') +
    profile.detail +
    (Object.hasOwn(promptEvents, id)
      ? ' For ongoing prompt checks, run sleek privacy install ' + id + ' and review the hook.'
      : '')
  )
}
