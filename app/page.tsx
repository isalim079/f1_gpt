"use client";

import { useChat } from '@ai-sdk/react';
import { FormEvent, useMemo, useState } from 'react';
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

  return (
    <main className="page-shell">
      <section className="chat-card">
        <header className="topbar">
          <div>
            <p className="eyebrow">BTMS Assistant</p>
            <h1>BTMS BOT</h1>
          </div>
        </header>

        <section className="chat-body" aria-live="polite">
          {noMessages ? (
            <div className="empty-state">
              <h2 style={{marginBottom: '16px'}}>How can I help you today?</h2>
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

        <form className="input-row" onSubmit={onSubmit}>
          <input
            className="question-box"
            onChange={(event) => setInput(event.target.value)}
            value={input}
            placeholder="Ask about the Public app, POS, Inspector, Admin, or planned AI features..."
          />
          <button type="submit" className="send-button" disabled={!input.trim()}>
            Send
          </button>
        </form>
        {error ? (
          <p className="error-text">
            Request failed: {error.message}. Check Gemini quota/billing.
          </p>
        ) : null}
      </section>
    </main>
  );
};

export default Home;