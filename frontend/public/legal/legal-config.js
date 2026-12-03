/**
 * ClipOwn Central Legal Configuration
 *
 * IMPORTANT: Review and replace all [OWNER_CONFIRMATION_REQUIRED: ...] placeholders
 * with verified details before publishing. Consult a qualified Indian technology
 * and intellectual-property lawyer before relying on these documents in production.
 */
window.__CLIPOWN_LEGAL_CONFIG__ = Object.freeze({
  brandName: 'ClipOwn',
  websiteUrl: 'https://clipown.web.app',
  effectiveDate: 'December 3, 2026',
  lastUpdated: 'December 3, 2026',
  version: '1.0',

  // Operator / Legal Entity Details
  operatorName: 'Aravind k (Individual Operator)',
  operatorAddress: '[OWNER_CONFIRMATION_REQUIRED: Correspondence Address, India]',
  governingJurisdiction: '[OWNER_CONFIRMATION_REQUIRED: Governing Law & Courts Jurisdiction, e.g., Tiruppur / Chennai, Tamil Nadu, India]',

  // Contact & Grievance Emails
  generalSupportEmail: 'aravindvjm2004@gmail.com',
  privacyEmail: 'aravindvjm2004@gmail.com',
  copyrightEmail: 'aravindvjm2004@gmail.com',
  grievanceContactEmail: 'aravindvjm2004@gmail.com',

  // Infrastructure & Storage
  frontendHostingProvider: 'Google Firebase Hosting',
  backendHostingProvider: 'Google Cloud Run (europe-west1)',
  analyticsProviders: 'None (no third-party analytics or advertising trackers are currently implemented)',
  mediaRetentionPolicy: 'Synchronous single-request processing in ephemeral /tmp memory; temporary files are deleted immediately after response completion (preview cache holds at most 3 recent streams in ephemeral container memory).'
});

document.addEventListener('DOMContentLoaded', () => {
  const cfg = window.__CLIPOWN_LEGAL_CONFIG__;
  if (!cfg) return;
  document.querySelectorAll('[data-legal-field]').forEach((el) => {
    const key = el.getAttribute('data-legal-field');
    if (key && cfg[key]) {
      el.textContent = cfg[key];
    }
  });
});
