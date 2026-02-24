const policies = [
  'Protect your eKey credentials; sharing credentials is prohibited.',
  'Use access only for approved NVC and partner activities.',
  'Do not hold doors open or allow unauthorized tailgating.',
  'Immediately report lost, stolen, or compromised credentials.',
  'Follow emergency, alarm, and safety instructions at all times.',
  'Respect confidentiality and privacy of residents, guests, and staff.',
  'Never duplicate keys, cards, fobs, or digital access data.',
  'Return all credentials promptly when requested by NVC.',
  'Policy violations can trigger access revocation and formal review.'
];

const state = {
  step: 0,
  maxUnlockedStep: 0,
  acknowledgements: new Set(),
  signatures: {
    holder: { typed: '', drawn: '', image: '' },
    rep: { typed: '', drawn: '', image: '' }
  }
};

const stepEls = [...document.querySelectorAll('.step')];
const panelEls = [...document.querySelectorAll('.panel')];

function sanitize(value = '') {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function setStep(nextStep) {
  if (nextStep > state.maxUnlockedStep) return;
  state.step = nextStep;
  stepEls.forEach((el, index) => el.classList.toggle('active', index === nextStep));
  panelEls.forEach((el, index) => el.classList.toggle('hidden', index !== nextStep));
}

function unlockStep(stepNumber) {
  state.maxUnlockedStep = Math.max(state.maxUnlockedStep, stepNumber);
}

function renderPolicyList() {
  const host = document.getElementById('policy-list');
  host.innerHTML = policies.map((policy, index) => `
    <details class="policy">
      <summary>Policy ${index + 1}</summary>
      <div class="body">
        <p>${sanitize(policy)}</p>
        <label class="checkbox-row"><input data-policy-id="${index}" type="checkbox" />I acknowledge policy ${index + 1}.</label>
      </div>
    </details>
  `).join('');

  host.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('change', (event) => {
      const id = Number(event.target.dataset.policyId);
      if (event.target.checked) state.acknowledgements.add(id);
      else state.acknowledgements.delete(id);
      document.getElementById('policy-progress').textContent = `Acknowledged ${state.acknowledgements.size}/${policies.length} policies.`;
    });
  });

  document.getElementById('policy-progress').textContent = 'Acknowledged 0/9 policies.';
}

function setupSignatureWidget(role) {
  const panel = document.querySelector(`[data-signature-panel="${role}"]`);
  const select = document.querySelector(`[data-signature-type="${role}"]`);

  function renderTyped() {
    panel.innerHTML = `<label>Type signature name<input data-input="typed" placeholder="Full legal name" required /></label>`;
    panel.querySelector('[data-input="typed"]').addEventListener('input', (e) => { state.signatures[role].typed = e.target.value; });
  }

  function renderDrawn() {
    panel.innerHTML = `
      <canvas class="signature-canvas" width="600" height="280"></canvas>
      <div class="signature-toolbar"><button type="button" class="secondary" data-clear="1">Clear</button></div>
      <small class="subtitle">Use mouse or touch to draw a signature.</small>
    `;
    const canvas = panel.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    let drawing = false;

    const getPoint = (event) => {
      const rect = canvas.getBoundingClientRect();
      const source = event.touches ? event.touches[0] : event;
      return {
        x: ((source.clientX - rect.left) / rect.width) * canvas.width,
        y: ((source.clientY - rect.top) / rect.height) * canvas.height
      };
    };

    const start = (event) => {
      drawing = true;
      const point = getPoint(event);
      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      event.preventDefault();
    };
    const move = (event) => {
      if (!drawing) return;
      const point = getPoint(event);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
      state.signatures[role].drawn = canvas.toDataURL('image/png');
      event.preventDefault();
    };
    const end = () => { drawing = false; };

    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    canvas.addEventListener('mouseup', end);
    canvas.addEventListener('mouseleave', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);

    panel.querySelector('[data-clear="1"]').addEventListener('click', () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      state.signatures[role].drawn = '';
    });
  }

  function renderImageUpload() {
    panel.innerHTML = `
      <label>Upload signature image<input type="file" accept="image/*" data-file="signature" required /></label>
      <small class="subtitle">PNG/JPG recommended.</small>
    `;
    panel.querySelector('[data-file="signature"]').addEventListener('change', (event) => {
      const [file] = event.target.files;
      if (!file) {
        state.signatures[role].image = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => { state.signatures[role].image = String(reader.result || ''); };
      reader.readAsDataURL(file);
    });
  }

  function renderMode() {
    if (select.value === 'typed') renderTyped();
    if (select.value === 'drawn') renderDrawn();
    if (select.value === 'image-uploaded') renderImageUpload();
  }

  select.addEventListener('change', renderMode);
  renderMode();
}

function signatureValue(role, type) {
  if (type === 'typed') return state.signatures[role].typed.trim();
  if (type === 'drawn') return state.signatures[role].drawn;
  return state.signatures[role].image;
}

function attachEvents() {
  stepEls.forEach((button) => {
    button.addEventListener('click', () => setStep(Number(button.dataset.step)));
  });

  document.getElementById('to-policies').addEventListener('click', () => {
    unlockStep(1);
    setStep(1);
  });

  document.getElementById('to-form').addEventListener('click', () => {
    if (state.acknowledgements.size !== policies.length) {
      alert('Please acknowledge all 9 policies before continuing.');
      return;
    }
    unlockStep(2);
    setStep(2);
  });

  document.getElementById('agreement-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = document.getElementById('form-status');
    status.textContent = 'Submitting agreement...';

    const form = event.currentTarget;
    if (!form.reportValidity()) {
      status.textContent = 'Please complete all required fields.';
      return;
    }

    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());

    payload.policies = policies.map((title, index) => ({ id: index + 1, title, acknowledged: state.acknowledgements.has(index) }));
    payload.holderSignature = signatureValue('holder', payload.holderSignatureType);
    payload.repSignature = signatureValue('rep', payload.repSignatureType);

    if (!payload.holderSignature || !payload.repSignature) {
      status.textContent = 'Both signatures are required in the selected mode.';
      return;
    }

    try {
      const response = await fetch('/api/submit-agreement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) {
        status.textContent = `Submission failed: ${result.error || 'Unknown issue'} ${result.reason ? `(${result.reason})` : ''}`;
        return;
      }

      unlockStep(3);
      document.getElementById('summary').innerHTML = `
        <h3>Agreement Summary</h3>
        <p><strong>Key Holder:</strong> ${sanitize(payload.holderName)} (${sanitize(payload.holderEmail)})</p>
        <p><strong>Partner:</strong> ${sanitize(payload.partnerName)}</p>
        <p><strong>Credential:</strong> ${sanitize(payload.keyNumber)} — ${sanitize(payload.accessLevel)}</p>
        <p><strong>Policy acknowledgements:</strong> ${state.acknowledgements.size}/9</p>
        <p><strong>Submission ID:</strong> ${sanitize(result.resendId || 'queued')}</p>
      `;
      status.textContent = 'Submitted successfully.';
      setStep(3);
    } catch (error) {
      status.textContent = `Network/server error: ${error.message}`;
    }
  });
}

renderPolicyList();
setupSignatureWidget('holder');
setupSignatureWidget('rep');
attachEvents();
setStep(0);
