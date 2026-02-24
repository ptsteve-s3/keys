import { createServer } from 'http';
import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { extname, join, normalize } from 'path';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = join(process.cwd(), 'public');
const REQUIRED_POLICY_COUNT = 9;

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
};

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function parseJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function isEmail(value) {
  return typeof value === 'string' && /^\S+@\S+\.\S+$/.test(value);
}

function validateSubmission(body) {
  if (!body || typeof body !== 'object') return 'Invalid JSON body.';

  const requiredStrings = [
    'holderName', 'holderEmail', 'holderPhone', 'partnerName', 'keyNumber',
    'accessLevel', 'issuedDate', 'holderSignatureType', 'repSignatureType',
    'holderSignature', 'repSignature'
  ];

  for (const key of requiredStrings) {
    if (typeof body[key] !== 'string' || body[key].trim() === '') {
      return `Missing or invalid field: ${key}`;
    }
  }

  if (!isEmail(body.holderEmail)) return 'Key holder email format is invalid.';
  if (!Array.isArray(body.policies) || body.policies.length !== REQUIRED_POLICY_COUNT) {
    return `Exactly ${REQUIRED_POLICY_COUNT} policy acknowledgements are required.`;
  }

  const unacknowledged = body.policies.filter((policy) => !policy || policy.acknowledged !== true);
  if (unacknowledged.length > 0) {
    return 'All policies must be acknowledged before submission.';
  }

  return null;
}

function trimLargeSignature(value) {
  if (value.length < 120) return value;
  return `${value.slice(0, 80)}...(${value.length} chars)`;
}

function buildSummary(body) {
  const policies = body.policies.map((policy) => `- [x] ${policy.id}. ${policy.title}`).join('\n');
  return [
    'NVC eKey Onboarding Confirmation',
    '',
    'Key Holder Information',
    `- Name: ${body.holderName}`,
    `- Email: ${body.holderEmail}`,
    `- Phone: ${body.holderPhone}`,
    `- Partner / Program: ${body.partnerName}`,
    '',
    'Credential Details',
    `- eKey / Credential ID: ${body.keyNumber}`,
    `- Access Level: ${body.accessLevel}`,
    `- Issue Date: ${body.issuedDate}`,
    '',
    'Policies Acknowledged',
    policies,
    '',
    'Signatures',
    `- Key Holder (${body.holderSignatureType}): ${trimLargeSignature(body.holderSignature)}`,
    `- NVC Representative (${body.repSignatureType}): ${trimLargeSignature(body.repSignature)}`,
    '',
    `Submitted at: ${new Date().toISOString()}`
  ].join('\n');
}

async function deliverWithResend(body) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { ok: false, code: 'MISSING_RESEND_API_KEY', reason: 'RESEND_API_KEY is not configured.' };
  }

  const from = process.env.RESEND_FROM_EMAIL || 'NVC eKey Onboarding <onboarding@nvcfp.org>';
  const text = buildSummary(body);
  const html = `<pre style="font-family:Inter,Arial,sans-serif;white-space:pre-wrap;line-height:1.5">${text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')}</pre>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [body.holderEmail],
      bcc: ['hello@nvcfpt.org'],
      subject: `NVC eKey Agreement Confirmation — ${body.holderName}`,
      text,
      html
    })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      ok: false,
      code: 'RESEND_API_ERROR',
      reason: result?.message || `Resend returned status ${response.status}`,
      details: result
    };
  }

  return { ok: true, id: result.id || null };
}

async function serveFile(req, res) {
  const reqUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
  const safePath = normalize(pathname).replace(/^\.\.(\/|\\|$)/, '');
  const filePath = join(PUBLIC_DIR, safePath);

  try {
    const file = await stat(filePath);
    if (file.isDirectory()) {
      res.writeHead(302, { Location: '/' });
      res.end();
      return;
    }
    const ext = extname(filePath);
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/api/submit-agreement') {
    const body = await parseJson(req);
    const validationError = validateSubmission(body);

    if (validationError) {
      sendJson(res, 400, { success: false, error: validationError });
      return;
    }

    try {
      const delivery = await deliverWithResend(body);
      if (!delivery.ok) {
        sendJson(res, 502, {
          success: false,
          error: 'Agreement recorded but confirmation email failed.',
          reason: delivery.reason,
          code: delivery.code,
          details: delivery.details
        });
        return;
      }

      sendJson(res, 200, {
        success: true,
        message: 'Agreement submitted and confirmation sent.',
        resendId: delivery.id
      });
    } catch (error) {
      sendJson(res, 500, {
        success: false,
        error: 'Unexpected server error while processing agreement.',
        reason: error instanceof Error ? error.message : 'Unknown error'
      });
    }
    return;
  }

  await serveFile(req, res);
});

server.listen(PORT, () => {
  console.log(`NVC onboarding portal listening on http://localhost:${PORT}`);
});
