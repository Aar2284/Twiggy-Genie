import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MessageBubble from '../src/components/chat/MessageBubble'
import type { MessageThreadItem } from '../src/state/ChatContext'

function assistantMessage(content: string): MessageThreadItem {
  return {
    kind: 'message',
    id: 'm1',
    role: 'assistant',
    content,
    toolCalls: [],
    createdAt: '2026-12-22T10:00:00.000Z',
  }
}

describe('Genie markdown rendering', () => {
  it('renders headings, lists, inline code, bold text, and line breaks', () => {
    const { container } = render(
      <MessageBubble
        item={assistantMessage(
          '## Dinner ideas\n\nTry **paneer** with `raita`.\n\n- First item\n- Second item\n\n1. One\n2. Two\n\nLine one\nLine two',
        )}
      />,
    )

    expect(container.querySelector('h4')?.textContent).toBe('Dinner ideas')
    expect(container.querySelector('strong')?.textContent).toBe('paneer')
    expect(container.querySelector('code')?.textContent).toBe('raita')
    expect(container.querySelectorAll('ul li')).toHaveLength(2)
    expect(container.querySelectorAll('ol li')).toHaveLength(2)
    expect(container.querySelectorAll('br')).toHaveLength(1)
  })

  it('renders fenced code blocks and blockquotes', () => {
    const { container } = render(
      <MessageBubble
        item={assistantMessage('> Keep it light\n\n```\n{ "eta": 20 }\n```')}
      />,
    )

    expect(container.querySelector('blockquote')?.textContent).toContain('Keep it light')
    expect(container.querySelector('pre code')?.textContent).toContain('"eta": 20')
  })
})
