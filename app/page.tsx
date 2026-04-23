"use client";

import { useChat } from '@ai-sdk/react';
import { FormEvent, useMemo, useState } from 'react';
import AppSidebar from './components/AppSidebar';
import Bubble from './components/Bubble';
import LoadingBubble from './components/LoadingBubble';
import PromptSuggestionsRow from './components/PromptSuggestionsRow';

const Home = () => {
  const { messages, sendMessage, status, error } = useChat();
  const [input, setInput] = useState('');
  const noMessages = messages.length === 0;
  const isThinking = status === 'submitted' || status === 'streaming';

  const suggestions = [
    'What is BTMS?',
    'How does BTMS work?',
    'What are the benefits of BTMS?',
    'How to get started with BTMS?',
  ];

  const onSuggestionClick = (value: string) => {
    setInput(value);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      return;
    }
    sendMessage({ text: trimmed });
    setInput('');
  };

  const mappedMessages = useMemo(
    () =>
      messages.map((message) => ({
        ...message,
        text: message.parts
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('\n')
          .trim(),
      })),
    [messages],
  );

  const handleNewChat = () => {
    window.location.href = '/';
  };

  return (
    <div className="app-shell">
      <AppSidebar onNewChat={handleNewChat} />

      <div className="app-main">
        <main className="chat-stage">
          <header className="stage-header">
            <div className="stage-header-inner">
              <div>
                <p className="stage-eyebrow">Smart assistant</p>
                <h1 className="stage-title">How can we help?</h1>
              </div>
              <div className="stage-badge" title="Context from your vector index">
                <span className="stage-badge-dot" aria-hidden />
                Knowledge-linked
              </div>
            </div>
          </header>

          <section className="chat-panel" aria-live="polite">
            {noMessages ? (
              <div className="empty-state">
                <div className="empty-state-icon" aria-hidden>
                  <span />
                </div>
                <h2 className="empty-state-title">Start with a question</h2>
                <p className="empty-state-lead">
                  Choose a suggestion or describe what you need — answers are
                  grounded in your BTMS documentation.
                </p>
                <PromptSuggestionsRow
                  suggestions={suggestions}
                  onSelect={onSuggestionClick}
                />
              </div>
            ) : (
              <div className="message-list">
                {mappedMessages.map((message) => (
                  <Bubble
                    key={message.id}
                    role={message.role === 'user' ? 'user' : 'assistant'}
                    text={message.text}
                  />
                ))}
                {isThinking ? <LoadingBubble /> : null}
              </div>
            )}
          </section>

          <form className="composer" onSubmit={onSubmit}>
            <div className="composer-inner">
              <input
                className="composer-input"
                onChange={(event) => setInput(event.target.value)}
                value={input}
                placeholder="Ask about the Public app, POS, Inspector, Admin, or planned AI features…"
                aria-label="Message"
              />
              <button
                type="submit"
                className="composer-send"
                disabled={!input.trim()}
              >
                <span>Send</span>
                <svg
                  className="composer-send-icon"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
                </svg>
              </button>
            </div>
            {error ? (
              <p className="composer-error" role="alert">
                {error.message}. Check API keys and quotas.
              </p>
            ) : null}
          </form>
        </main>
      </div>
    </div>
  );
};

export default Home;