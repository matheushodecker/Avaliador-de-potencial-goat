// Histórico de análises salvo só neste aparelho (localStorage).

const KEY = 'goat.history.v1';
const MAX = 20;

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function write(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

/** Mais recente primeiro. */
export function list() {
  return read();
}

export function add(entry) {
  const items = [entry, ...read()].slice(0, MAX);
  // Se estourar a cota, vai descartando os mais antigos.
  while (items.length && !write(items)) items.pop();
}

export function clear() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
