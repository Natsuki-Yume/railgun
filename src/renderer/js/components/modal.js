// Simple in-page modal: overlay + dialog box. Closes on overlay click, the built-in close
// button, or Escape. Returns { close, bodyEl } — bodyEl is the .modal-body element, so
// callers with interactive content (forms, buttons) can query into it and attach their
// own listeners after opening.
export function openModal({ title, bodyHtml }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true">
      <div class="modal-header">
        <h2>${title}</h2>
        <button class="modal-close" title="Close">&times;</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>`;
  document.body.appendChild(overlay);

  function close() {
    document.removeEventListener('keydown', onKeydown);
    overlay.remove();
  }

  function onKeydown(e) {
    if (e.key === 'Escape') close();
  }

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('.modal-close').addEventListener('click', close);
  document.addEventListener('keydown', onKeydown);

  return { close, bodyEl: overlay.querySelector('.modal-body') };
}
