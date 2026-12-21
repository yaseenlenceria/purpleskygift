const form = document.getElementById('giftForm');
const fields = document.getElementById('giftFields');
const submitButton = document.getElementById('submitBtn');
const retryButton = document.getElementById('retryBtn');
const statusBox = document.getElementById('statusBox');
const giftCards = document.querySelectorAll('.gift-card');
const giftGrid = document.getElementById('giftGrid');
const changeGiftBtn = document.getElementById('changeGiftBtn');
const detailsSection = document.getElementById('detailsSection');
const heroEmoji = document.getElementById('heroEmoji');

const TIER_LABELS = {
  10: 'Send Purple Star ✨ ($10)',
  20: 'Send Cozy Holiday Gift 🎁 ($20)',
  50: 'Send Golden Purple Crown 👑 ($50)',
};

const params = new URLSearchParams(window.location.search);
let selectedTier = 20;

// Animated twinkling stars + gentle Christmas snow
(function initSky() {
  const canvas = document.getElementById('skyCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w, h;
  const particles = [];

  function resize() {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  for (let i = 0; i < 75; i++) {
    particles.push({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() * 2 + 0.6,
      vy: Math.random() * 0.35 + 0.12,
      vx: (Math.random() - 0.5) * 0.2,
      alpha: Math.random() * 0.7 + 0.2,
      gold: i % 4 === 0,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function frame(t) {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      p.y += p.vy;
      p.x += p.vx;
      if (p.y > h + 4) { p.y = -4; p.x = Math.random() * w; }
      if (p.x > w + 4) p.x = -4;
      if (p.x < -4) p.x = w + 4;
      const pulse = 0.65 + 0.35 * Math.sin(t * 0.002 + p.phase);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.gold
        ? `rgba(255, 217, 125, ${p.alpha * pulse})`
        : `rgba(232, 214, 255, ${p.alpha * pulse})`;
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

function updateButtonLabel() {
  submitButton.textContent = TIER_LABELS[selectedTier] || `Send Gift 💜 ($${selectedTier})`;
}

function spawnSparkles(el) {
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 3;
  for (let i = 0; i < 12; i++) {
    const dot = document.createElement('span');
    dot.className = 'sparkle-dot';
    const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.3;
    const dist = 42 + Math.random() * 44;
    dot.style.left = `${cx}px`;
    dot.style.top = `${cy}px`;
    dot.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
    dot.style.setProperty('--ty', `${Math.sin(angle) * dist}px`);
    dot.style.background = i % 2 === 0 ? '#ffd97d' : '#d2a8ff';
    dot.style.boxShadow = `0 0 8px ${i % 2 === 0 ? '#ffd97d' : '#b78aff'}`;
    document.body.appendChild(dot);
    setTimeout(() => dot.remove(), 800);
  }
}

function selectGift(card) {
  selectedTier = Number(card.dataset.tier || 20);
  spawnSparkles(card);
  giftGrid?.classList.add('focused');
  giftCards.forEach((c) => {
    const isThis = c === card;
    c.classList.toggle('active', isThis);
    c.classList.toggle('expanded', isThis);
    c.classList.toggle('is-hidden', !isThis);
  });
  changeGiftBtn?.classList.add('visible');
  detailsSection?.classList.add('visible');
  if (heroEmoji && card.dataset.emoji) {
    heroEmoji.textContent = card.dataset.emoji;
    heroEmoji.classList.remove('pop');
    void heroEmoji.offsetWidth;
    heroEmoji.classList.add('pop');
  }
  updateButtonLabel();
  setTimeout(() => {
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, 120);
}

function resetGiftSelection() {
  giftGrid?.classList.remove('focused');
  giftCards.forEach((c) => {
    c.classList.remove('active', 'expanded', 'is-hidden');
  });
  changeGiftBtn?.classList.remove('visible');
  detailsSection?.classList.remove('visible');
  if (heroEmoji) heroEmoji.textContent = '🎁';
}

giftCards.forEach((card) => {
  card.addEventListener('click', () => selectGift(card));
});

changeGiftBtn?.addEventListener('click', resetGiftSelection);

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
