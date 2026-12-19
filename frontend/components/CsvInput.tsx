import { useEffect, useRef, useState } from 'react';

interface CsvInputProps {
  id?: string;
  ariaLabel?: string;
  values: string[];
  onCommit: (values: string[]) => void;
  placeholder?: string;
  className?: string;
  /** Applied to every item, e.g. strip a leading '#'. */
  mapItem?: (item: string) => string;
}

/**
 * Comma-separated list input that keeps the raw text while typing.
 * Parsing on every keystroke (split/trim/join) ate commas and spaces, making it
 * impossible to type a second item or a multi-word tag.
 */
export function CsvInput({
  id,
  ariaLabel,
  values,
  onCommit,
  placeholder,
  className,
  mapItem,
}: CsvInputProps) {
  const [draft, setDraft] = useState(values.join(', '));
  const focusedRef = useRef(false);

  const parse = (raw: string) =>
    raw
      .split(',')
      .map((s) => (mapItem ? mapItem(s.trim()) : s.trim()))
      .filter(Boolean);

  useEffect(() => {
    if (!focusedRef.current) setDraft(values.join(', '));
  }, [values]);

  return (
    <input
      id={id}
      type="text"
      aria-label={ariaLabel}
      value={draft}
      placeholder={placeholder}
      className={className}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        onCommit(parse(e.target.value));
      }}
      onBlur={() => {
        focusedRef.current = false;
        setDraft(parse(draft).join(', '));
      }}
    />
  );
}
