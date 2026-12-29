// A file picker that also accepts drag and drop.
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';

export function dropzoneHTML({ name, iconName, title, note, accept }) {
  return `<label class="dropzone" data-drop="${name}">
      <input type="file" class="sr-only" accept="${esc(accept)}" data-file="${name}"/>
      <span class="dropzone-icon">${icon(iconName, 26)}</span>
      <span class="dropzone-title">${esc(title)}</span>
      <span class="dropzone-note">${esc(note)}</span>
    </label>`;
}

export function mountDropzone(root, name, onFile) {
  const zone = root.querySelector(`[data-drop="${name}"]`);
  const input = root.querySelector(`[data-file="${name}"]`);
  const hover = (on) => (e) => {
    e.preventDefault();
    zone.classList.toggle('is-over', on);
  };
  zone.addEventListener('dragover', hover(true));
  zone.addEventListener('dragleave', hover(false));
  zone.addEventListener('drop', (e) => {
    hover(false)(e);
    if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]);
  });
  input.addEventListener('change', () => {
    if (input.files[0]) onFile(input.files[0]);
    input.value = ''; // so the same file can be chosen again
  });
}
