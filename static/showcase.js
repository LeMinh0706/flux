const PAGE_SIZE = 20;
const gallery = document.getElementById('gallery');
const count = document.getElementById('count');
const previous = document.getElementById('previous');
const next = document.getElementById('next');
const pageNumber = document.getElementById('page-number');
let cursors = [null], page = 0, nextCursor = null, loading = false, shown = 0;

function addCard({url, created_at, width, height}) {
  shown += 1;
  const card = document.createElement('figure'); card.className = 'gallery-card';
  const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
  const image = document.createElement('img'); image.src = url; image.alt = `Generated image ${shown}`; image.loading = 'lazy';
  // Reserve the image's space before it loads, so unloaded cards do not
  // collapse and make the next page look visible.
  if (width && height) { image.width = width; image.height = height; } else image.style.aspectRatio = '1';
  const caption = document.createElement('figcaption');
  const date = document.createElement('span'); date.textContent = new Date(created_at * 1000).toLocaleString();
  const label = document.createElement('span'); label.textContent = 'VIEW IMAGE ↗';
  link.append(image); caption.append(date, label); card.append(link, caption); gallery.append(card);
}

async function loadPage(targetPage) {
  if (loading) return;
  loading = true; previous.disabled = true; next.disabled = true;
  document.getElementById('error').textContent = '';
  try {
    const params = new URLSearchParams({limit: PAGE_SIZE});
    if (cursors[targetPage]) params.set('cursor', cursors[targetPage]);
    const response = await fetch(`/api/showcase?${params}`);
    if (!response.ok) throw new Error('Could not load your images.');
    const data = await response.json();
    gallery.replaceChildren(); shown = targetPage * PAGE_SIZE;
    data.images.forEach(addCard);
    page = targetPage; nextCursor = data.next_cursor;
    cursors = cursors.slice(0, page + 1);
    if (nextCursor) cursors.push(nextCursor);
    count.textContent = `${data.total} ${data.total === 1 ? 'IMAGE' : 'IMAGES'}`;
    pageNumber.textContent = `Page ${page + 1}`;
    document.getElementById('empty').hidden = data.total !== 0;
  } catch (error) {
    document.getElementById('error').textContent = error.message;
  } finally {
    loading = false; previous.disabled = page === 0; next.disabled = !nextCursor;
  }
}
previous.addEventListener('click', () => loadPage(page - 1));
next.addEventListener('click', () => { if (nextCursor) loadPage(page + 1); });
loadPage(0);
