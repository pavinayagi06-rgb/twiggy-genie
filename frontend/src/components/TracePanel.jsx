import React, { useState } from 'react';
import { Terminal, ChevronDown, ChevronRight } from 'lucide-react';

export default function TracePanel({ traces }) {
  const [expanded, setExpanded] = useState({});

  const toggle = (idx) => setExpanded((prev) => ({ ...prev, [idx]: !prev[idx] }));

  return (
    <div className="side-scroll" id="mcp-trace-panel">
      <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
        Live execution trace of every call sent to the official Twiggy Genie MCP stdio server.
      </div>

      {(!traces || traces.length === 0) && (
        <div className="empty-state">
          <Terminal size={20} style={{ opacity: 0.4, marginBottom: 6 }} />
          <div>No MCP tool calls yet. Send a message to watch the agent orchestrate tools live.</div>
        </div>
      )}

      {traces.map((t, idx) => {
        const isOpen = Boolean(expanded[idx]);
        return (
          <div key={`${t.tool}-${idx}`} className={`trace-item ${t.status === 'error' ? 'error' : ''}`}>
            <div className="trace-head">
              <span className="trace-name">
                {idx + 1}. {t.tool}()
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className={`tag ${t.status === 'error' ? 'tag-nonveg' : 'tag-veg'}`}>
                  {t.status === 'error' ? 'blocked' : 'ok'}
                </span>
                <span className="trace-ms">{t.duration_ms}ms</span>
              </div>
            </div>
            <div className="trace-summary">{t.summary}</div>
            <button
              type="button"
              onClick={() => toggle(idx)}
              style={{
                border: 'none',
                background: 'none',
                padding: 0,
                fontSize: '0.7rem',
                color: 'var(--accent)',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                alignSelf: 'flex-start',
              }}
            >
              {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {isOpen ? 'Hide arguments' : 'View arguments'}
            </button>
            {isOpen && (
              <pre className="trace-args">{JSON.stringify(t.arguments || {}, null, 2)}</pre>
            )}
          </div>
        );
      })}
    </div>
  );
}
