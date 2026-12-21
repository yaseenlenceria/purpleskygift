const form = document.getElementById('giftForm');
const fields = document.getElementById('giftFields');
const submitButton = document.getElementById('submitBtn');
const retryButton = document.getElementById('retryBtn');
const statusBox = document.getElementById('statusBox');
const giftCards = document.querySelectorAll('.gift-card');
const nameInput = document.getElementById('name');
const locationInput = document.getElementById('location');
const noteInput = document.getElementById('note');
const liveSignature = document.getElementById('liveSignature');

const params = new URLSearchParams(window.location.search);
let selectedTier = 20;

function updateButtonLabel() {
  submitButton.textContent = `Send My Christmas Gift 🎄 ($${selectedTier})`;
}

function updateSignature() {
  if (!liveSignature) return;
  const n = nameInput?.value.trim() || '';
  const loc = locationInput?.value.trim() || '';
  const txt = noteInput?.value.trim() || '';
  if (n || loc || txt) {
    const parts = [n || 'With holiday love', loc].filter(Boolean).join(', ');
    liveSignature.textContent = `— ${parts}`;
    liveSignature.classList.add('visible');
  } else {
    liveSignature.textContent = '';
    liveSignature.classList.remove('visible');
  }
}

giftCards.forEach((card) => {
  card.addEventListener('click', () => {
    giftCards.forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedTier = Number(card.dataset.tier || 20);
    updateButtonLabel();
  });
});

nameInput?.addEventListener('input', updateSignature);
locationInput?.addEventListener('input', updateSignature);
noteInput?.addEventListener('input', updateSignature);

let attempt = params.get('attempt');
let action = params.get('checkout');
let sessionId = params.get('session_id') || (attempt ? localStorage.getItem(`ps_gift_${attempt}`) : null);

function showStatus(style, message, focus = false) {
  statusBox.className = `status ${style}`;
  statusBox.textContent = message;
  if (focus) statusBox.focus();
}

async function checkout(payload) {
  let response, result;
  try {
    response = await fetch('/api/gift-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    result = await response.json();
  } catch {
    throw new Error('Checkout is temporarily unavailable. Please try again.');
  }
  if (!response.ok) throw new Error(result.error || 'Checkout is temporarily unavailable. Please try again.');
  return result;
}

function clearReturn() {
  if (attempt) localStorage.removeItem(`ps_gift_${attempt}`);
  history.replaceState(null, '', window.location.pathname);
  action = null;
  attempt = null;
  sessionId = null;
}

function displayResult(state) {
  retryButton.hidden = true;
  if (state === 'received') {
    form.reset();
    form.hidden = true;
    showStatus(
      'ok',
      'Christmas gift received! Thank you from the bottom of my heart for your kindness. Wishing you a warm, joyful holiday! 🎄💜',
      true,
    );
    return;
  }
  if (state === 'expired') {
    const cancelled = action === 'cancel';
    clearReturn();
    form.hidden = false;
    fields.disabled = false;
    showStatus(
      'err',
      cancelled
        ? 'Checkout was canceled. Nothing was charged.'
        : 'This checkout is no longer available. Check your Stripe receipt before trying again.',
      true,
    );
    return;
  }
  form.hidden = true;
  retryButton.hidden = false;
  showStatus('pending', 'Payment isn’t confirmed yet. Check again in a moment and don’t pay a second time.', true);
}

async function checkReturn() {
  form.hidden = true;
  retryButton.hidden = true;
  showStatus('pending', action === 'cancel' ? 'Closing checkout…' : 'Checking your gift payment…');
  try {
    displayResult((await checkout({ attempt, action, session_id: sessionId })).state);
  } catch {
    retryButton.hidden = false;
    showStatus('err', 'We couldn’t verify your payment yet. Please check again in a moment.', true);
  }
}

form.addEventListener('input', () => { attempt = null; });

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  attempt ??= crypto.randomUUID();
  const payload = Object.fromEntries(new FormData(form));
  payload.gift_tier = selectedTier;
  payload.shoutout_consent = Boolean(payload.shoutout_consent);
  fields.disabled = true;
  submitButton.textContent = 'Preparing Your Gift…';
  showStatus('pending', 'Opening your secure Stripe gift checkout…');

  try {
    const result = await checkout({ ...payload, action: 'start', attempt });
    if (result.session_id) {
      sessionId = result.session_id;
      localStorage.setItem(`ps_gift_${attempt}`, sessionId);
    }
    if (result.url) {
      window.location.assign(result.url);
      return;
    }
    if (result.state === 'pending') {
      action = 'confirm';
      history.replaceState(null, '', `?checkout=confirm&attempt=${attempt}${sessionId ? `&session_id=${sessionId}` : ''}`);
    }
    displayResult(result.state);
  } catch (error) {
    showStatus('err', error.message || 'Checkout is temporarily unavailable. Please try again.', true);
  } finally {
    fields.disabled = false;
    updateButtonLabel();
  }
});

retryButton.addEventListener('click', checkReturn);

if (attempt && ['confirm', 'cancel'].includes(action)) {
  checkReturn();
} else {
  fields.disabled = false;
}
