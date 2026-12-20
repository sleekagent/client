// Only these exact executables may be passed to spawn. GUI guides never launch processes.
export const agents = Object.freeze({
  claude: 'Claude Code',
  codex: 'Codex CLI',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  copilot: 'GitHub Copilot CLI',
  'cursor-agent': 'Cursor Agent CLI',
  aider: 'Aider',
  goose: 'Goose',
  qwen: 'Qwen Code',
  agy: 'Antigravity CLI',
  hermes: 'Hermes',
  openclaw: 'OpenClaw',
  cline: 'Cline CLI',
  kilo: 'Kilo Code CLI',
})
export const savers = ['claude', 'codex', 'gemini']
export const guides = {
  'Claude Desktop':
    'Check the approved desktop route. Local Code sessions can share CLI hooks. The --redact launch option applies only to that CLI process.',
  'Codex app':
    'Check the approved desktop route. Review trusted hooks for local sessions. Local commands do not cover cloud orchestration.',
  'Antigravity Desktop':
    'Check the desktop route separately. The optional sleek privacy install agy hook can also run in the CLI and IDE. Review it in each client.',
  'Cursor editor': 'Set HTTP Proxy in user settings. Restart Cursor and verify Agent separately.',
  'VS Code · Copilot, Cline, Continue':
    'Open user settings and search for HTTP Proxy. Check the extension’s network settings too.',
  Windsurf: 'Use the editor’s proxy settings and restart. Verify Cascade separately.',
  'ChatGPT Desktop':
    'Use automatic routing where the app permits it. Browser and desktop hosts differ from API hosts.',
}
export function clientList() {
  return [
    ...Object.entries(agents).map(
      ([id, name]) =>
        name +
        '   sleek launch --relay ' +
        id +
        (savers.includes(id) ? '   · optional sleek hooks install ' + id : ''),
    ),
    'Start the local relay first. Proxy support varies. Set exact provider hosts in Advanced or use automatic routing.',
    'Run sleek privacy for local checks and client-specific privacy settings.',
    'Editor HTTP proxy   http://127.0.0.1:17890',
    ...Object.entries(guides).map(([name, guide]) => name + '   ' + guide),
  ].join('\n')
}
