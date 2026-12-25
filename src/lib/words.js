// The words a page's scripts write. English is the key itself; Words.astro adds the Portuguese on a Portuguese page,
// so nobody downloads a language they don't read.
const words = {};

export const addWords = (more) => { Object.assign(words, more); };

/** One message in the language of `dictionary`, with its {placeholders} filled in. */
export function say(dictionary, message, values = {}) {
  const text = Object.hasOwn(dictionary, message) ? dictionary[message] : message;
  return text.replace(/\{(\w+)\}/g, (placeholder, key) => Object.hasOwn(values, key) ? String(values[key]) : placeholder);
}

export const t = (message, values) => say(words, message, values);
