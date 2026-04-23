const LoadingBubble = () => {
  return (
    <article className="bubble assistant">
      <p className="role-label">BTMS BOT</p>
      <p className="thinking-label">Thinking</p>
      <div className="typing-dots" aria-label="Assistant is typing">
        <span />
        <span />
        <span />
      </div>
      <div className="thinking-shimmer" />
    </article>
  );
};

export default LoadingBubble;
