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
    'Who are the top contenders this season?',
    'Explain F1 tire strategy like I am new.',
    'What made Senna so iconic?',
    'How does DRS impact overtaking?',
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
            <p className="eyebrow">F1 Research Assistant</p>
            <h1>F1GPT</h1>
          </div>
        </header>

        <section className="chat-body" aria-live="polite">
          {noMessages ? (
            <div className="empty-state">
              <h2>How can I help you today?</h2>
              <p>
                Ask race strategy, standings, team performance, or historical
                comparisons.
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

        <form className="input-row" onSubmit={onSubmit}>
          <input
            className="question-box"
            onChange={(event) => setInput(event.target.value)}
            value={input}
            placeholder="Ask about drivers, teams, circuits, or race strategy..."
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