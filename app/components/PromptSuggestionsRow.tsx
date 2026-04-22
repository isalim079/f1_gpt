type PromptSuggestionsRowProps = {
  suggestions: string[];
  onSelect: (value: string) => void;
};

const PromptSuggestionsRow = ({
  suggestions,
  onSelect,
}: PromptSuggestionsRowProps) => {
  return (
    <div className="suggestion-grid">
      {suggestions.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          className="suggestion-chip"
          onClick={() => onSelect(suggestion)}
        >
          {suggestion}
        </button>
      ))}
    </div>
  );
};

export default PromptSuggestionsRow;
