/** Commands occupy a whole recognition result, never a substring of dialogue. */
export function parseDictation(text, commands = false) {
  const value = text.trim();
  if (!value) return null;
  if (!commands) return { kind: 'text', text: value };
  if (/^literal\s+/i.test(value)) return { kind: 'text', text: value.replace(/^literal\s+/i, '') };
  const command = value.replace(/[.!?]+$/, '').trim();
  if (/^new (?:paragraph|line)$/i.test(command)) return { kind: 'paragraph' };
  const plain = {
    'new scene': 'sceneHeading', 'action': 'action', 'dialogue': 'dialogue',
    'parenthetical': 'parenthetical', 'transition': 'transition',
  };
  const type = plain[command.toLowerCase()];
  if (type) return { kind: 'element', type, text: '' };
  const character = command.match(/^character\s+(.+)$/i);
  if (character) return { kind: 'element', type: 'character', text: character[1].toLocaleUpperCase() };
  return { kind: 'text', text: value };
}
