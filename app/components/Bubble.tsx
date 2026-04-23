type BubbleProps = {
  role: 'user' | 'assistant';
  text: string;
};

const Bubble = ({ role, text }: BubbleProps) => {
  return (
    <article className={`bubble ${role}`}>
      <p className="role-label">{role === 'user' ? 'You' : 'BTMS BOT'}</p>
      <p className="bubble-text">{text || '...'}</p>
    </article>
  );
};

export default Bubble;
