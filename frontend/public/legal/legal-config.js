/**
 * ClipOwn Central Legal Configuration
 *
 * Consult a qualified Indian technology and intellectual-property lawyer
 * before relying on these documents in commercial production.
 */
window.__CLIPOWN_LEGAL_CONFIG__ = Object.freeze({
  brandName: 'ClipOwn',
  websiteUrl: 'https://clipownweb.com',
  effectiveDate: 'December 3, 2026',
  lastUpdated: 'December 6, 2026',
  version: '1.0',

  // Operator / Legal Entity Details
  operatorName: 'Aravind k (Individual Operator)',
  operatorAddress: 'Tiruppur, Tamil Nadu, India (electronic correspondence via clipown.official@gmail.com)',
  governingJurisdiction: 'Tiruppur, Tamil Nadu, India',

  // Contact & Grievance Emails
  generalSupportEmail: 'clipown.official@gmail.com',
  privacyEmail: 'clipown.official@gmail.com',
  copyrightEmail: 'clipown.official@gmail.com',
  grievanceContactEmail: 'clipown.official@gmail.com',

  // Infrastructure & Storage
  frontendHostingProvider: 'Google Firebase Hosting',
  backendHostingProvider: 'Google Cloud Run (europe-west1)',
  analyticsProviders: 'Firebase Analytics / Google Analytics 4 (Measurement ID: G-H70Q77433E) for aggregated traffic, device, and feature-usage metrics; no advertising personalization.',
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
