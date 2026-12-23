import type { ToolTraceEntry } from '../../state/ChatContext'

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function displayName(name: string): string {
  return name === 'ask_clarification' ? 'Clarify' : name
}

export default function ToolTrace({ entries }: { entries: ToolTraceEntry[] }) {
  if (entries.length === 0) return null

  return (
    <div className="tool-trace" aria-label="Tool calls">
      <div className="tool-trace-title">Tool calls</div>
      {entries.map((entry) => {
        const statusClass =
          entry.status === 'error' ? 'error' : entry.status === 'running' ? 'running' : 'ok'
        const argsPreview = JSON.stringify(entry.arguments)
        return (
          <details key={entry.callId} className={`tool-entry ${statusClass}`} open={entry.status === 'error'}>
            <summary>
              <span className={`tool-status ${statusClass}`} aria-hidden="true">
                {entry.status === 'running' ? '…' : entry.status === 'error' ? '!' : '✓'}
              </span>
              <span className="tool-name">{displayName(entry.name)}</span>
              {entry.durationMs !== undefined && <span className="tool-duration">{entry.durationMs} ms</span>}
              {entry.errorCode && <span className="tool-error-code">{entry.errorCode}</span>}
              <span className="tool-args-preview">
                {argsPreview.length > 52 ? `${argsPreview.slice(0, 52)}…` : argsPreview}
              </span>
            </summary>
            <div className="tool-detail">
              <div className="tool-label">Arguments</div>
              <pre>{pretty(entry.arguments)}</pre>
              {entry.result !== undefined && (
                <>
                  <div className="tool-label">{entry.status === 'error' ? 'Error' : 'Result'}</div>
                  <pre>{pretty(entry.result)}</pre>
                </>
              )}
            </div>
          </details>
        )
      })}
    </div>
  )
}
