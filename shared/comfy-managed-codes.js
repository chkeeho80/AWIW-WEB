// What the built-in ComfyUI installation reports, said once for the server and the setup screen.
// A value the screen does not know falls back to its "unknown" wording, so a new server value must be added here.

// Failure code → what the person should check next. Fixed categories describe known failure boundaries:
// a pip or runtime-check failure does not establish a network, driver, or GPU cause.
export const managedFailureNextAction = Object.freeze({
  'managed-install-disk-space': 'free-disk-space',
  'managed-install-space-unavailable': 'check-installation-folder',
  'managed-install-permission': 'check-folder-permission',
  'managed-install-network': 'check-network-and-resume',
  'managed-install-download-response': 'check-download-source',
  'managed-install-integrity': 'resume-verified-download',
  'managed-install-tool-missing': 'check-windows-tools',
  'managed-install-port-in-use': 'check-local-port',
  'managed-install-target-conflict': 'check-installation-folder',
  'managed-install-ownership': 'check-installation-record',
  'managed-install-timeout': 'check-log-and-resume',
  'managed-install-runtime-check': 'check-runtime-log',
  'managed-install-vc-runtime-check': 'check-vc-runtime-log',
  'managed-install-vc-runtime-integrity': 'check-vc-runtime-installer',
  'managed-install-vc-runtime-download': 'check-network-and-resume',
  'managed-install-vc-runtime-newer': 'repair-newer-vc-runtime',
  'managed-install-vc-runtime-canceled': 'allow-vc-runtime-installation',
  'managed-install-vc-runtime-reboot': 'restart-windows-and-resume',
  'managed-install-vc-runtime-running': 'wait-for-vc-runtime-installer',
  'managed-install-vc-runtime-unknown': 'check-vc-runtime-installation-state',
  'managed-install-vc-runtime-install': 'check-vc-runtime-install-log',
  'managed-install-vc-runtime-unsupported': 'open-vc-runtime-guide',
  'managed-install-dependencies': 'check-dependency-log',
  'managed-install-command': 'check-installation-log',
  'managed-install-canceled': 'resume-installation',
  'managed-install-interrupted': 'resume-installation',
});
export const managedUnknownFailure = 'managed-install-unknown';
export const managedDefaultNextAction = 'check-installation-log';

// The Microsoft C++ runtime step of an installation job.
export const managedVcRuntimeStatuses = Object.freeze(['checking', 'downloading', 'verifying-installer', 'installing', 'ready',
  'installation-running', 'installation-state-unknown', 'restart-required', 'canceled', 'failed', 'newer-runtime-unloadable', 'dll-load-failed']);

// SageAttention preparation of the built-in environment.
export const managedSageStatuses = Object.freeze(['not-prepared', 'queued', 'running', 'ready', 'unsupported', 'failed', 'interrupted', 'deferred', 'unverified']);
