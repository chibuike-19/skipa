// All super-admin copy (brief §4, §16): plain English from the canvas content guide (F-Content).
export const en = {
  app: { name: 'Skipa super admin' },
  common: {
    tryAgain: 'Try again',
    goHome: 'Go to Overview',
    reference: 'Reference',
    signOut: 'Sign out',
    cancel: 'Cancel',
    age: {
      justNow: 'Just now',
      minutes: (m: number) => `${String(m)} min`,
      hours: (h: number, m: number) =>
        m === 0 ? `${String(h)} h` : `${String(h)} h ${String(m)} min`,
      days: (d: number) => (d === 1 ? 'Yesterday' : `${String(d)} days`),
    },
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
  // SA-Overview (SA-02, SA-06): exceptions first, then the platform's numbers and every store.
  overview: {
    title: 'Overview',
    sub: (day: string, time: string) => `All stores · ${day} · ${time} WAT · updates live`,
    loading: 'Loading the overview',
    needsAction: 'Needs action',
    needsActionNote: 'Most urgent first · each one opens its records',
    nothing: 'Nothing needs action',
    nothingBody: 'Critical and high alerts show here as soon as they are raised.',
    cta: {
      disputes: 'Respond now',
      stores: 'Open store',
      errors: 'View errors',
      reconciliation: 'Reconcile',
      loss: 'View loss',
      support: 'Open ticket',
      open: 'Open',
    },
    kpi: {
      stores: 'Live stores',
      storesDetail: (branches: number, onboarding: number) =>
        `${String(branches)} ${branches === 1 ? 'branch' : 'branches'} · ${String(onboarding)} onboarding`,
      storesDef:
        'Stores on the pilot or live, not paused or ended. Branches: every branch they have.',
      shoppers: 'Shoppers in store now',
      shoppersDetail: (n: number) => `${String(n)} checked in today`,
      shoppersDef:
        'Shoppers with a basket still open who used Skipa in the last 30 minutes, at every store.',
      sales: 'Sales today',
      salesDetail: (n: number) =>
        `${String(n)} ${n === 1 ? 'receipt' : 'receipts'} since midnight WAT`,
      salesDef: 'Paid orders since midnight WAT at every store, before refunds.',
      confirming: 'Payments confirming',
      confirmingNone: 'None waiting',
      confirmingDetail: 'Waiting for Paystack to confirm',
      confirmingDef:
        'Payments started in the last 24 hours that Paystack has not yet confirmed or failed.',
      exits: 'Exit checks today',
      exitsDetail: (mismatches: number, offline: number) =>
        [
          `${String(mismatches)} ${mismatches === 1 ? 'mismatch' : 'mismatches'}`,
          ...(offline > 0
            ? [`${String(offline)} exit ${offline === 1 ? 'phone' : 'phones'} offline`]
            : []),
        ].join(' · '),
      exitsDef:
        'Receipts scanned at the exit since midnight WAT. Mismatch: items not on the receipt.',
      pos: 'POS sync',
      posValue: (healthy: number, all: number) => `${String(healthy)} of ${String(all)} healthy`,
      posFailing: (names: string) => `Failing: ${names}`,
      posAllGood: 'Every connection syncing',
      posNone: 'No POS connections yet',
      posDef: 'Stores whose POS connection is live. Testing connections are not counted.',
    },
    stores: {
      title: 'Stores right now',
      caption: 'Every store with its plan, branches, sales and POS sync',
      store: 'Store',
      plan: 'Plan',
      branches: 'Branches',
      sales: 'Sales, 30 days',
      sync: 'POS sync',
      status: 'Status',
      pilot: 'Pilot',
      paid: (pct: string) => `Paid · ${pct}%`,
      syncState: { live: 'OK', failing: 'Failing', testing: 'Testing', none: 'Not connected' },
      empty: 'No stores yet',
      emptyBody: 'Stores appear here once they are added under Stores.',
    },
    statusWord: { ended: 'Ended' },
  },
  // SA-05 (SA-Overview "emergency"): the whole platform off or on again, with a logged reason;
  // switching off is typed out in full.
  emergency: {
    open: 'Emergency switch-off',
    offTitle: 'Emergency switch-off',
    offBody:
      'Use when payments or receipts can’t be trusted. Shoppers are told to pay at the tills; payments already started finish.',
    what: (stores: number, shoppers: number) =>
      `The whole platform: all ${String(stores)} live ${stores === 1 ? 'store' : 'stores'}, ${String(shoppers)} ${shoppers === 1 ? 'shopper' : 'shoppers'} in store`,
    whatLabel: 'What to switch off',
    oneBranchNote: 'To switch off one branch, open its store under Stores.',
    reasonLabel: 'Reason (kept in the audit log)',
    reasonPlaceholder: 'Choose a reason',
    otherLabel: 'Say what happened (at least 10 characters)',
    other: 'Other',
    offReasons: [
      'Paystack verification failing platform-wide',
      'Receipts or exit codes can’t be trusted',
      'Security incident under investigation',
      'Other',
    ],
    confirmLabel: 'Type SWITCH OFF SKIPA to confirm',
    confirmation: 'SWITCH OFF SKIPA',
    confirm: 'Switch off the platform',
    banner: (time: string, reason: string) =>
      `Skipa is off for every store since ${time} · ${reason}`,
    bannerBody: 'Shoppers are sent to the tills. Switch it back on once the problem is fixed.',
    onOpen: 'Switch Skipa back on',
    onTitle: 'Switch Skipa back on for every store',
    onBody: 'Each branch goes back to its own switch: branches a store switched off stay off.',
    onReasons: ['Problem fixed and checked', 'Paystack is working again', 'Other'],
    onConfirm: 'Switch back on',
    done: {
      off: 'Skipa is off for every store.',
      on: 'Skipa is back on. Branches follow their own switches.',
    },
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
