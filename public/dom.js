// Small DOM helpers shared by every view.
export const byId = id => document.getElementById(id);

// Text is always set as text, never as markup. null, undefined and false mean "no text".
export function element(tag, text, className) {
  const created = document.createElement(tag);
  if (text != null && text !== false) created.textContent = text;
  if (className) created.className = className;
  return created;
}
export function button(label, className, handler) {
  const created = element('button', label, className);
  created.addEventListener('click', handler);
  return created;
}


