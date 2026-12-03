// All super-admin copy (brief §4, §16): plain English from the canvas content guide (F-Content).
export const en = {
  app: { name: 'Skipa super admin' },
  common: {
    tryAgain: 'Try again',
    goHome: 'Go to Overview',
    reference: 'Reference',
    signOut: 'Sign out',
  },
  // SA-Signin (SA-01, D-23): work email, a 6-digit emailed code, then the authenticator code when
  // the API asks for it (`secondStepRequired`). Sessions end after 30 minutes without activity.
  signIn: {
    product: 'super admin',
    pitch: 'For the Skipa team only.',
    pitchBody:
      'Sign in with a one-time code sent to your Skipa email. Sessions end after 30 minutes without activity. Everything you do here is in the audit log.',
    storeStaff: 'Store staff sign in at stores.skipa.ng',
    step: 'Super admin',
    title: 'Sign in',
    body: 'We’ll email a one-time code to your Skipa address.',
    emailLabel: 'Work email',
    sendCode: 'Email me a code',
    codeTitle: 'Check your email',
    codeBody: (to: string) => `We sent a 6-digit code to ${to}. It lasts 10 minutes.`,
    codeLabel: '6-digit code',
    digit: (i: number) => `Digit ${String(i)}`,
    resendIn: (time: string) => `Resend in ${time}`,
    resend: 'Resend code',
    verify: 'Sign in',
    expiredTitle: 'That code has expired',
    expiredBody: 'Codes last 10 minutes. Send a new one and use it straight away.',
    sendNew: 'Email me a new code',
    changeEmail: 'Use a different email',
    ended: {
      title: 'You were signed out',
      body: '30 minutes without activity. Sign in again to carry on.',
    },
    // D-23: the second step, when the API asks for it.
    second: {
      step: 'Super admin · step 2 of 2',
      title: 'Enter your authenticator code',
      body: 'Open your authenticator app and enter the 6-digit code it shows for Skipa.',
      label: 'Authenticator code',
      wrong: 'That code doesn’t match. Check the app and use the newest code.',
      checking: 'Checking your sign-in…',
      signOut: 'Sign out and use a different email',
    },
    setup: {
      title: 'Set up two-step sign-in',
      body: 'Super admins need a second step to sign in. Scan this QR code with an authenticator app, then enter the 6-digit code it shows.',
      qr: 'QR code to add Skipa to your authenticator app',
      keyLabel: 'Can’t scan it? Enter this key in the app:',
      verify: 'Finish set-up and sign in',
    },
  },
  roles: {
    super_admin: 'Super admin',
    support_agent: 'Skipa support',
    exit_checker: 'Exit checker',
    store_manager: 'Store manager',
    head_office_admin: 'Head office admin',
  },
  // DashNav sidebar-admin (canvas order and words), with the alert centre the brief adds (§6.4).
  nav: {
    label: 'Super admin',
    product: 'Super admin',
    overview: 'Overview',
    stores: 'Stores',
    onboarding: 'Onboarding',
    shoppers: 'Shoppers',
    transactions: 'Transactions',
    disputes: 'Refunds and disputes',
    reconciliation: 'Reconciliation',
    loss: 'Loss and exit checks',
    analytics: 'Analytics',
    errors: 'Errors and monitoring',
    alerts: 'Alerts',
    support: 'Support',
    branding: 'Branding',
    loyalty: 'Loyalty',
    billing: 'Billing',
    config: 'Configuration',
    users: 'Users and roles',
    audit: 'Audit log',
  },
  // DashNav topbar: every store is in view; the bell counts open platform alerts (14.4).
  topBar: {
    scope: 'All stores',
    scopeLabel: 'Stores in view',
    alerts: (n: number) =>
      n === 0 ? 'Alerts, nothing needs action' : `Alerts, ${String(n)} need action`,
    menuHint: 'account menu',
    signOut: 'Sign out',
  },
  // Sections not built yet in F6.
  shell: {
    placeholder: 'This section is built later in F6.',
  },
  notFound: {
    title: 'We can’t find that page',
    body: 'The link may be old. Use the menu to find what you need.',
  },
  errors: {
    titles: {
      retry: 'That didn’t work',
      signIn: 'Please sign in again',
      offline: 'You’re offline',
      server: 'Something went wrong on our side',
      notFound: 'We can’t find that',
      wait: 'Please wait',
      fixInput: 'Check and try again',
      forbidden: 'You can’t do that',
    },
    offline: 'Check your connection and try again.',
    server: 'Try again. If it keeps happening, check Errors for this reference.',
  },
} as const;
