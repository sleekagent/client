// Local hints and a bounded list of possible instruction sources, not a claim
// that each client loads every listed file. No discovery of installed apps.
// "telemetry" applies to every Sleek launch. The other env and args apply
// only to --privacy or Claude's --redact, including custom trace controls.
const project = ['AGENTS.md']
// Also used for the explicit, persistent user-profile opt-out. Keep these
// separate from unrelated session choices such as history and Git context.
export const claudeDiagnostics = {
  CLAUDE_CODE_ENABLE_TELEMETRY: '0',
  CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: '0',
  ENABLE_ENHANCED_TELEMETRY_BETA: '0',
  OTEL_LOG_USER_PROMPTS: '0',
  OTEL_LOG_ASSISTANT_RESPONSES: '0',
  OTEL_LOG_TOOL_CONTENT: '0',
  OTEL_LOG_TOOL_DETAILS: '0',
  OTEL_LOG_RAW_API_BODIES: '0',
  OTEL_LOG_MANAGED_SETTINGS: '0',
}
export const codexDiagnostics = {
  log_user_prompt: false,
  log_agent_responses: false,
  log_guardian_assessments: false,
  log_sse_deltas: false,
  'tool_result.max_bytes': 0,
  exporter: 'none',
  trace_exporter: 'none',
  metrics_exporter: 'none',
}

export const profiles = {
  claude: {
    files: ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', '.claude/CLAUDE.local.md', '.claude/rules'],
    telemetry: { env: { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' } },
    env: {
      DISABLE_FEEDBACK_COMMAND: '1',
      CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1',
      CLAUDE_CODE_ENABLE_FEEDBACK_SURVEY_FOR_OTEL: '0',
      ...claudeDiagnostics,
      CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
      CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1',
    },
    detail:
      'Opts out of metrics and error reports. With --privacy or --redact, also disables feedback, diagnostic exports, the initial Git snapshot and inline file expansion. For one-shot use, add -p --no-session-persistence. Remote Control may be unavailable.',
  },
  codex: {
    files: [...project, 'AGENTS.override.md'],
    telemetry: { args: ['-c', 'analytics.enabled=false'] },
    args: [
      ...Object.entries(codexDiagnostics).flatMap(([key, value]) => [
        '-c',
        'otel.' + key + '=' + JSON.stringify(value),
      ]),
      '-c',
      'feedback.enabled=false',
      '-c',
      'history.persistence="none"',
    ],
    detail:
      'Opts out of analytics. With --privacy, also limits sensitive log fields and requests no log, trace or metric exports, feedback or command history. Session transcripts can persist. For one-shot use, run exec --ephemeral.',
  },
  gemini: {
    files: ['GEMINI.md'],
    telemetry: { env: { GEMINI_TELEMETRY_ENABLED: 'false', GEMINI_TELEMETRY_LOG_PROMPTS: 'false' } },
    detail:
      'Opts out of OpenTelemetry and prompt logging. Usage statistics are separate. Run sleek privacy telemetry-off gemini to disable them in your user settings. Review workspace overrides and extensions.',
  },
  opencode: {
    files: [...project, 'CLAUDE.md'],
    detail:
      'With --privacy, removes inherited OTLP destinations from the CLI. Check any running service, plugins, sharing and global instructions separately.',
  },
  copilot: {
    files: [...project, '.github/copilot-instructions.md', '.github/instructions', 'CLAUDE.md', 'GEMINI.md'],
    telemetry: { args: ['--disable-client-telemetry'] },
    env: {
      COPILOT_OTEL_ENABLED: 'false',
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT: 'NO_CONTENT',
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'false',
    },
    detail:
      'Opts out of first-party CLI telemetry. With --privacy, also removes inherited collector and trace file destinations. Server-side activity is separate.',
  },
  'cursor-agent': {
    files: [...project, '.cursorrules', '.cursor/rules'],
    detail:
      'Review Privacy Mode, rules and tool permissions. Check terminal access independently of editor ignore files.',
  },
  aider: {
    files: ['CONVENTIONS.md', ...project],
    telemetry: { args: ['--no-analytics'] },
    detail:
      'Disables session analytics. Review the repository map, files added with /read, chat and input history and Git attribution.',
  },
  goose: {
    files: [...project, '.goosehints'],
    telemetry: { env: { GOOSE_TELEMETRY_ENABLED: 'false' } },
    env: { OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'false' },
    detail:
      'Opts out of usage analytics. With --privacy, also disables OpenTelemetry export and message capture. Check extensions and stored sessions.',
  },
  qwen: {
    files: ['QWEN.md', ...project],
    telemetry: {
      env: {
        QWEN_USAGE_STATISTICS_ENABLED: 'false',
        QWEN_TELEMETRY_ENABLED: 'false',
        QWEN_TELEMETRY_LOG_PROMPTS: 'false',
        QWEN_TELEMETRY_INCLUDE_SENSITIVE_SPAN_ATTRIBUTES: 'false',
      },
    },
    detail:
      'Opts out of usage statistics, OpenTelemetry, prompt logging and sensitive span fields. Review custom commands, sessions and delegated tasks.',
  },
  agy: {
    files: ['GEMINI.md', '.agents/rules', '.agent/rules'],
    detail:
      'Turn off Enable Telemetry in account settings. Mask before pasting. Even a blocked prompt can be saved in a local transcript. Global hooks are shared with the app and IDE.',
  },
  hermes: {
    files: [...project, 'SOUL.md', '.cursorrules', 'CLAUDE.md'],
    detail:
      'Check profile memory, scheduled tasks and gateway recipients. Gateway ID redaction is limited to certain channels.',
  },
  openclaw: {
    telemetry: { env: { DO_NOT_TRACK: '1', CLAWHUB_DISABLE_TELEMETRY: '1' } },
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
      'Opts out of feature statistics, installation counts and ClawHub reporting. With --privacy, also requests no OpenTelemetry export. Updates still run. Configure existing gateways separately.',
  },
  cline: {
    files: [...project, '.clinerules'],
    telemetry: { env: { CLINE_TELEMETRY_DISABLED: '1' } },
    detail:
      'Requests the Cline telemetry opt-out. Review .clineignore, included context, task history, the selected provider and auto-approval settings.',
  },
  kilo: {
    files: [...project, '.kilocoderules', '.kilocode/rules'],
    telemetry: { env: { KILO_TELEMETRY_LEVEL: 'off' } },
    detail:
      'Opts out of product telemetry. With --privacy, also removes inherited OTLP destinations. Review Desktop crash reporting separately.',
  },
}

export const editorPrivacy = {
  'Claude Desktop':
    'For local Code sessions sharing your CLI settings, use sleek privacy telemetry-off claude. Check app diagnostics, connectors and Remote Control separately. Chat and Cowork have different controls.',
  'Codex app':
    'Use sleek privacy telemetry-off codex for the shared local profile. Restart and review hooks, memory and Data Controls. Cloud sessions and app crash reports need separate checks.',
  'Antigravity Desktop':
    'In Settings → Account, turn off Enable Telemetry. Review browser permissions and shared hooks. Mask before pasting because local transcripts can include blocked prompts.',
  'Cursor editor':
    'Review Privacy Mode, indexing exclusions and project rules. Check terminal and MCP access separately.',
  'VS Code · Copilot, Cline, Continue':
    'Set telemetry.telemetryLevel to off. Check Copilot content capture, Cline and Continue telemetry and model providers separately.',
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
    (profile.telemetry ? 'Sleek launch · ' : 'No automatic product telemetry switch. ') +
    profile.detail +
    (Object.hasOwn(promptEvents, id)
      ? ' For ongoing prompt checks, run sleek privacy install ' + id + ' and review the hook.'
      : '')
  )
}
