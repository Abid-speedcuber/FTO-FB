import React from 'react';

export default function ScrambleInput({ value, onValueChange, ...props }) {
  return <input {...props} className="scramble-input" type="text" value={value}
    autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Scramble"
    onChange={(event) => onValueChange(event.target.value)}
    onPaste={(event) => {
      const pasted = event.clipboardData.getData('text/plain');
      if (!/[\r\n\t]/.test(pasted)) return;
      event.preventDefault();
      const input = event.currentTarget, start = input.selectionStart ?? value.length,
        end = input.selectionEnd ?? value.length, normalized = pasted.replace(/\s+/g, ' ');
      onValueChange(value.slice(0, start) + normalized + value.slice(end));
      requestAnimationFrame(() => input.setSelectionRange(start + normalized.length, start + normalized.length));
    }} />;
}
