'use client';

// Search box with a clear button: the × appears once there is text, and pressing it makes the text dissolve
// (fade and blur away) before the box empties and keeps focus, so you can type the next search straight away.
import { useEffect, useRef, useState } from 'react';

const DISSOLVE_MS = 240;

export default function ClearableSearch({ name, placeholder, defaultValue = '' }: { name: string; placeholder: string; defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [clearing, setClearing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!clearing) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(
      () => {
        setValue('');
        setClearing(false);
        inputRef.current?.focus();
      },
      reduced ? 0 : DISSOLVE_MS,
    );
    return () => clearTimeout(timer);
  }, [clearing]);

  const showClear = value.length > 0 && !clearing;
  return (
    <div className="relative">
      <input
        ref={inputRef}
        name={name}
        className={`input input-clearable ${clearing ? 'input-dissolve' : ''}`}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        autoComplete="off"
      />
      <button
        type="button"
        className={`input-clear ${showClear ? 'input-clear-shown' : ''}`}
        onClick={() => setClearing(true)}
        aria-label="Clear search"
        aria-hidden={!showClear}
        tabIndex={showClear ? 0 : -1}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5 5l6 6M11 5l-6 6" />
        </svg>
      </button>
    </div>
  );
}
