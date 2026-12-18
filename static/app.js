const form = document.querySelector('#form');
const button = document.querySelector('#generate');
const message = document.querySelector('#message');
const state = document.querySelector('#state');
let busy = false;
document.querySelectorAll('[data-prompt]').forEach(el => el.addEventListener('click', () => { document.querySelector('#prompt').value = el.dataset.prompt; }));
const referenceFiles = document.querySelector('#reference-files');
const referenceList = document.querySelector('#reference-list');
const referenceError = document.querySelector('#reference-error');
const clearReferences = document.querySelector('#clear-references');
let references = [];
let processing = Promise.resolve();
function renderReferences() {
  referenceList.replaceChildren();
  references.forEach((reference, index) => {
    const item = document.createElement('div'); item.className = 'reference-item';
    const preview = document.createElement('img'); preview.src = reference; preview.alt = `Reference image ${index + 1}`;
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Remove reference image ${index + 1}`);
    remove.addEventListener('click', () => { references.splice(index, 1); renderReferences(); });
    item.append(preview, remove); referenceList.append(item);
  });
  clearReferences.hidden = references.length === 0;
}
function prepareReference(file) {
  return new Promise((resolve, reject) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      reject(new Error('Choose PNG, JPEG or WebP images under 10 MB each.')); return;
    }
    const url = URL.createObjectURL(file), image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(32, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(32, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch (_) { reject(new Error('Could not prepare this image.')); }
      finally { URL.revokeObjectURL(url); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not open this image.')); };
    image.src = url;
  });
}
function addReferences(files) {
  const selected = Array.from(files);
  processing = processing.then(async () => {
    referenceError.textContent = '';
    for (const file of selected) {
      if (references.length >= 8) { referenceError.textContent = 'Use at most 8 reference images.'; break; }
      try { references.push(await prepareReference(file)); renderReferences(); }
      catch (error) { referenceError.textContent = error.message; }
    }
  });
}
referenceFiles.addEventListener('change', () => { addReferences(referenceFiles.files); referenceFiles.value = ''; });
clearReferences.addEventListener('click', () => { references = []; renderReferences(); referenceError.textContent = ''; });
document.addEventListener('paste', event => {
  const files = Array.from(event.clipboardData?.items || []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
  if (files.length) { event.preventDefault(); addReferences(files); }
});
for (const target of [document.querySelector('#references'), document.querySelector('#prompt')]) {
  target.addEventListener('dragover', event => { if (Array.from(event.dataTransfer.types).includes('Files')) { event.preventDefault(); target.classList.add('dropping'); } });
  target.addEventListener('dragleave', () => target.classList.remove('dropping'));
  target.addEventListener('drop', event => { target.classList.remove('dropping'); if (event.dataTransfer.files.length) { event.preventDefault(); addReferences(event.dataTransfer.files); } });
}
async function refreshStatus() {
  try { const response = await fetch('/api/status'); const data = await response.json(); state.textContent = data.state.toUpperCase(); } catch (_) { state.textContent = 'OFFLINE'; }
}
form.addEventListener('submit', async event => {
  event.preventDefault(); if (busy) return;
  busy = true; button.disabled = true; message.className = 'message'; message.textContent = 'Creating your image. The first run may take longer while the model loads.';
  const [width, height] = document.querySelector('#size').value.split('x').map(Number);
  try {
    await processing;
    const response = await fetch('/api/generate', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({prompt: document.querySelector('#prompt').value, width, height, seed: document.querySelector('#seed').value, images: references})});
    const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Generation failed.');
    const image = document.querySelector('#image'); image.src = data.url; image.hidden = false; document.querySelector('#placeholder').hidden = true;
    const download = document.querySelector('#download'); download.href = data.url; download.hidden = false;
    document.querySelector('#meta').textContent = `SEED ${data.seed} · ${(data.elapsed_ms / 1000).toFixed(1)}S · ${data.peak_vram_mb} MB VRAM`;
    message.textContent = 'Your image is ready.';
  } catch (error) { message.className = 'message error'; message.textContent = error.message; }
  finally { busy = false; button.disabled = false; refreshStatus(); }
});
refreshStatus(); setInterval(refreshStatus, 3000);
